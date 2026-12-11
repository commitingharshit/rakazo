import { request } from "node:http";
import type { ManagedDeviceDiscoveryProvider } from "@rakazo/contracts";
import {
  ManagedDesktopReadinessSchema,
  ManagedDeviceDiscoverySchema,
  ManagedDeviceId,
  ManagedHostStorageSchema,
} from "@rakazo/contracts";
import { z } from "zod";

const MAX_RESPONSE_BYTES = 1024 * 1024;

/** Accepts only an operator-configured local socket, never an address supplied by a client. */
export function tailscaleVncDiscovery(socketPath: string): ManagedDeviceDiscoveryProvider {
  function get(path: string): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const message = request(
        { socketPath, path, signal: AbortSignal.timeout(10_000) },
        async (response) => {
          try {
            if (response.statusCode !== 200) {
              response.destroy();
              if (response.statusCode === 404) resolve(null);
              else reject(new Error("Tailscale VNC provider unavailable"));
              return;
            }
            let bytes = 0;
            const chunks: Buffer[] = [];
            for await (const chunk of response) {
              const buffer = Buffer.from(chunk);
              bytes += buffer.length;
              if (bytes > MAX_RESPONSE_BYTES) throw new Error("Tailscale VNC response too large");
              chunks.push(buffer);
            }
            resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
          } catch (error) {
            reject(error);
          }
        },
      );
      message.once("error", reject);
      message.end();
    });
  }

  return {
    async discoverDevices() {
      return ManagedDeviceDiscoverySchema.parse(await get("/v1/discovery"));
    },
    async hostStorage(deviceId) {
      const data = await get(`/v1/host-storage/${ManagedDeviceId.parse(deviceId)}`);
      return data === null ? null : ManagedHostStorageSchema.parse(data);
    },
    async checkRdp(deviceId) {
      const outcome = await get(`/v1/rdp/${ManagedDeviceId.parse(deviceId)}`);
      return outcome === null ? null : z.object({ ready: z.boolean() }).parse(outcome);
    },
    async checkDesktop(deviceId) {
      const id = ManagedDeviceId.parse(deviceId);
      const outcome = await get(`/v1/readiness/${id}`);
      return outcome === null ? null : ManagedDesktopReadinessSchema.parse(outcome);
    },
  };
}
