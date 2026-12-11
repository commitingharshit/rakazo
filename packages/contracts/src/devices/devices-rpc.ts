import { oc } from "@orpc/contract";
import * as z from "zod";
import { Id } from "../ids.js";
import {
  DeviceGrantInput,
  DevicePhoneSchema,
  DeviceResultInput,
  DeviceTokenInput,
  DeviceWorkSchema,
} from "./device-actions.js";

import {
  ManagedDesktopReadinessSchema,
  ManagedDeviceInventorySchema,
  ManagedDeviceReadinessInput,
  ManagedHostStorageSchema,
} from "./managed-device.js";

import { PairedComputerPolicy } from "./paired-computer-policy.js";

/** Calls a paired phone makes with its own credential, under the sign-in that paired it. */
export const devicesRpc = {
  devices: {
    pairedComputerPolicies: oc.output(z.record(Id, PairedComputerPolicy)),
    setPairedComputerPolicy: oc
      .input(z.object({ deviceId: Id, policy: PairedComputerPolicy }))
      .output(z.object({ ok: z.literal(true) })),
    managed: oc.output(ManagedDeviceInventorySchema),
    agentComputer: oc.output(z.object({ deviceId: Id.nullable() })),
    setAgentComputer: oc
      .input(z.object({ deviceId: Id.nullable() }))
      .output(z.object({ deviceId: Id.nullable() })),
    addDiscovered: oc.input(ManagedDeviceReadinessInput).output(z.object({ ok: z.literal(true) })),
    managedHostStorage: oc
      .input(ManagedDeviceReadinessInput)
      .output(ManagedHostStorageSchema.nullable()),
    checkManagedRdp: oc
      .input(ManagedDeviceReadinessInput)
      .output(z.object({ ready: z.boolean().nullable() })),
    checkManagedDesktop: oc
      .input(ManagedDeviceReadinessInput)
      .output(ManagedDesktopReadinessSchema),
    setManagedDesktop: oc
      .input(ManagedDeviceReadinessInput.extend({ enabled: z.boolean() }))
      .output(z.object({ enabled: z.boolean() })),
    removeManaged: oc.input(ManagedDeviceReadinessInput).output(z.object({ ok: z.literal(true) })),
    phone: oc.input(DeviceTokenInput).output(DevicePhoneSchema),
    grant: oc.input(DeviceGrantInput).output(DevicePhoneSchema),
    /** Claims the work waiting for this device and returns its commands. */
    claim: oc.input(DeviceTokenInput).output(z.object({ work: z.array(DeviceWorkSchema) })),
    result: oc.input(DeviceResultInput).output(z.object({ accepted: z.boolean() })),
  },
};
