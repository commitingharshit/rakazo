import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import { MANAGED_DESKTOP_SOCKET_PATH } from "@rakazo/contracts/managed-device";
import { getLogger } from "@rakazo/logging";
import type { RawData } from "ws";
import { WebSocket, WebSocketServer } from "ws";
import { openTailnetDesktop } from "./desktop.js";

const CHECK_INTERVAL_MS = 2_000;
const MAX_INPUT_BYTES = 1024 * 1024;

type DesktopBinding = {
  peerId: string;
  isCurrent: () => Promise<boolean>;
};

export function tailnetDesktopBrowserBridge({
  socketPath,
  authorize,
  checkInterval = CHECK_INTERVAL_MS,
}: {
  socketPath: string;
  authorize: (request: IncomingMessage, url: URL) => Promise<DesktopBinding | null>;
  checkInterval?: number;
}) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_INPUT_BYTES });
  const pending = new Set<Duplex>();
  let closed = false;

  async function attach(ws: WebSocket, binding: DesktopBinding) {
    ws.on("error", () => ws.terminate());
    const connection = await openTailnetDesktop(socketPath, binding.peerId);
    if (connection.status !== "connected") {
      ws.close(1013, connection.status === "busy" ? "Desktop busy" : "Desktop unavailable");
      return;
    }

    const { stream } = connection;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const end = () => {
      clearTimeout(timer);
      stream.destroy();
      ws.terminate();
    };
    ws.once("close", end);
    stream.once("close", end);
    stream.once("error", end);
    const check = async () => {
      if (ws.readyState !== WebSocket.OPEN || stream.destroyed || !(await binding.isCurrent())) {
        end();
        return false;
      }
      if (ws.readyState !== WebSocket.OPEN || stream.destroyed) return false;
      timer = setTimeout(() => void check().catch(end), checkInterval);
      timer.unref();
      return true;
    };
    try {
      if (!(await check())) return;
      stream.on("data", (bytes: Buffer) => {
        stream.pause();
        ws.send(bytes, { binary: true }, (error) => {
          if (error) end();
          else stream.resume();
        });
      });
      ws.on("message", (data: RawData, isBinary) => {
        if (!isBinary || stream.destroyed) return end();
        const bytes = Array.isArray(data) ? Buffer.concat(data) : Buffer.from(new Uint8Array(data));
        if (!stream.write(bytes)) {
          ws.pause();
          stream.once("drain", () => ws.resume());
        }
      });
      stream.resume();
    } catch (error) {
      end();
      throw error;
    }
  }

  return {
    handleUpgrade(request: IncomingMessage, socket: Duplex, head: Buffer) {
      const url = URL.parse(request.url ?? "/", "http://managed-desktop.local");
      if (url?.pathname !== MANAGED_DESKTOP_SOCKET_PATH) return false;
      const onError = () => socket.destroy();
      socket.on("error", onError);
      const reject = () => {
        if (!socket.destroyed) {
          socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n");
        }
      };
      if (closed) {
        reject();
        return true;
      }
      pending.add(socket);
      void authorize(request, url)
        .then((binding) => {
          if (!binding || closed) return reject();
          if (socket.destroyed) return;
          socket.off("error", onError);
          wss.handleUpgrade(request, socket, head, (ws) => {
            void attach(ws, binding).catch(() => {
              getLogger().warn("Managed desktop stream failed");
              ws.terminate();
            });
          });
        })
        .catch(() => {
          getLogger().warn("Managed desktop upgrade authorization failed");
          reject();
        })
        .finally(() => pending.delete(socket));
      return true;
    },
    close() {
      closed = true;
      for (const socket of pending) socket.destroy();
      for (const ws of wss.clients) ws.terminate();
      wss.close();
    },
  };
}
