import { tailnetDesktopBrowserBridge } from "@rakazo/adapters";
import { ManagedDeviceId } from "@rakazo/contracts";
import { runAsTenant, spacePaused } from "@rakazo/db";
import type { requestSessions } from "../auth/request-session.js";
import type { AppLifecycle } from "../http/app-lifecycle.js";
import type { RouterDeps } from "../router.js";
import { managedDeviceRegistry } from "./managed-devices.js";

export function managedDesktopBrowser({
  deps,
  requestSession,
  trustedOrigin,
  existing,
}: {
  deps: Pick<RouterDeps, "prisma" | "env">;
  requestSession: ReturnType<typeof requestSessions>["requestSession"];
  trustedOrigin: (origin: string) => boolean;
  existing: Pick<AppLifecycle, "handleUpgrade" | "handleInboundUpgrade">;
}) {
  const socketPath = deps.env.tailscaleVncSocket;
  if (!socketPath) return { upgrades: existing, close: () => undefined };
  const registry = managedDeviceRegistry(deps);

  const bridge = tailnetDesktopBrowserBridge({
    socketPath,
    authorize: async (incoming, url) => {
      const origin = incoming.headers.origin;
      if (
        !origin ||
        !/^https?:\/\//.test(origin) ||
        !trustedOrigin(origin) ||
        !incoming.headers.cookie
      )
        return null;
      const spaceId = ManagedDeviceId.safeParse(url.searchParams.get("space")).data;
      const deviceId = ManagedDeviceId.safeParse(url.searchParams.get("device")).data;
      if (!spaceId || !deviceId) return null;

      const request = new Request(new URL(url.pathname, origin), {
        headers: { cookie: incoming.headers.cookie },
      });
      const load = async () => {
        const session = await requestSession(request, true, spaceId);
        if (
          !session ||
          session.actor.spaceId !== spaceId ||
          (await spacePaused(deps.prisma, spaceId))
        ) {
          return null;
        }
        const binding = await runAsTenant(session.actor, () =>
          registry.desktopBinding(session.actor, deviceId),
        );
        return binding && { ...binding, sessionId: session.sessionId };
      };
      const initial = await load();
      return (
        initial && {
          peerId: initial.peerId,
          isCurrent: async () => {
            const current = await load();
            return (
              current?.sessionId === initial.sessionId &&
              current.grantId === initial.grantId &&
              current.peerId === initial.peerId
            );
          },
        }
      );
    },
  });

  const handleUpgrade: NonNullable<AppLifecycle["handleUpgrade"]> = (request, socket, head) => {
    if (bridge.handleUpgrade(request, socket, head)) return;
    if (existing.handleUpgrade) existing.handleUpgrade(request, socket, head);
    else socket.destroy();
  };
  return { upgrades: { ...existing, handleUpgrade }, close: bridge.close };
}
