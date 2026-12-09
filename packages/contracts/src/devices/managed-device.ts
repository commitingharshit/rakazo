import * as z from "zod";

export const ManagedDeviceId = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/);

const DiscoveredDeviceSchema = z.object({
  providerDeviceId: ManagedDeviceId,
  name: z.string().min(1),
  platform: z.string().min(1),
  online: z.boolean().nullable(),
  lastSeen: z.string().nullable(),
  canCheckDesktop: z.boolean(),
});

export const ManagedDeviceDiscoverySchema = z.object({
  version: z.literal(1),
  available: z.boolean(),
  devices: z.array(DiscoveredDeviceSchema),
});

export const ManagedDesktopReadinessSchema = z.object({
  version: z.literal(1),
  state: z.enum(["ready", "refused", "timeout", "not-vnc", "unavailable"]),
});

export interface ManagedDeviceDiscoveryProvider {
  discoverDevices(): Promise<z.infer<typeof ManagedDeviceDiscoverySchema>>;
  checkDesktop(deviceId: string): Promise<z.infer<typeof ManagedDesktopReadinessSchema> | null>;
}
