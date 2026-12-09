# Tailnet Viewer for macOS

A native Mac companion for the Linux Tailscale VNC manager. It uses an existing
Tailscale installation, lists peers by stable node ID, distinguishes tailnet
presence from VNC readiness, and opens a verified VNC address in Apple's Screen
Sharing app. You can also enter a host and custom port manually. Screen Sharing
handles authentication and the remote display.

## Build and verify

Requires macOS 13 or later and Swift 5.9 or later.

```sh
tools/tailscale-vnc-mac/verify.sh
tools/tailscale-vnc-mac/build-app.sh /path/to/output
```

Open the generated app bundle on the Mac where it was built. It is ad-hoc signed
for local use. Select an authorized peer or enter an authorized endpoint, then
choose **Connect with Screen Sharing**. A VNC greeting confirms that the server
speaks VNC. Screen Sharing confirms credentials and opens the session.

This first version supports manual refresh and explicit outbound VNC
connections. The Linux manager's continuous readiness monitoring, saved
profiles, and target-specific setup workflows are follow-on work. The Mac app
does not modify Tailscale, enable inbound sharing, collect VNC passwords, or
grant agents access to any physical device.
