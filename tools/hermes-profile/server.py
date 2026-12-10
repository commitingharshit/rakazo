"""Owner-only Rakazo profile editor on a private Unix socket."""
import argparse
import hashlib
import hmac
import http.server
import json
import os
from pathlib import Path
import socketserver
import tempfile

from agent.skill_utils import parse_config_string_list
from hermes_cli.config import atomic_config_write, load_config_readonly, require_readable_config_before_write
from hermes_cli.tools_config import _get_effective_configurable_toolsets, _get_platform_tools


def snapshot(home):
    soul, config = home / "SOUL.md", home / "config.yaml"
    if soul.is_symlink() or config.is_symlink():
        raise ValueError("Profile files must not be symlinks")
    soul_bytes = soul.read_bytes()
    raw = config.read_bytes()
    resolved = load_config_readonly()
    blocked = set(parse_config_string_list((resolved.get("agent") or {}).get("disabled_toolsets") or []))
    api = _get_platform_tools(resolved, "api_server")
    telegram = _get_platform_tools(resolved, "telegram")
    return {
        "revision": hashlib.sha256(hashlib.sha256(soul_bytes).digest() + raw).hexdigest(),
        "soul": soul_bytes.decode(),
        "toolsets": [
            dict(id=name, label=label, blocked=name in blocked, rakazo=name in api, telegram=name in telegram)
            for name, label, _ in _get_effective_configurable_toolsets()
        ],
    }


def apply(home, edit):
    if edit["kind"] == "soul":
        soul = edit["soul"]
        if not isinstance(soul, str) or len(soul.encode("utf-16-le")) // 2 > 65536:
            raise ValueError("Invalid soul")
        with tempfile.NamedTemporaryFile(dir=home, delete=False) as handle:
            try:
                handle.write(soul.encode())
                handle.flush()
                os.fsync(handle.fileno())
                os.replace(handle.name, home / "SOUL.md")
            finally:
                Path(handle.name).unlink(missing_ok=True)
    elif edit["kind"] == "toolset":
        if not isinstance(edit["blocked"], bool):
            raise ValueError("Invalid permission")
        path = home / "config.yaml"
        config = require_readable_config_before_write(path)
        agent = config.setdefault("agent", {})
        blocked = set(parse_config_string_list(agent.get("disabled_toolsets") or []))
        if edit["blocked"]:
            blocked.add(edit["id"])
        else:
            blocked.discard(edit["id"])
        agent["disabled_toolsets"] = sorted(blocked)
        atomic_config_write(path, config)
    else:
        raise ValueError("Invalid operation")


class Handler(http.server.BaseHTTPRequestHandler):
    def log_message(self, *_args):
        pass

    def send_json(self, status, payload):
        response = json.dumps(payload).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(response)))
        self.end_headers()
        self.wfile.write(response)

    def handle_profile(self):
        if self.path != "/v1/rakazo-profile":
            return self.send_json(404, {})
        actual = self.headers.get("Authorization", "").encode()
        if not hmac.compare_digest(actual, b"Bearer " + self.server.key):
            return self.send_json(401, {})
        try:
            if self.command == "GET":
                return self.send_json(200, snapshot(self.server.home))
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 < size <= 420000:
                return self.send_json(400, {})
            edit = json.loads(self.rfile.read(size))
            current = snapshot(self.server.home)
            if edit["revision"] != current["revision"]:
                return self.send_json(409, {})
            if edit["kind"] == "toolset" and edit["id"] not in {row["id"] for row in current["toolsets"]}:
                return self.send_json(400, {})
            apply(self.server.home, edit)
            return self.send_json(200, snapshot(self.server.home))
        except (KeyError, TypeError, ValueError):
            return self.send_json(400, {})
        except Exception:
            return self.send_json(503, {})

    do_GET = handle_profile
    do_POST = handle_profile


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--socket", type=Path, required=True)
    parser.add_argument("--key", type=Path, required=True)
    args = parser.parse_args()
    home = Path(os.environ["HERMES_HOME"]).resolve(strict=True)
    os.umask(0o077)
    with socketserver.UnixStreamServer(str(args.socket), Handler) as server:
        server.home = home
        server.key = args.key.read_bytes().strip()
        assert len(server.key) >= 32
        server.serve_forever()
