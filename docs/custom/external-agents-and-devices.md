# External agent chats and managed computers

## Chat ownership

Rakazo is the shared client and conversation entry point. A native Rakazo agent keeps the current execution path, settings, history, and computer defaults. Linking an existing agent creates a Rakazo reference to its runtime and profile. The external runtime owns its system prompt, tools, models, memory, routines, and upstream session history. Import remains a separate workflow for creating a native copy.

For Hermes, send user turns to the running profile API. Bind each linked Rakazo conversation to one Hermes API session, created on demand. The same Rakazo conversation maps to the same session from web, Electron, and mobile. Additional clients never need the Hermes endpoint or credential. Telegram continues through its existing Hermes session. Opening or mirroring Telegram transcripts is a separate, explicit feature that requires verified session ownership, account consent, and conflict handling.

## Discovery and reuse

| Area | Existing implementation | Extension |
| --- | --- | --- |
| Native chat | `apps/api/src/threads/thread-send.ts`, shared thread contracts, DB message events, existing native executor | Record user intent once and route linked turns after the same author and Space checks. |
| External work | `packages/adapters/src/cloud-agents/cloud-agent-service.ts` has durable external operation IDs, ownership checks, and event persistence | Reuse its transaction, recovery, and provider conventions. Linked chat uses normal reply messages instead of a delegated task card. |
| Hermes | Installed profile API advertises session creation, messages, run events, stop, and idempotency. Authenticated read-only capability discovery returned HTTP 200. | First provider uses session resources and asynchronous runs. Probe supported capabilities at connect time. |
| Devices | `apps/api/src/auth/user-devices.ts` and `packages/adapters/src/computers/host/user-device-gateway.ts` cover paired clients and desktop transport | Extend identity and heartbeat where applicable. Add an explicit managed-device registration and execution grant. |
| Computer viewer | `apps/api/src/computers/screen-proxy.ts`, `apps/web/server/screen-proxy.ts`, takeover and checkpoint paths | Reuse the server-hosted Docker viewer and handoff. Add a visible execution target, session selection, and physical-provider authorization. |
| Tailscale VNC | Linux GTK4 app. Python backend reads Tailscale state, watches local notifications, distinguishes peer presence from RFB readiness, and launches TigerVNC. | Reuse discovery and readiness in a narrow authenticated provider. The reviewed backend launches a native viewer and has no reusable browser stream, scoped command API, or device-level grants. |
| Browser identity | Existing computer browser and checkpoint lifecycle | Add profile metadata and exclusive writer leases around existing storage after persistence is verified. |

The pilot already serves Rakazo privately over Tailscale and presents an HP-hosted Docker bot screen to its Mac client. The current viewer is available from a bot's Computer panel. Managed physical inventory, explicit target routing, and browser profile selection remain product gaps. A tailnet listing alone confers zero execution permissions.

## Implementation order

