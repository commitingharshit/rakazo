"""Private, per-viewer RDP client display for the desktop relay."""

from contextlib import ExitStack, contextmanager
import os
from pathlib import Path
import secrets
import select
import socket
import subprocess
import tempfile


def stop(process):
    if process.poll() is None:
        process.terminate()
        try:
            process.wait(timeout=2)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait()


class RdpDisplay:
    def __init__(self, xvnc, targets, runtime):
        self.xvnc = xvnc
        self.targets = targets
        self.runtime = runtime

    @contextmanager
    def connect(self, peer_id, address):
        with tempfile.TemporaryDirectory(prefix="rdp-", dir=self.runtime) as directory, ExitStack() as cleanup:
            directory = Path(directory)
            authority = directory / "Xauthority"
            authority.touch(mode=0o600)
            cookie = secrets.token_hex(16)
            env = {"PATH": "/usr/bin:/bin", "HOME": str(directory), "XAUTHORITY": str(authority), "TERM": "xterm"}

            def add_auth(display):
                subprocess.run(
                    ["xauth", "source", "-"],
                    input=f"add {display} MIT-MAGIC-COOKIE-1 {cookie}\n",
                    text=True, env=env, check=True, timeout=2, stderr=subprocess.DEVNULL,
                )

            add_auth(":0")
            endpoint = directory / "screen.sock"
            rd, wr = os.pipe()
            try:
                display = subprocess.Popen(
                    [str(self.xvnc), "-displayfd", str(wr), "-auth", str(authority),
                     "-nolisten", "tcp", "-geometry", "1280x800", "-depth", "24",
                     "-rfbport", "-1", "-rfbunixpath", str(endpoint), "-rfbunixmode", "0600",
                     "-SecurityTypes", "None", "-AcceptCutText=0", "-SendCutText=0"],
                    pass_fds=(wr,), env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                )
                cleanup.callback(stop, display)
            finally:
                os.close(wr)
            try:
                if not select.select([rd], [], [], 4)[0]:
                    raise TimeoutError("RDP display did not start")
                number = os.read(rd, 32).strip()
                if not number.isdigit():
                    raise OSError("RDP display did not start")
            finally:
                os.close(rd)
            env["DISPLAY"] = ":" + number.decode("ascii")
            add_auth(env["DISPLAY"])
            fingerprint = self.targets[peer_id]
            host = f"[{address}]" if ":" in address else address
            client = subprocess.Popen(
                ["xterm", "-title", "Remote Desktop sign-in", "-geometry", "80x24+16+16",
                 "-e", "xfreerdp3", f"/v:{host}:3389", f"/cert:fingerprint:sha256:{fingerprint}",
                 "/from-stdin", "/f", "/smart-sizing:1280x800", "/log-level:ERROR", "-clipboard"],
                env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            )
            cleanup.callback(stop, client)
            with socket.socket(socket.AF_UNIX) as stream:
                stream.settimeout(3)
                stream.connect(str(endpoint))
                yield stream
