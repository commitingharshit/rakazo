import { readFile } from "node:fs/promises";
import { ORPCError } from "@orpc/server";
import { configuredHermesOrigins } from "@rakazo/adapters";
import type { Actor, HermesProfileEdit } from "@rakazo/contracts";
import { HermesProfileSchema } from "@rakazo/contracts";
import type { z } from "zod";
import type { RouterDeps } from "../router.js";

export async function hermesProfile(
  deps: Pick<RouterDeps, "prisma">,
  actor: Actor,
  botId: string,
  edit?: z.infer<typeof HermesProfileEdit>,
) {
  if (
    botId !== process.env.HERMES_PROFILE_EDITOR_BOT_ID ||
    !process.env.HERMES_PROFILE_EDITOR_KEY_FILE
  )
    return null;
  const link = await deps.prisma.externalAgentLink.findFirst({
    where: {
      botId,
      provider: "hermes",
      revokedAt: null,
      bot: { spaceId: actor.spaceId, userId: actor.userId, archivedAt: null },
    },
    select: { origin: true },
  });
  if (!link || !configuredHermesOrigins().includes(link.origin)) return null;
  const key = await readFile(process.env.HERMES_PROFILE_EDITOR_KEY_FILE, "utf8");
  const response = await fetch(new URL("/v1/rakazo-profile", link.origin), {
    method: edit ? "POST" : "GET",
    headers: { Authorization: `Bearer ${key.trim()}`, "Content-Type": "application/json" },
    body: edit ? JSON.stringify(edit) : undefined,
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
  });
  if (response.status === 409)
    throw new ORPCError("CONFLICT", { message: "Alfred’s profile changed. Reload before saving." });
  if (!response.ok)
    throw new ORPCError("SERVICE_UNAVAILABLE", {
      message: "Hermes profile editor is unavailable.",
    });
  return HermesProfileSchema.parse(await response.json());
}
