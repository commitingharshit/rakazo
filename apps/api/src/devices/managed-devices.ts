import { randomUUID } from "node:crypto";
import { ORPCError } from "@orpc/server";
import { tailscaleVncDiscovery } from "@rakazo/adapters";
import type { Actor } from "@rakazo/contracts";
import { TAILSCALE_VNC } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import { recordSecurityEvent } from "@rakazo/db";
import { getLogger } from "@rakazo/logging";
import type { RouterDeps } from "../router.js";

export function managedDeviceRegistry({ prisma, env }: Pick<RouterDeps, "prisma" | "env">) {
  const socket = env.tailscaleVncSocket;
  const provider = socket ? tailscaleVncDiscovery(socket) : undefined;
  const owner = ({ userId, spaceId }: Actor) => ({ userId, spaceId, provider: TAILSCALE_VNC });

  // Tailnet inventory is private to a deployment-configured member and space.
  const canDiscover = (actor: Actor) =>
    env.tailscaleVncInventoryOwner === `${actor.userId}:${actor.spaceId}`;

  const getDevice = (actor: Actor, id: string) =>
    prisma.managedDevice.findFirst({
      where: { id, ...owner(actor) },
      select: { providerDeviceId: true, desktopGrantId: true },
    });

  return {
    async list(actor: Actor) {
      const registered = await prisma.managedDevice.findMany({
        where: owner(actor),
        orderBy: [{ name: "asc" }, { id: "asc" }],
        select: {
          id: true,
          name: true,
          platform: true,
          providerDeviceId: true,
          desktopGrantId: true,
        },
      });
      const discovery =
        provider &&
        (registered.length > 0 || canDiscover(actor)) &&
        (await provider.discoverDevices().catch(providerUnavailable));
      const peers = new Map(
        discovery ? discovery.devices.map((device) => [device.providerDeviceId, device]) : [],
      );

      return {
        providerConfigured: Boolean(provider),
        discovered: canDiscover(actor)
          ? ((discovery || null)?.devices
              .filter(
                (peer) =>
                  !registered.some((device) => device.providerDeviceId === peer.providerDeviceId),
              )
              .map((peer) => ({
                id: peer.providerDeviceId,
                name: peer.name,
                platform: peer.platform,
                address: peer.address,
                dnsName: peer.dnsName,
                network: networkStatus(peer.online),
              })) ?? [])
          : [],
        devices: registered.map(({ providerDeviceId, desktopGrantId, ...device }) => {
          const peer = peers.get(providerDeviceId);
          return {
            ...device,
            ...(canDiscover(actor) ? { address: peer?.address, dnsName: peer?.dnsName } : {}),
            network: networkStatus(peer?.online),
            canCheckDesktop: peer?.canCheckDesktop === true,
            desktopSupported: peer?.desktopEnabled === true,
            desktopEnabled: desktopGrantId !== null,
          };
        }),
      };
    },
    async addDiscovered(actor: Actor, id: string) {
      if (!provider || !canDiscover(actor)) throw new ORPCError("NOT_FOUND");
      const discovery = await provider.discoverDevices().catch(providerUnavailable);
      const peer =
        discovery?.available && discovery.devices.find((device) => device.providerDeviceId === id);
      if (!peer) throw new ORPCError("NOT_FOUND");
      await registerManagedDevice(prisma, actor, peer);
      return { ok: true as const };
    },
    async hostStorage(actor: Actor, id: string) {
      const device = await getDevice(actor, id);
      if (!device || !canDiscover(actor)) throw new ORPCError("NOT_FOUND");
      return (
        (await provider?.hostStorage(device.providerDeviceId).catch(providerUnavailable)) ?? null
      );
    },
    async checkRdp(actor: Actor, id: string) {
      const device = await getDevice(actor, id);
      if (!device || !canDiscover(actor)) throw new ORPCError("NOT_FOUND");
      const result = await provider?.checkRdp(device.providerDeviceId).catch(providerUnavailable);
      return { ready: result?.ready ?? null };
    },
    async checkDesktop(actor: Actor, id: string) {
      const device = await getDevice(actor, id);
      if (!device) throw new ORPCError("NOT_FOUND");
      const state =
        provider &&
        (await provider.checkDesktop(device.providerDeviceId).catch(providerUnavailable));
      return state || { version: 1 as const, state: "unavailable" as const };
    },
    async setDesktop(actor: Actor, id: string, enabled: boolean) {
      const device = await getDevice(actor, id);
      if (!device) throw new ORPCError("NOT_FOUND");

      if (enabled) {
        const discovery = provider && (await provider.discoverDevices().catch(providerUnavailable));
        if (
          !discovery?.available ||
          !discovery.devices.some(
            (peer) => peer.providerDeviceId === device.providerDeviceId && peer.desktopEnabled,
          )
        ) {
          throw new ORPCError("FORBIDDEN", {
            message: "Desktop access is disabled in the Tailnet provider.",
          });
        }
      }

      const { count } = await prisma.managedDevice.updateMany({
        where: { ...owner(actor), id, desktopGrantId: enabled ? null : { not: null } },
        data: { desktopGrantId: enabled ? randomUUID() : null },
      });
      if (count) {
        await recordSecurityEvent({
          type: enabled ? "managed_device.desktop_enabled" : "managed_device.desktop_disabled",
          spaceId: actor.spaceId,
          userId: actor.userId,
          metadata: { deviceId: id, by: "owner" },
        });
      }
      return { enabled: (await getDevice(actor, id))?.desktopGrantId != null };
    },
    async desktopBinding(actor: Actor, id: string) {
      const device = await getDevice(actor, id);
      if (!device?.desktopGrantId) return null;
      return { peerId: device.providerDeviceId, grantId: device.desktopGrantId };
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
