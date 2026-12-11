import {
  claimDeviceWork,
  pairedPhone,
  phoneState,
  setPhoneGrant,
  submitDeviceResult,
} from "@rakazo/adapters";
import { agentComputer, setAgentComputer } from "../devices/agent-computer.js";
import { managedDeviceRegistry } from "../devices/managed-devices.js";
import {
  listPairedComputerPolicies,
  setPairedComputerPolicy,
} from "../devices/paired-computer-policy.js";
import type { RouterContext } from "./context.js";

/** A paired phone proves itself with its credential, under the sign-in that paired it. */
export function devicesRoutes(ctx: RouterContext) {
  const { deps, authed } = ctx;
  const registry = managedDeviceRegistry(deps);
  const phone = (context: { actor: { userId: string }; sessionId?: string }, token: string) =>
    pairedPhone(deps.prisma, token, {
      userId: context.actor.userId,
      sessionId: context.sessionId,
    });
  return {
    devices: {
      pairedComputerPolicies: authed.devices.pairedComputerPolicies.handler(({ context }) =>
        listPairedComputerPolicies(deps.prisma, context.actor),
      ),
      setPairedComputerPolicy: authed.devices.setPairedComputerPolicy.handler(
        ({ context, input }) =>
          setPairedComputerPolicy(deps.prisma, context.actor, input.deviceId, input.policy),
      ),
      agentComputer: authed.devices.agentComputer.handler(({ context }) =>
        agentComputer(deps.prisma, context.actor.userId),
      ),
      setAgentComputer: authed.devices.setAgentComputer.handler(({ context, input }) =>
        setAgentComputer(deps.prisma, context.actor.userId, input.deviceId),
      ),
      managed: authed.devices.managed.handler(({ context }) => registry.list(context.actor)),
      addDiscovered: authed.devices.addDiscovered.handler(({ context, input }) =>
        registry.addDiscovered(context.actor, input.deviceId),
      ),
      managedHostStorage: authed.devices.managedHostStorage.handler(({ context, input }) =>
        registry.hostStorage(context.actor, input.deviceId),
      ),
      checkManagedRdp: authed.devices.checkManagedRdp.handler(({ context, input }) =>
        registry.checkRdp(context.actor, input.deviceId),
      ),
      checkManagedDesktop: authed.devices.checkManagedDesktop.handler(({ context, input }) =>
        registry.checkDesktop(context.actor, input.deviceId),
      ),
      setManagedDesktop: authed.devices.setManagedDesktop.handler(({ context, input }) =>
        registry.setDesktop(context.actor, input.deviceId, input.enabled),
      ),
      removeManaged: authed.devices.removeManaged.handler(({ context, input }) =>
        registry.remove(context.actor, input.deviceId),
      ),
      phone: authed.devices.phone.handler(async ({ context, input }) =>
        phoneState(deps.prisma, await phone(context, input.deviceToken)),
      ),
      grant: authed.devices.grant.handler(async ({ context, input }) =>
        setPhoneGrant(
          deps.prisma,
          await phone(context, input.deviceToken),
          input.action,
          input.granted,
        ),
      ),
      claim: authed.devices.claim.handler(async ({ context, input }) => {
        const paired = await phone(context, input.deviceToken);
        return { work: paired ? await claimDeviceWork(deps.prisma, paired) : [] };
      }),
      result: authed.devices.result.handler(async ({ context, input }) => {
        const paired = await phone(context, input.deviceToken);
        return {
          accepted: paired
            ? await submitDeviceResult(deps, paired, input.invocationId, input.result)
            : false,
        };
      }),
    },
  };
}