1. **Linked chat transport.** Add a provider-neutral external connection owned by a user within a Space, a bot/profile binding, a conversation/session binding, and a turn/run binding. Reuse encrypted secret storage. A linked chat only accepts text initially. Preserve native chat, separate new-agent and link-existing flows, and show provider failures in the existing chat. Expose cancellation only when the provider advertises it.
2. **Reliable Hermes turns.** Use server-generated IDs for upstream sessions and operations. Persist the message and intent together using Rakazo's message transaction. Submit immediately, with its job infrastructure as the durable recovery path. Use the same idempotency key and exact payload on reconciliation. Serialize submissions per remote session, capture remote run IDs, map status/events onto the existing stream, and insert one reply even if the worker recovers or multiple clients reconnect. Cancel by the owned upstream run ID. Fail closed on unsupported capabilities or a revoked binding. Never automatically run a remote turn through the native executor after a failure.
3. **Clients and ownership.** Share contracts across web/Electron and mobile. Ship native and linked conversation access on each surface, with settings for endpoint verification and ownership. Clearly label Hermes-owned settings and keep the existing SOUL.md editor for native bots. Check user/Space/profile scope at link, open, send, stop, replay, and unlink. Existing bots and their data require no rewrite.
4. **Device inventory and routing.** Show the deployment's Linux host, virtual environments, paired clients, and separately approved physical devices. Add provider discovery with readiness and stable IDs. Default graphical work to the primary host's isolated desktop. For explicit physical requests resolve the user-selected device before any action, check the capability grant and lease at execution, and report unavailability without switching hosts.
5. **Computer workbench.** Show the real session in chat using existing viewer and takeover primitives. Add the device, environment, browser identity, control owner, and ready/offline state. Only offer terminal, files, or browser tabs for implemented and authorized capabilities. Physical screen control requires a revocable, exclusive input lease, and container reset/delete must be unavailable for physical devices.
6. **Browser profiles and rollout.** Identify current profile ownership and physical storage before adding metadata. Reuse existing storage, make sharing explicit, and fence concurrent browser writers. Test restart persistence, permission revocation, and rollback. Default settings stay usable on all existing providers.

## Staging and verification

Keep production services and Telegram in place. Stage with distinct ports, project names, volumes, and secrets. The authenticated gateway connection stays private. Bind each connector to an operator-approved destination and profile, block redirects to other origins, and keep credentials out of clients, prompts, logs, and run output. Require an explicit permission before exposing a physical device capability.

Use a fake Hermes API to test scope isolation, unsupported responses, reconnection, expired grants, duplicate submission, worker restart, and cancellation. Against real Hermes, prove two turns use one profile/session, a replay returns the same run, and an independent Telegram turn remains independently available. Then test both native and linked routes through the Rakazo UI on Mac and another client. Verify that response history and cancel semantics survive a refresh.

Test the physical-device slice with only explicitly registered devices and keep observation separate from input grants. Verify desktop take/release control, offline errors, session expiry, profile persistence across restart, and denied cross-Space actions. Avoid upgrading the existing deployment before a consistent database and volume backup, a restore test, and a reviewed migration. Roll back by disabling the new feature and reverting the staged image version. Use additive schema changes to keep older images compatible.

## First implementation and evidence

The Hermes transport now implements authenticated session creation, idempotent turn submission, and status reads. It rejects URL credentials and redirects. Its fake-HTTP smoke assertions passed. On the installed Hermes profile, a fresh verification session completed two real turns, the second recalled the first reply, and replaying each operation key returned its original run ID. These runs exercised the gateway directly. They did not exercise the Rakazo composer, external agent authorization, streaming, cancellation, or failover.

The server-side VNC discovery and setup tests passed (28 tests). The full suite could not exercise the graphical lifecycle over the headless SSH session. Physical takeover and browser-profile migration remain unverified. The Rakazo chat binding, discovery UI, and isolated staging deployment are pending. No production services were changed.

## Tailscale VNC Mac companion

The Linux audit found a GTK4 client that consumes Tailscale LocalAPI
notifications, tracks stable node IDs, probes the 12-byte RFB greeting, and
hands off authenticated connections to TigerVNC. The Mac companion replicates
Tailscale discovery, explicit host/port selection, and RFB readiness checks. It
uses Apple's Screen Sharing for viewer and credential handling. This is an
outbound human-operated client and runs independently of Rakazo or Hermes.

For later Rakazo integration, lift Linux discovery and readiness into an
authenticated, read-only provider first. Link managed devices to the existing
paired-device transport only after explicit ownership and capability grants.
Raw VNC connections from clients do not imply Rakazo agent access. Keep
physical-viewing leases separate from sandbox lifecycle and require per-device
consent for capture and input. A discovered device with no verified listener
should be shown as reachable on Tailscale with VNC unavailable.

### Enable linked Hermes bots in a development deployment

