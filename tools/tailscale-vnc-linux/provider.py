#!/usr/bin/env python3
"""Read-only, local transport for the installed Tailscale VNC backend."""

import argparse
import http.server
import importlib
import ipaddress
import json
import os
from pathlib import Path
import re
import shutil
import socket
import socketserver
import subprocess
import sys
import threading
import time

from desktop import DESKTOP_PATH, DesktopRelay, VNC_PORT
from rdp import RdpDisplay


PEER_ID = re.compile(r"[a-zA-Z0-9_-]{1,128}")
TAILNET_IP_RANGES = (
    ipaddress.ip_network("100.64.0.0/10"),
    ipaddress.ip_network("fd7a:115c:a1e0::/48"),
)
DISCOVERY_PATH = "/v1/discovery"
PEER_PATH = "/v1/readiness/"
STORAGE_PATH = "/v1/host-storage/"
RDP_PATH = "/v1/rdp/"
CACHE_SECONDS = 5


def is_tailnet_address(host):
    try:
        address = ipaddress.ip_address(host)
    except ValueError:
        return False
    return any(address in network for network in TAILNET_IP_RANGES)


def stable_peers(peers):
    return {
        key: peer
        for key, peer in peers.items()
        if isinstance(peer, dict)
        and isinstance(peer.get("ID"), str)
        and PEER_ID.fullmatch(peer["ID"])
    }


class Provider:
    def __init__(self, backend, tailscale, probe_ids, desktop_ids=(), rdp=None):
        self.backend = backend
        self.tailscale = tailscale
        self.probe_ids = probe_ids
        self.cached = None
        self.since = 0
        self.ready = {}
        self.snapshot_lock = threading.Lock()
        self.readiness_lock = threading.Lock()
        self.desktop = DesktopRelay(desktop_ids, self.desktop_address, rdp)

    def desktop_address(self, peer_id):
        running, peers = self.snapshot()
        peer = peers.get(peer_id) if running else None
        return peer.host if peer else None

    def snapshot(self):
        with self.snapshot_lock:
            return self.refresh_snapshot()

    def refresh_snapshot(self):
        now = time.monotonic()
        if self.cached is not None and now - self.since < CACHE_SECONDS:
            return self.cached
        result = subprocess.run(
            [self.tailscale, "status", "--json"], capture_output=True, text=True, timeout=6
        )
        data = json.loads(result.stdout)
        # The server itself is a physical desktop candidate as well as the
        # host of Rakazo's separate sandboxes.
        peers_and_self = dict(data.get("Peer") or {})
        peers_and_self["self"] = data.get("Self")
        self.local_id = (data.get("Self") or {}).get("ID")
        data["Peer"] = stable_peers(peers_and_self)
        snapshot = self.backend.parse_status(data)
        peers = {
            computer.id.removeprefix("peer:"): computer
            for computer in snapshot.computers
            if is_tailnet_address(computer.host)
        }
        self.dns_names = {
            peer["ID"]: name.rstrip(".")
            for peer in peers_and_self.values()
            if isinstance(peer, dict) and "ID" in peer
            and isinstance(name := peer.get("DNSName"), str)
        }
        self.cached = (snapshot.state == "Running", peers)
        self.since = time.monotonic()
        return self.cached

    def discovery(self):
        running, peers = self.snapshot()
        return {
            "version": 1,
            "available": running,
            "devices": [
                {
                    "providerDeviceId": peer_id,
                    "name": peer.name,
                    "platform": peer.os,
                    "address": peer.host,
                    "dnsName": self.dns_names.get(peer_id),
                    "online": peer.online,
                    "lastSeen": peer.last_seen or None,
                    "canCheckDesktop": peer_id in self.probe_ids,
                    "desktopEnabled": peer_id in self.desktop.targets,
                }
                for peer_id, peer in peers.items()
            ] if running else [],
        }

    def storage(self, peer_id):
        running, peers = self.snapshot()
        if not running or peer_id != self.local_id or peer_id not in peers:
            return None
        stat = os.statvfs("/")
        return {
            "total": stat.f_blocks * stat.f_frsize,
            "available": stat.f_bavail * stat.f_frsize,
            "used": (stat.f_blocks - stat.f_bfree) * stat.f_frsize,
        }

    def rdp(self, peer_id):
        if peer_id not in self.probe_ids:
            return None
        address = self.desktop_address(peer_id)
        if not address:
            return {"ready": False}
        try:
            with socket.create_connection((address, 3389), timeout=2) as conn:
                conn.sendall(bytes.fromhex("030000130ee000000000000100080003000000"))
                with conn.makefile("rb") as stream:
                    header = stream.read(4)
                    size = int.from_bytes(header[2:4], "big")
                    if header[:2] != b"\x03\x00" or not 11 <= size <= 256:
                        return {"ready": False}
                    reply = stream.read(size - 4)
                    return {"ready": len(reply) == size - 4 and reply[1] == 0xD0}
        except OSError:
            return {"ready": False}

    def readiness(self, peer_id):
        if peer_id not in self.probe_ids:
            return None
        with self.readiness_lock:
            return self.refresh_readiness(peer_id)

    def refresh_readiness(self, peer_id):
        running, peers = self.snapshot()
        peer = peers.get(peer_id) if running else None
        if peer is None:
            return {"version": 1, "state": "unavailable"}

        # Only the current tailnet address for this stable identity is probed.
        # An online flag can lag a wakeup, so check the RFB listener independently.
        cached = self.ready.get(peer_id)
        if cached and cached[0] == peer.host and time.monotonic() - cached[1] < CACHE_SECONDS:
            return cached[2]
        try:
            self.backend.check_endpoint(peer.host, VNC_PORT, timeout=3)
            state = "ready"
        except self.backend.ConnectionFailure as error:
            state = error.kind if error.kind in {"refused", "timeout", "not-vnc"} else "unavailable"
        outcome = {"version": 1, "state": state}
        self.ready[peer_id] = (peer.host, time.monotonic(), outcome)
        return outcome


