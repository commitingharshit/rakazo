import json
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch

from provider import Provider


class ConnectionFailure(Exception):
    def __init__(self, kind):
        self.kind = kind


class ProviderTests(unittest.TestCase):
    def setUp(self):
        self.backend = SimpleNamespace(
            parse_status=Mock(side_effect=self.parse_status),
            check_endpoint=Mock(),
            ConnectionFailure=ConnectionFailure,
        )
        self.provider = Provider(self.backend, "/usr/bin/tailscale", {"allowed"})
        self.status = {
            "BackendState": "Running",
            "Self": {"ID": "primary", "host": "100.100.101.104"},
            "Peer": {
                "key1": {"ID": "allowed", "host": "100.100.101.102"},
                "key2": {"ID": "unlisted", "host": "fd7a:115c:a1e0::23"},
                "key3": {"ID": "outside", "host": "10.0.0.11"},
                "key4": {"host": "100.100.100.90"},
            },
            "AuthURL": "https://private.example.test",
        }

    @staticmethod
    def parse_status(status):
        return SimpleNamespace(
            state=status["BackendState"],
            computers=[
                SimpleNamespace(
                    id=f"peer:{peer['ID']}", name=peer["ID"], host=peer["host"],
                    os="linux", online=False, last_seen="",
                )
                for peer in status["Peer"].values()
            ],
        )

    def mock_status(self):
        return patch("provider.subprocess.run", side_effect=lambda *args, **kwargs:
                     SimpleNamespace(stdout=json.dumps(self.status)))

    def test_discovery_uses_stable_ids_and_tailnet_addresses(self):
        with self.mock_status():
            discovery = self.provider.discovery()
        self.assertEqual([d["providerDeviceId"] for d in discovery["devices"]], ["allowed", "unlisted", "primary"])
        self.assertEqual(discovery["devices"][0]["address"], "100.100.101.102")
        self.assertNotIn(self.status["AuthURL"], json.dumps(discovery))

    def test_readiness_checks_only_an_allowed_id_with_current_tailnet_address(self):
        with self.mock_status():
            self.assertIsNone(self.provider.readiness("unlisted"))
            self.assertEqual(self.provider.readiness("allowed")["state"], "ready")
            self.assertEqual(self.provider.readiness("allowed")["state"], "ready")
        self.backend.check_endpoint.assert_called_once_with("100.100.101.102", 5900, timeout=3)

    def test_refused_listener_and_stopped_tailnet_have_separate_results(self):
        self.backend.check_endpoint.side_effect = ConnectionFailure("refused")
        with self.mock_status():
            self.assertEqual(self.provider.readiness("allowed")["state"], "refused")
            self.status["BackendState"] = "Stopped"
            self.provider.since = -1e6
            self.assertFalse(self.provider.discovery()["available"])
            self.assertEqual(self.provider.readiness("allowed")["state"], "unavailable")
        self.backend.check_endpoint.assert_called_once()


if __name__ == "__main__":
    unittest.main()
