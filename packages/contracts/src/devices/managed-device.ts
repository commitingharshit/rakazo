import * as z from "zod";

export const ManagedDeviceId = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/);

const tailnetFields = {
  address: z.union([z.ipv4(), z.ipv6()]).optional(),
  dnsName: z
    .string()
    .regex(/^[a-zA-Z0-9.-]+$/)
    .nullish(),
};

const DiscoveredDeviceSchema = z.object({
  ...tailnetFields,
  providerDeviceId: ManagedDeviceId,
  name: z.string().min(1),
  platform: z.string().min(1),
  online: z.boolean().nullable(),
  lastSeen: z.string().nullable(),
  canCheckDesktop: z.boolean(),
  desktopEnabled: z.boolean().default(false),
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

export const ManagedHostStorageSchema = z.object({
  total: z.number().int().nonnegative(),
  available: z.number().int().nonnegative(),
  used: z.number().int().nonnegative(),
});

export interface ManagedDeviceDiscoveryProvider {
  discoverDevices(): Promise<z.infer<typeof ManagedDeviceDiscoverySchema>>;
  hostStorage(deviceId: string): Promise<z.infer<typeof ManagedHostStorageSchema> | null>;
  checkRdp(deviceId: string): Promise<{ ready: boolean } | null>;
  checkDesktop(deviceId: string): Promise<z.infer<typeof ManagedDesktopReadinessSchema> | null>;
}

export const TAILSCALE_VNC = "tailscale-vnc";
export const MANAGED_DESKTOP_SOCKET_PATH = "/api/managed-desktop/connect";

const ManagedDeviceSummarySchema = z.object({
  ...tailnetFields,
  id: ManagedDeviceId,
  name: z.string(),
  platform: z.string(),
  network: z.enum(["online", "offline", "unknown"]),
  canCheckDesktop: z.boolean(),
  desktopSupported: z.boolean(),
  desktopEnabled: z.boolean(),
});

export const ManagedDeviceInventorySchema = z.object({
  providerConfigured: z.boolean(),
  devices: z.array(ManagedDeviceSummarySchema),
  discovered: z
    .array(
      ManagedDeviceSummarySchema.pick({
        id: true,
        name: true,
        platform: true,
        network: true,
        address: true,
        dnsName: true,
      }),
    )
    .default([]),
});

export const ManagedDeviceReadinessInput = z.object({ deviceId: ManagedDeviceId });
