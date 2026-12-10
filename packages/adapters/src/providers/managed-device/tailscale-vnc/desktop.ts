import { request } from "node:http";
import type { Duplex } from "node:stream";
import { ManagedDeviceId } from "@rakazo/contracts";

type DesktopConnection =
  | { status: "connected"; stream: Duplex }
  | { status: "not-enabled" | "busy" | "unavailable" };

/** Opens the approved peer's RFB stream. The provider socket path comes from deployment config. */
export async function openTailnetDesktop(
  socketPath: string,
  deviceId: string,
): Promise<DesktopConnection> {
  const id = ManagedDeviceId.parse(deviceId);
  return new Promise((resolve, reject) => {
    const message = request({
      socketPath,
      path: `/v1/desktop/${id}`,
      headers: { Connection: "Upgrade", Upgrade: "rfb" },
    });
    message.setTimeout(10_000, () => message.destroy(new Error("Desktop provider timed out")));
    message.once("response", (response) => {
      response.destroy();
      if (response.statusCode === 404) resolve({ status: "not-enabled" });
      else if (response.statusCode === 409) resolve({ status: "busy" });
      else resolve({ status: "unavailable" });
    });
    message.once("upgrade", (response, stream, head) => {
      stream.setTimeout(0);
      if (response.statusCode !== 101 || response.headers.upgrade !== "rfb") {
        stream.destroy();
        resolve({ status: "unavailable" });
        return;
      }
      // Node may read the RFB greeting in the same packet as the upgrade headers.
      stream.pause();
      if (head.length) stream.unshift(head);
      resolve({ status: "connected", stream });
    });
    message.once("error", reject);
    message.end();
  });
}
