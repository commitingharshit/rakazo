import { MANAGED_DESKTOP_SOCKET_PATH } from "@rakazo/contracts/managed-device";

export type ViewerStatus = "connecting" | "connected" | "disconnected" | "verification";
export type Credentials = { username: string; password: string; target: string };

export async function connectManagedDesktop({
  target,
  spaceId,
  deviceId,
  signal,
  status,
  credentials,
}: {
  target: HTMLDivElement;
  spaceId: string;
  deviceId: string;
  signal: AbortSignal;
  status: (state: ViewerStatus) => void;
  credentials: (fields: (keyof Credentials)[]) => void;
}) {
  const { default: RFB } = await import("@novnc/novnc");
  signal.throwIfAborted();
  const url = new URL(MANAGED_DESKTOP_SOCKET_PATH, window.location.origin);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  url.searchParams.set("space", spaceId);
  url.searchParams.set("device", deviceId);
  const rfb = new RFB(target, url.href, { shared: true });
  rfb.scaleViewport = true;
  rfb.resizeSession = false;
  let verifying = false;
  rfb.addEventListener("connect", () => {
    if (!signal.aborted) status("connected");
  });
  rfb.addEventListener("disconnect", () => {
    if (signal.aborted) return;
    credentials([]);
    if (!verifying) status("disconnected");
  });
  rfb.addEventListener("serververification", () => {
    if (signal.aborted) return;
    verifying = true;
    status("verification");
    rfb.disconnect();
  });
  rfb.addEventListener("credentialsrequired", (event) => {
    if (!signal.aborted) credentials(event.detail.types);
  });
  signal.addEventListener("abort", () => rfb.disconnect(), { once: true });
  return rfb;
}
