import { tailscaleVncDiscovery } from "@rakazo/adapters";
import { ManagedDeviceId } from "@rakazo/contracts";
import type { AdminCommand } from "./admin-command.js";
import { AdminCommandError } from "./admin-command.js";

export const tailscaleStatusCommand: AdminCommand = {
  path: ["device", "tailscale-status"],
  usage: "[node-id]",
  flags: [],
  parse: ([nodeId, ...extra]) => {
    if (extra.length || (nodeId !== undefined && !ManagedDeviceId.safeParse(nodeId).success))
      return null;
    return async () => {
      const socket = process.env.TAILSCALE_VNC_SOCKET?.trim();
      if (!socket)
        throw new AdminCommandError("The Tailscale VNC provider socket is not configured");
      const provider = tailscaleVncDiscovery(socket);
      const discovery = await provider.discoverDevices().catch(() => {
        throw new AdminCommandError("Could not read discovery from the Tailscale VNC provider");
      });
      if (!discovery.available) throw new AdminCommandError("Tailscale is currently unavailable");

      if (nodeId) {
        const device = discovery.devices.find((candidate) => candidate.providerDeviceId === nodeId);
        if (!device?.canCheckDesktop)
          throw new AdminCommandError("That peer is unavailable or desktop readiness is disabled");
        const ready = await provider.checkDesktop(nodeId).catch(() => {
          throw new AdminCommandError(
            "Could not read desktop readiness from the Tailscale VNC provider",
          );
        });
        if (!ready) throw new AdminCommandError("Desktop readiness is disabled for that peer");
        const network = device.online === null ? "unknown" : device.online ? "online" : "offline";
        return {
          text: `${device.name}: Tailscale ${network}, desktop ${ready.state}.`,
          json: { device, desktop: ready.state },
        };
      }
      return {
        text: `Discovered ${discovery.devices.length} Tailscale peers.`,
        json: discovery,
      };
    };
  },
};
