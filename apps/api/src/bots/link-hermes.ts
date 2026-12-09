import { ORPCError } from "@orpc/server";
import { configuredHermesOrigins, hermesTransport } from "@rakazo/adapters";
import type { Actor } from "@rakazo/contracts";
import { ClientError } from "@rakazo/core";
import type { createRepos } from "@rakazo/db";
import { bestEffort } from "@rakazo/logging";
import type { RouterDeps } from "../router.js";

export async function linkHermes(
  deps: Pick<RouterDeps, "prisma" | "secrets">,
  repos: ReturnType<typeof createRepos>,
  actor: Actor,
  input: { name: string; origin: string; key: string; requestId: string },
  signal = new AbortController().signal,
) {
  const origin = input.origin.replace(/\/$/, "");
  if (!configuredHermesOrigins().includes(origin)) {
    throw new ORPCError("FORBIDDEN", {
      message: "This Hermes gateway is not enabled on this server.",
    });
  }

  const spawnKey = `external-agent:${actor.userId}:${input.requestId}`;
  const existing = await deps.prisma.bot.findUnique({
    where: { spaceId_spawnKey: { spaceId: actor.spaceId, spawnKey } },
    select: { id: true, userId: true, externalAgentLink: { select: { origin: true } } },
  });
  if (existing) {
    if (existing.userId !== actor.userId || existing.externalAgentLink?.origin !== origin) {
      throw new ORPCError("CONFLICT", {
        message: "This request is already linked to another gateway.",
      });
    }
    return repos.getBotView(actor, existing.id);
  }

  try {
    await hermesTransport({ origin, key: input.key }).checkCapabilities();
  } catch {
    throw new ClientError(
      "BAD_REQUEST",
      "Could not verify this Hermes gateway. Check the gateway key and supported features.",
    );
  }
  signal.throwIfAborted();
  const stored = await deps.secrets.put(input.key, {
    operationId: input.requestId,
    traceId: input.requestId,
    userId: actor.userId,
    spaceId: actor.spaceId,
    signal,
  });
  try {
    const bot = await repos.createBot(actor, {
      name: input.name,
      description: "Linked Hermes agent",
      instructions: "",
      notifyOnFinish: true,
      dailyCheckIns: false,
      fleetManagement: false,
      conversationMode: "private",
      spawnKey,
      seed: async (tx, botId) => {
        signal.throwIfAborted();
        await tx.secret.create({
          data: {
            id: stored.id,
            userId: actor.userId,
            spaceId: actor.spaceId,
            kind: "external-agent",
            ciphertext: stored.ciphertext,
          },
        });
        await tx.externalAgentLink.create({
          data: { botId, provider: "hermes", origin, secretId: stored.id },
        });
      },
    });
    const binding = await deps.prisma.externalAgentLink.findUnique({
      where: { botId: bot.id },
      select: { origin: true, bot: { select: { userId: true } } },
    });
    if (binding?.origin !== origin || binding.bot.userId !== actor.userId) {
      throw new ORPCError("CONFLICT", {
        message: "This request is already linked to another gateway.",
      });
    }
    return bot;
  } finally {
    if (deps.secrets.isRemote(stored.ciphertext)) {
      await bestEffort(
        "remove unused external agent credential",
        (async () => {
          const referenced = await deps.prisma.secret.findUnique({
            where: { id: stored.id },
            select: { id: true },
          });
          if (!referenced) await deps.secrets.delete(stored.ciphertext, stored.id);
        })(),
      );
    }
  }
}
