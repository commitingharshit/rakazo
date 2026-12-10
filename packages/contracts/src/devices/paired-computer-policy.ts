import { z } from "zod";
import { Id } from "../ids.js";

const BrowserScope = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("all") }),
  z.object({ kind: z.literal("agent"), botId: Id }),
]);

export const PairedComputerPolicy = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("sandbox") }),
  z.object({ mode: z.literal("browser"), scope: BrowserScope }),
]);

export type PairedComputerPolicy = z.infer<typeof PairedComputerPolicy>;

export function pairedComputerPolicyFor(access: unknown, spaceId: string) {
  const entry = (access as Record<string, unknown> | null | undefined)?.[spaceId];
  if (entry === undefined) return undefined;
  return PairedComputerPolicy.safeParse(entry).data ?? { mode: "sandbox" as const };
}

const browserApps = new Set(["chromium", "firefox", "google chrome", "microsoft edge", "safari"]);

export function allowsPairedBrowser(
  policy: PairedComputerPolicy | undefined,
  botId: string,
  app?: string,
): boolean {
  return (
    policy === undefined ||
    (policy.mode === "browser" &&
      (policy.scope.kind === "all" || policy.scope.botId === botId) &&
      app !== undefined &&
      browserApps.has(app.toLowerCase()))
  );
}
