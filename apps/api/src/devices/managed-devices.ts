import { ORPCError } from "@orpc/server";
import { tailscaleVncDiscovery } from "@rakazo/adapters";
import type { Actor } from "@rakazo/contracts";
import { TAILSCALE_VNC } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import { recordSecurityEvent } from "@rakazo/db";
import { getLogger } from "@rakazo/logging";
import type { RouterDeps } from "../router.js";

export function managedDeviceRegistry({ prisma, env }: Pick<RouterDeps, "prisma" | "env">) {
  const provider = env.tailscaleVncSocket && tailscaleVncDiscovery(env.tailscaleVncSocket);
  const owner = ({ userId, spaceId }: Actor) => ({ userId, spaceId, provider: TAILSCALE_VNC });

  return {
    async list(actor: Actor) {
      const registered = await prisma.managedDevice.findMany({
        where: owner(actor),
        orderBy: [{ name: "asc" }, { id: "asc" }],
        select: { id: true, name: true, platform: true, providerDeviceId: true },
      });
      const discovery =
        provider &&
        registered.length > 0 &&
        (await provider.discoverDevices().catch(providerUnavailable));
      const peers = new Map(
        discovery ? discovery.devices.map((device) => [device.providerDeviceId, device]) : [],
      );

      return {
        providerConfigured: Boolean(provider),
        devices: registered.map(({ providerDeviceId, ...device }) => {
          const peer = peers.get(providerDeviceId);
          return {
            ...device,
            network: networkStatus(peer?.online),
            canCheckDesktop: peer?.canCheckDesktop === true,
          };
        }),
      };
    },
    async checkDesktop(actor: Actor, id: string) {
      const device = await prisma.managedDevice.findFirst({
        where: { id, ...owner(actor) },
        select: { providerDeviceId: true },
      });
      if (!device) throw new ORPCError("NOT_FOUND");
      const state =
        provider &&
        (await provider.checkDesktop(device.providerDeviceId).catch(providerUnavailable));
      return state || { version: 1 as const, state: "unavailable" as const };
    },
    async remove(actor: Actor, id: string) {
      const { count } = await prisma.managedDevice.deleteMany({ where: { id, ...owner(actor) } });
      if (count) {
        await recordSecurityEvent({
          type: "managed_device.removed",
          spaceId: actor.spaceId,
          userId: actor.userId,
          metadata: { deviceId: id, by: "owner" },
        });
      }
      return { ok: true as const };
    },
  };
}

function providerUnavailable() {
  getLogger().warn("Tailscale VNC provider unavailable");
  return null;
}

function networkStatus(online: boolean | null | undefined): "online" | "offline" | "unknown" {
  switch (online) {
    case true:
      return "online";
    case false:
      return "offline";
    default:
      return "unknown";
  }
}

export async function registerManagedDevice(
  prisma: PrismaClient,
  actor: Actor,
  peer: { providerDeviceId: string; name: string; platform: string },
) {
  const { spaceId, userId } = actor;
  const identity = {
    spaceId,
    userId,
    provider: TAILSCALE_VNC,
    providerDeviceId: peer.providerDeviceId,
  };
  return prisma.managedDevice.upsert({
    where: { spaceId_userId_provider_providerDeviceId: identity },
    create: { ...identity, name: peer.name, platform: peer.platform },
    update: { name: peer.name, platform: peer.platform },
    select: { id: true, name: true },
  });
}
