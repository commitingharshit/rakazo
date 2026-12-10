"""Bounded RFB relay for an explicitly enabled provider device."""

from contextlib import closing
import re
import selectors
import socket
import threading
import time


DESKTOP_PATH = "/v1/desktop/"
VNC_PORT = 5900
HANDSHAKE_SECONDS = 3
MAX_SESSION_SECONDS = 30 * 60
RFB_GREETING = re.compile(rb"RFB [0-9]{3}\.[0-9]{3}\n")


def read_greeting(stream):
    deadline = time.monotonic() + HANDSHAKE_SECONDS
    greeting = bytearray()
    while len(greeting) < 12:
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            raise TimeoutError("RFB greeting deadline passed")
        stream.settimeout(remaining)
        chunk = stream.recv(12 - len(greeting))
        if not chunk:
            return None
        greeting.extend(chunk)
    return bytes(greeting) if RFB_GREETING.fullmatch(greeting) else None


def forward(client, upstream, lifetime):
    deadline = time.monotonic() + lifetime
    with selectors.DefaultSelector() as selector:
        selector.register(client, selectors.EVENT_READ, upstream)
        selector.register(upstream, selectors.EVENT_READ, client)
        while (remaining := deadline - time.monotonic()) > 0:
            for event, _ in selector.select(remaining):
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    return
                event.fileobj.settimeout(min(remaining, HANDSHAKE_SECONDS))
                message = event.fileobj.recv(65536)
                if not message:
                    return
                event.data.settimeout(min(remaining, HANDSHAKE_SECONDS))
                event.data.sendall(message)


class DesktopRelay:
    def __init__(self, targets, resolve_address, rdp=None):
        self.targets = frozenset(targets) | (rdp.targets.keys() if rdp else set())
        self.rdp = rdp
        self.resolve_address = resolve_address
        self.active = set()
        self.lock = threading.Lock()

    def handle(self, handler, peer_id):
        if peer_id not in self.targets:
            return handler.send_json(404, {"error": "Not found"})
        if handler.headers.get("Upgrade", "").lower() != "rfb":
            return handler.send_json(400, {"error": "An RFB upgrade is required"})

        with self.lock:
            if peer_id in self.active:
                return handler.send_json(409, {"error": "Desktop session in use"})
            self.active.add(peer_id)
        try:
            return self.connect(handler, peer_id)
        finally:
            with self.lock:
                self.active.remove(peer_id)

    def connect(self, handler, peer_id):
        address = self.resolve_address(peer_id)
        if not address:
            return handler.send_json(503, {"error": "Desktop unavailable"})

        try:
            if self.rdp and peer_id in self.rdp.targets:
                connection = self.rdp.connect(peer_id, address)
            else:
                connection = closing(socket.create_connection((address, VNC_PORT), timeout=HANDSHAKE_SECONDS))
            with connection as upstream:
                return self.relay(handler, upstream)
        except (OSError, TimeoutError):
            return handler.send_json(503, {"error": "Desktop unavailable"})
    def relay(self, handler, upstream):
        try:
            greeting = read_greeting(upstream)
        except OSError:
            greeting = None
        if not greeting:
            return handler.send_json(502, {"error": "Expected an RFB desktop"})

        handler.close_connection = True
        handler.send_response(101)
        handler.send_header("Connection", "Upgrade")
        handler.send_header("Upgrade", "rfb")
        handler.end_headers()
        try:
            handler.connection.sendall(greeting)
            forward(handler.connection, upstream, MAX_SESSION_SECONDS)
        except OSError:
            # Either side can disconnect during wake, login, or takeover.
            pass
