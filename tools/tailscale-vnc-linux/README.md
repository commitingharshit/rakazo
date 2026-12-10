# Tailscale VNC provider for Rakazo

Run the provider alongside the existing Linux Tailscale VNC installation.
It imports the installed manager's status parser and RFB readiness check.
The graphical manager and TigerVNC keep their existing behavior.

```sh
install -d -m 700 /run/user/"$(id -u)"/rakazo-vnc
python3 provider.py \
  --backend-dir "$HOME/.local/share/tailscale-vnc" \
  --socket /run/user/"$(id -u)"/rakazo-vnc/provider.sock
```

The Unix socket is private to the service account. For a containerized
consumer, run with the same numeric UID and mount the socket directory
read-only. The consumer should open the socket from its server process.
Keep the socket directory out of the web server and computer sandboxes.

- `GET /v1/discovery` lists peers with stable Tailscale node IDs. It includes
  the Tailscale online flag and last-seen time. It omits network addresses,
  authentication URLs, credentials, and raw routing information.
- `GET /v1/readiness/<node-id>` checks the current advertised Tailscale address
  for an RFB listener on port 5900. Pass `--probe-peer <node-id>` for each
  peer whose desktop readiness the operator permits the provider to check.
  Unlisted IDs return 404. A successful result verifies the protocol greeting.
  The endpoint leaves VNC authentication and session control to the viewer.
- The adapter at
  `packages/adapters/src/providers/managed-device/tailscale-vnc/provider.ts`
  validates version 1 responses and caps request time and response size.
  Rakazo shows registered devices by default. An operator can additionally expose
  the Tailnet inventory to a single member of a single space by setting
  `TAILSCALE_VNC_INVENTORY_OWNER` to `USER_ID:SPACE_ID` in the API container.
  Discovery and registration leave desktop access disabled.

A supervisor can restart the long-running provider. If it died before
unlinking its socket, have the supervisor remove the stale socket before
starting a new instance in the private directory.

For operator diagnostics from an API container with the socket mounted,
set `TAILSCALE_VNC_SOCKET` to its path inside the container and run:

```sh
node dist/cli/admin.js device tailscale-status --json
node dist/cli/admin.js device tailscale-status NODE_ID
```

## Private desktop transport

Add `--desktop-peer NODE_ID` separately for a peer that the device owner
has approved for interactive viewing and control. The same node also
needs `--probe-peer NODE_ID`. Keeping a node as a readiness target alone
does not enable a stream.

A trusted consumer can request `GET /v1/desktop/NODE_ID` with
`Connection: Upgrade` and `Upgrade: rfb` through the private Unix socket.
A valid `101` response carries raw RFB bytes on the socket. This preserves
the remote VNC server's own authentication handshake. The service accepts
one active stream per target and closes it after at most 30 minutes.
The Node adapter preserves the initial RFB greeting even when it arrives
with the upgrade response.

This is an interactive transport. It does not implement a read-only RFB
protocol between the client and server. The app must enforce owner and
workspace authorization, expiry, and revocation before exposing it to a
browser. The provider socket is not a browser endpoint.

## RDP desktops in the browser viewer

For a desktop that offers RDP, use `--rdp-peer NODE_ID=SHA256` with the
trusted RDP server's SHA-256 certificate fingerprint in hexadecimal. Pass
`--rdp-xvnc /path/to/Xtigervnc` and add the node to `--probe-peer` for
diagnostics. The host also needs `xfreerdp3`, `xterm`, and `xauth`.

The relay starts a private X display for each viewer. The RFB transport is
a mode-0600 Unix socket, with no TCP listener. Viewers enter their existing
RDP credentials in the displayed terminal. The relay does not store them.
The RDP client pins the configured certificate and disables clipboard
redirection. Closing the viewer terminates its RDP client and display.
Enable desktop access for the device in Rakazo before starting a session.