Set `HERMES_AGENT_ALLOWED_ORIGINS` on the API and worker to a comma-separated
list of operator-approved Hermes API origins. Use an origin with HTTPS and a
trusted certificate, or HTTP loopback when the gateway shares the app
process's network namespace. A container's loopback does not refer to the
Docker host. Keep the gateway private and do not copy the key into the
allowlist.

The web and Electron **New bot** dialog offers **Link existing agent** when
the allowlist is populated. Select a gateway and enter its credential. The
API checks that it supports session resources, asynchronous runs, run
status, stop, and idempotency before creating an owner-private linked bot.
The key is kept in Rakazo's secret store. The selected gateway must still
be enabled on the worker when a turn runs.

Linked turns currently accept plain text. Hermes owns the linked session
history and execution settings. The API's revoke operation preserves the
local binding and transcript and refuses future sends. The conversation
UI does not yet surface that operation or Hermes approval prompts.

### Staging evidence

The source-built application started in an isolated Compose project with
independent credentials, volumes, and loopback ports. The API and worker
reached Hermes over a TLS relay on the staging network. Hermes advertised
idempotency as an object with support and durability flags, and the
capability check now recognizes that representation.

Through the authenticated staging RPC, a fixture gateway verified private
bot linking, two turns on one session, persisted replies, and replay of
client nonces without new run IDs. Against the live profile, linking and
remote run submission succeeded, but the Codex provider returned a usage
limit and Hermes's configured fallback credential had expired. A live
reply through the app is still a release gate.

The live staging smoke test subsequently passed with the staging relay
selecting Hermes's Codex provider and the profile's configured model.
Two replies were read back from the same Rakazo conversation and client
nonce replays reused their original run IDs. Production settings were
not changed by this test.

The production restore rehearsal restored a live PostgreSQL dump into a
disposable database on an internal Docker network. It retained all 414
previously applied migrations and accepted the staged migration chain,
including the three linked-agent tables. A separate read-only application
volume archive restored into a disposable volume and matched its archive.
Both backup streams passed checksum verification.

The live dump and volume archive were captured independently for restore
testing. Take a fresh coordinated snapshot with application writers
quiesced before cutover. Keep the original image and Compose configuration
available and verify whether a rollback can use the migrated schema or
requires restoring the coordinated snapshot before admitting new writes.

### Production rollout

The previous release booted against the migrated staging database. Its web
entry point and API health endpoint responded. Reinstalling the custom
image restored the linked-agent staging smoke, including two live
Codex-backed replies in the same chat.

The primary self-hosted deployment was then upgraded in place. Before
applying the additive migration, the web, API, worker, and supervisor
services were stopped and PostgreSQL had no other client sessions in the
application database. A fresh database dump and archives of application
data, ingress, and web assets passed checksum verification. The migration,
API, worker, web, and supervisor passed their rollout checks. The
existing private web address answered from a Mac, and its installed client
showed the existing workspace and conversation.

The production Hermes relay uses an unexposed Docker HTTPS endpoint and a
host-local Unix socket managed by a restartable service. Its authenticated
capability probe passed. Codex is selected on linked Rakazo runs at the
relay. The Hermes profile remains the owner of its behavior and sessions.
The production owner opened the private linked conversation in the
installed Mac client. Two messages received live Codex replies. The
second reply recalled the first, and the database recorded one remote
session and two remote runs for the same owner-private chat.

### Link an existing Hermes profile as a server operator

The self-hosted admin command links an existing workspace member to an
allowlisted Hermes origin through the same implementation as the app
dialog. It verifies membership before accepting the key, writes the link
with the member's tenant permissions, and reads the key from standard
input. The key never appears in command arguments or command output.
Generate a UUID for the request and reuse it if you retry the same link.

```sh
docker compose exec -T api node dist/cli/admin.js bot link-hermes \
  person@example.test SPACE_ID "Research agent" https://hermes.example.test \
  11a5a2da-e2fa-4f0f-9c70-b6c9dda49b9a < /secure/path/gateway-key
```