class ProviderServer(socketserver.ThreadingUnixStreamServer):
    daemon_threads = True
    def __init__(self, path, provider):
        self.provider = provider
        super().__init__(path, Handler)

    def get_request(self):
        stream, address = super().get_request()
        stream.settimeout(3)
        return stream, address

    def handle_error(self, request, client_address):
        print("Tailscale VNC provider request failed", file=sys.stderr)


class Handler(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def do_GET(self):
        try:
            if self.path == DISCOVERY_PATH:
                return self.send_json(200, self.server.provider.discovery())
            if self.path.startswith(DESKTOP_PATH):
                peer_id = self.path.removeprefix(DESKTOP_PATH)
                if PEER_ID.fullmatch(peer_id):
                    return self.server.provider.desktop.handle(self, peer_id)
            if self.path.startswith(STORAGE_PATH):
                peer_id = self.path.removeprefix(STORAGE_PATH)
                if PEER_ID.fullmatch(peer_id):
                    outcome = self.server.provider.storage(peer_id)
                    if outcome is not None:
                        return self.send_json(200, outcome)
            if self.path.startswith(RDP_PATH):
                peer_id = self.path.removeprefix(RDP_PATH)
                if PEER_ID.fullmatch(peer_id):
                    outcome = self.server.provider.rdp(peer_id)
                    if outcome is not None:
                        return self.send_json(200, outcome)
            if self.path.startswith(PEER_PATH):
                peer_id = self.path.removeprefix(PEER_PATH)
                if PEER_ID.fullmatch(peer_id):
                    outcome = self.server.provider.readiness(peer_id)
                    if outcome is not None:
                        return self.send_json(200, outcome)
        except (AttributeError, KeyError, OSError, TypeError, ValueError, subprocess.TimeoutExpired):
            return self.send_json(503, {"error": "Tailscale status is unavailable"})
        return self.send_json(404, {"error": "Not found"})

    def send_json(self, status, value):
        body = json.dumps(value, separators=(",", ":")).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--socket", required=True, type=Path)
    parser.add_argument("--backend-dir", required=True, type=Path)
    parser.add_argument("--probe-peer", action="append", default=[])
    parser.add_argument("--desktop-peer", action="append", default=[])
    parser.add_argument("--rdp-peer", action="append", default=[], metavar="NODE=SHA256")
    parser.add_argument("--rdp-xvnc", type=Path)
    options = parser.parse_args()
    rdp_targets = {}
    for target in options.rdp_peer:
        node, _, fingerprint = target.partition("=")
        if not PEER_ID.fullmatch(node) or not re.fullmatch(r"[a-fA-F0-9]{64}", fingerprint):
            parser.error("--rdp-peer requires a node ID and SHA-256 certificate fingerprint")
        rdp_targets[node] = fingerprint.lower()
    if rdp_targets and (not options.rdp_xvnc or not os.access(options.rdp_xvnc, os.X_OK)):
        parser.error("--rdp-peer requires an executable --rdp-xvnc")
    probe_ids = set(options.probe_peer)
    desktop_ids = set(options.desktop_peer)
    if any(not PEER_ID.fullmatch(peer_id) for peer_id in probe_ids | desktop_ids):
        parser.error("Peer options require a Tailscale stable node ID")
    if not desktop_ids.issubset(probe_ids):
        parser.error("--desktop-peer requires the same node ID in --probe-peer")
    tailscale = shutil.which("tailscale")
    if not tailscale:
        parser.error("Tailscale is not installed")
    socket_dir = options.socket.parent.stat()
    if socket_dir.st_uid != os.getuid() or socket_dir.st_mode & 0o077:
        parser.error("The socket directory must be private and owned by the service user")
    sys.path.insert(0, str(options.backend_dir.resolve()))
    backend = importlib.import_module("backend")
    os.umask(0o077)
    rdp = RdpDisplay(options.rdp_xvnc, rdp_targets, options.socket.parent) if rdp_targets else None
    provider = Provider(backend, tailscale, probe_ids, desktop_ids, rdp)
    with ProviderServer(str(options.socket), provider) as server:
        try:
            server.serve_forever()
        finally:
            options.socket.unlink(missing_ok=True)


if __name__ == "__main__":
    main()
