import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MANAGED_DESKTOP_SOCKET_PATH } from "@rakazo/contracts/managed-device";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { tailnetDesktopBrowserBridge } from "./browser-bridge.js";

describe("managed desktop browser bridge", () => {
  let root: string;
  let provider: ReturnType<typeof createServer>;
  let server: ReturnType<typeof createServer>;
  let bridge: ReturnType<typeof tailnetDesktopBrowserBridge>;
  let url: string;
  let allowed: boolean;
  let active: boolean;
  let opens: number;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "rvnc-"));
    const socketPath = join(root, "p.sock");
    allowed = true;
    active = true;
    opens = 0;
    provider = createServer();
    provider.on("upgrade", (req, stream) => {
      opens += 1;
      expect(req.url).toBe("/v1/desktop/registered");
      stream.on("error", () => stream.destroy());
      stream.on("data", (data) => stream.write(data));
      stream.write(
        "HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: rfb\r\n\r\nRFB 003.008\n",
      );
    });
    provider.listen(socketPath);
    await once(provider, "listening");

    bridge = tailnetDesktopBrowserBridge({
      socketPath,
      authorize: async () =>
        allowed ? { peerId: "registered", isCurrent: async () => active } : null,
      checkInterval: 10,
    });
    server = createServer();
    server.on("upgrade", (req, stream, head) => {
      if (!bridge.handleUpgrade(req, stream, head)) stream.destroy();
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Missing fixture port");
    url = `ws://127.0.0.1:${address.port}${MANAGED_DESKTOP_SOCKET_PATH}?space=s&device=d`;
  });

  afterEach(async () => {
    bridge.close();
    server.close();
    provider.close();
    await rm(root, { recursive: true, force: true });
  });

  it("relays binary data and closes an established socket after revocation", async () => {
    const browser = new WebSocket(url);
    const [greeting, binary] = await once(browser, "message");
    expect(greeting.toString()).toBe("RFB 003.008\n");
    expect(binary).toBe(true);
    const echo = once(browser, "message");
    browser.send(Buffer.from([1, 2, 3]));
    expect((await echo)[0]).toEqual(Buffer.from([1, 2, 3]));
    const closed = once(browser, "close");
    active = false;
    await closed;
    expect(opens).toBe(1);
  });

  it("rejects an unauthorized upgrade before opening a provider connection", async () => {
    allowed = false;
    const browser = new WebSocket(url);
    const [error] = await once(browser, "error");
    expect(error.message).toContain("403");
    expect(opens).toBe(0);
  });
});