The staging operator command refused a Space without membership. It
created one link for a valid member and returned the same bot ID when the
same request was repeated.

### Tailscale VNC discovery provider

The Linux provider reuses the installed manager's Tailscale status parser
and RFB readiness check over a private, versioned Unix socket. Its adapter
validated live discovery from a staging API container. The selected Mac
was online on Tailscale, and its desktop listener refused the connection.
A readiness request for an unregistered node was denied. The response
contains stable node IDs, status, and display information. It omits peer
addresses and credentials.

The local provider is ready for the managed-device registry. The staging
test mounted the socket into a one-off API container. The chat application
still needs the owner-scoped registry, device management UI, and authorized
screen sessions before it can route a physical computer request.

### Register a managed computer

The operator can assign an approved Tailscale device to a specific account
in a specific Space. The node must be discoverable and enabled for desktop
readiness in the Linux provider. Use the ID from the operator discovery
command.

```sh
node dist/cli/admin.js device tailscale-status --json
node dist/cli/admin.js device register-tailscale person@example.test SPACE_ID NODE_ID
```

Set `TAILSCALE_VNC_SOCKET` to the socket path inside the API container and
mount the provider socket directory read-only. The registry stores the stable
node ID and a display label. A repeat registration updates that label and
keeps the existing registry ID. Space Settings shows each person's registered
computers and separates Tailscale presence from an explicit desktop check.
People can remove their own entries. Space membership removal also deletes
the associated entries.

The additive migration passed local PostgreSQL policy tests for owner
visibility, cross-user and cross-Space isolation, repeat registration,
membership checks, and cascade on membership removal. The browser fixture
verified the list, readiness result, removal, and cancellation in both
themes. A registered computer can report readiness. Screen streaming,
input control, and agent execution require separate session permissions.

### Private physical desktop stream

The Linux provider can now open a private RFB stream for a peer the
operator has explicitly enabled for desktop transport. Readiness-only
peers remain denied. The provider resolves the current Tailscale address
from the stable node ID, validates the actual connection's RFB greeting,
and holds one stream per peer with a finite lifetime. The remote VNC
server still owns its own login. Automated tests exercised bidirectional
bytes, invalid greetings, excluded peers, concurrent open, expiry, and
reopening after expiry.

This transports keyboard and pointer input as well as pixels. Before
linking it to the app, add browser upgrade authorization and revocation
using the managed device registry. Agent control and view-only grants
need individual enforcement.

### Browser viewing and control

Managed Computers in Space Settings can grant interactive desktop access
to an enrolled computer after the provider enables that computer's stream.
The app starts with access off. Granting it requires owner confirmation.
The viewer sends keyboard and pointer input and uses the desktop's own VNC
authentication. Rakazo does not store the desktop password.

The browser WebSocket requires a trusted Origin and a signed-in Space
member with the device's current access grant. It holds that grant's ID
and rechecks the sign-in, Space, and grant every two seconds. Removing the
device, disabling access, or invalidating the sign-in closes the stream.
The provider independently bounds one stream per device and a 30-minute
lifetime. Systems that request additional server identity verification
are refused until a verification flow is available.

In staging, the device registry passed registration, retry, isolation,
and authenticated readiness checks against the deployed database and API.
The real Tailnet provider reported the selected Mac's listener as refused.
A local browser fixture exercised the viewer with actual RFB pixels and
input over the WebSocket and verified live disconnection after revocation
in both themes. These tests use a simulated VNC endpoint for screen data.

### Managed desktop production rollout

The release built from `9962fc7` is running at the existing private
application address. A production database copy restored successfully and
accepted both managed-device migrations. The previous production build
booted against the upgraded staging database and passed a live Alfred
conversation smoke test. The release build then repeated the same smoke test.

