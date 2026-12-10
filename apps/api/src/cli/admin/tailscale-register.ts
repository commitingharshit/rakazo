import { tailscaleVncDiscovery } from "@rakazo/adapters";
import { Id, ManagedDeviceId } from "@rakazo/contracts";
import { recordSecurityEvent, runAsTenant } from "@rakazo/db";
import { registerManagedDevice } from "../../devices/managed-devices.js";
import { adminEmail, findActiveAdminSpaceMember } from "./account-target.js";
import type { AdminCommand } from "./admin-command.js";
import { AdminCommandError } from "./admin-command.js";

export const tailscaleRegisterCommand: AdminCommand = {
  path: ["device", "register-tailscale"],
  usage: "<email> <space-id> <node-id>",
  flags: [],
  parse: ([address, requestedSpace, requestedNode, ...extra]) => {
    const email = adminEmail(address);
    const spaceId = Id.safeParse(requestedSpace).data;
    const nodeId = ManagedDeviceId.safeParse(requestedNode).data;
    if (!email || !spaceId || !nodeId || extra.length) return null;
    return async ({ prisma, env }) => {
      const actor = await findActiveAdminSpaceMember(prisma, email, spaceId);
      const socket = env.tailscaleVncSocket;
      if (!socket)
        throw new AdminCommandError("The Tailscale VNC provider socket is not configured");

      const discovery = await tailscaleVncDiscovery(socket)
        .discoverDevices()
        .catch(() => {
          throw new AdminCommandError("Could not read discovery from the Tailscale VNC provider");
        });
      const peer = discovery.devices.find((candidate) => candidate.providerDeviceId === nodeId);
      if (!discovery.available || !peer?.canCheckDesktop)
        throw new AdminCommandError("That peer is unavailable or desktop readiness is disabled");

      const device = await runAsTenant(actor, () => registerManagedDevice(prisma, actor, peer));
      await recordSecurityEvent({
        type: "managed_device.registered",
        userId: actor.userId,
        spaceId: actor.spaceId,
        metadata: { deviceId: device.id, by: "operator" },
      });
      return { text: `Registered ${device.name}.`, json: { device } };
    };
  },
};
