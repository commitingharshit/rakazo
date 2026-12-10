import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openTailnetDesktop } from "./desktop.js";

describe("Tailnet desktop upgrade", () => {
  let directory: string;
  let socketPath: string;
  let server: ReturnType<typeof createServer>;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "rvnc-"));
    socketPath = join(directory, "p.sock");
    server = createServer();
    server.listen(socketPath);
    await once(server, "listening");
  });

  afterEach(async () => {
    server.close();
    await once(server, "close");
    await rm(directory, { recursive: true, force: true });
  });

  it("preserves data read with the upgrade headers and sends input back", async () => {
    let upstreamInput: Buffer | undefined;
    server.once("upgrade", (req, socket) => {
      expect(req.url).toBe("/v1/desktop/registered");
      expect(req.headers.upgrade).toBe("rfb");
      socket.write(
        "HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: rfb\r\n\r\nRFB 003.008\n",
      );
      socket.once("data", (data) => {
        upstreamInput = data;
        socket.end();
      });
    });

    const result = await openTailnetDesktop(socketPath, "registered");
    expect(result.status).toBe("connected");
    if (result.status !== "connected") return;
    const data = once(result.stream, "data");
    result.stream.resume();
    expect((await data)[0].toString()).toBe("RFB 003.008\n");
    const closed = once(result.stream, "end");
    result.stream.end(Buffer.from([1, 2, 3]));
    await closed;
    expect(upstreamInput).toEqual(Buffer.from([1, 2, 3]));
  });

  it("distinguishes lack of enablement and an active session", async () => {
    server.on("upgrade", (req, socket) => {
      const status = req.url?.endsWith("/busy") ? "409 Conflict" : "404 Not Found";
      socket.end(`HTTP/1.1 ${status}\r\nContent-Length: 0\r\n\r\n`);
    });
    await expect(openTailnetDesktop(socketPath, "missing")).resolves.toEqual({
      status: "not-enabled",
    });
    await expect(openTailnetDesktop(socketPath, "busy")).resolves.toEqual({ status: "busy" });
    await expect(openTailnetDesktop(socketPath, "../elsewhere")).rejects.toThrow();
  });
});