Before production cutover, application writers stopped and the PostgreSQL
dump plus application, ingress and web asset archives passed checksum
verification. The new API, worker, supervisor, web endpoint and private
Tailnet provider passed health checks. The production Compose configuration
now pins the release image.

A signed-in Mac client displayed the enrolled device and successfully
checked its desktop readiness. The device was reachable on the tailnet
and refused the readiness probe at the desktop listener. Its registry
entry had no interactive access grant. Staging opened an authenticated
stream to a synthetic desktop only after owner opt-in. It rejected
missing credentials, an alternate Origin, a different Space, and a
different device ID. Revocation closed the live stream and rejected
subsequent attempts.

### Computer inventory in chat and Settings

The Computers button opens a panel beside each chat. Its agent desktop
preview names the execution environment. Docker-based agents have an
isolated desktop on the Rakazo server. Physical Tailscale VNC computers
appear in a searchable list with independent network and VNC status.

Settings → Computers identifies the connected server and the current app
client. Desktop clients can open the existing Change server flow there.
Tailscale VNC controls manual sessions. Agent access lists clients that
have paired via the native app and lets the account choose the preferred
paired computer. An explicitly chosen client is not replaced by a
different paired client when it goes offline. The automatic choice keeps
its existing behavior. Preference changes affect future device selection.
Requests already bound to a device keep using that device.

The deployed Linux client uses the signed upstream AppImage extracted
into a user-local directory. Extraction allows the client to run without
the system's legacy FUSE library. The user's app-menu launcher reads the
desktop client's saved server configuration, including changes made via
the native server picker.

### Goals and computer permissions

The composer keeps the model picker and adds shortcuts to goals, computers,
and permissions. A saved objective belongs to one agent. Work on goal
starts one chat turn. Pause prevents another turn from being started through
that control. The Computers page uses the paired HP provider to read the
root filesystem's capacity after confirmation.

For longer-running goals, store the target computer, environment, model,
stop condition, and budget with the goal. Check current permissions before
each new step. Pause at the next action boundary if the user pauses the
goal, or if the goal needs a grant the agent lacks. Record progress and
pending approvals so the user can resume the same goal after an app or
worker restart.

For work outside Docker, ask which enrolled computer and directory the
operator wants to use. The operating system account, agent policy, and
session grant together determine which actions the host provider can
perform. Show the chosen device, directory and action in the approval
request. Bind the grant to that scope and recheck it on use. For cleanup,
inventory candidates first, show the precise deletion scope and separately
request approval before executing it. Test expiry, revocation, path
traversal and symlink changes between inventory and execution.

### MCP discovery and native settings

The current import previews remote MCP definitions from JSON and saves the
selected entries disabled. An owner can assign a reviewed connection to a
specific agent and choose the tools it can use.

When an operator links Claude Code, Codex CLI, Hermes, OpenClaw or NanoClaw,
start read-only discovery on the computer that runs the selected harness.
Show progress and distinguish a missing installation, unreadable config,
and an installation with zero MCP connections. Ask which profile or project
to use when multiple scopes exist. Use a version-aware adapter for each
harness and report whether it supports discovery, tool policy, and editing.
Additional harnesses can implement these same capabilities.

Preview server names, transports, config scope, and explicit tool policies.
Keep credentials in their source secret store. Keep stdio servers on their
original host and require approval of the exact executable and arguments
before enabling one. Discovery alone never launches it. Preserve each
connection's source and scope so Rakazo can tell where a proposed change
would apply.

For an operator who opts into managing a linked harness, present the native
config diff and detect concurrent edits before writing it. Use the harness
API when available. Otherwise validate a narrowly scoped edit, preserve
unrelated settings, and atomically replace the config on its own host.
Apply the smallest reload the harness supports and re-read the effective
policy. Where the harness cannot express a per-tool restriction, show that
limit and require server-level policy or a separate profile. Verify an
allowed tool and a denied tool through both Rakazo and the native entry
point. For Hermes, that includes Telegram when it shares the edited
profile.
