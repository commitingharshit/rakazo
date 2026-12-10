from contextlib import contextmanager
from pathlib import Path
import socket
import tempfile
import threading
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from desktop import DesktopRelay
from provider import ProviderServer


class DesktopTests(unittest.TestCase):
    @contextmanager
    def server(self):
        with tempfile.TemporaryDirectory() as directory:
            socket_path = str(Path(directory) / "p.sock")
            relay = DesktopRelay({"enabled"}, lambda peer: "100.100.101.102")
            with ProviderServer(socket_path, SimpleNamespace(desktop=relay)) as server:
                thread = threading.Thread(target=server.serve_forever, kwargs={"poll_interval": 0.02})
                thread.start()
                try:
                    yield socket_path
                finally:
                    server.shutdown()
                    thread.join()

    @contextmanager
    def request(self, path, peer_id):
        with socket.socket(socket.AF_UNIX) as client:
            client.settimeout(2)
            client.connect(path)
            request = f"GET /v1/desktop/{peer_id} HTTP/1.1\r\nHost: provider\r\nConnection: Upgrade\r\nUpgrade: rfb\r\n\r\n"
            client.sendall(request.encode())
            with client.makefile("rb") as messages:
                status = int(messages.readline().split()[1])
                while messages.readline() not in (b"\r\n", b""):
                    pass
                yield status, client, messages

    def test_checks_enablement_and_excludes_a_second_open_until_disconnect(self):
        with self.server() as path, patch("desktop.socket.create_connection") as connect:
            with self.request(path, "unregistered") as (status, _, _):
                self.assertEqual(status, 404)
            connect.assert_not_called()

            upstream, vnc = socket.socketpair()
            with upstream, vnc:
                connect.return_value = upstream
                vnc.settimeout(2)
                vnc.sendall(b"RFB 003.008\n")
                with self.request(path, "enabled") as (status, client, messages):
                    self.assertEqual(status, 101)
                    self.assertEqual(messages.read(12), b"RFB 003.008\n")
                    with self.request(path, "enabled") as (status, _, _):
                        self.assertEqual(status, 409)
                    client.sendall(b"input")
                    self.assertEqual(vnc.recv(5), b"input")
                    vnc.sendall(b"screen")
                    self.assertEqual(messages.read(6), b"screen")
                    client.shutdown(socket.SHUT_WR)
                    self.assertEqual(messages.read(1), b"")
            connect.assert_called_once_with(("100.100.101.102", 5900), timeout=3)

    def test_expiry_closes_the_stream_and_releases_the_peer(self):
        with self.server() as path, patch("desktop.MAX_SESSION_SECONDS", 0.05):
            first, first_vnc = socket.socketpair()
            second, second_vnc = socket.socketpair()
            with first, first_vnc, second, second_vnc:
                first_vnc.sendall(b"RFB 003.008\n")
                second_vnc.sendall(b"RFB 003.008\n")
                with patch("desktop.socket.create_connection", side_effect=[first, second]):
                    with self.request(path, "enabled") as (status, _, messages):
                        self.assertEqual(status, 101)
                        self.assertEqual(messages.read(12), b"RFB 003.008\n")
                        self.assertEqual(messages.read(1), b"")
                    with self.request(path, "enabled") as (status, _, messages):
                        self.assertEqual(status, 101)
                        self.assertEqual(messages.read(12), b"RFB 003.008\n")
                        self.assertEqual(messages.read(1), b"")

    def test_rejects_non_rfb_greeting_before_opening_a_stream(self):
        with self.server() as path, patch("desktop.socket.create_connection") as connect:
            upstream, other = socket.socketpair()
            with upstream, other:
                connect.return_value = upstream
                other.sendall(b"HTTP/1.1 200 OK")
                with self.request(path, "enabled") as (status, _, _):
                    self.assertEqual(status, 502)


if __name__ == "__main__":
    unittest.main()
