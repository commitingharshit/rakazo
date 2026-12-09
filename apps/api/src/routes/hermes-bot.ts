import { ORPCError } from "@orpc/server";
import { configuredHermesOrigins } from "@rakazo/adapters";
import { linkHermes } from "../bots/link-hermes.js";
import type { RouterContext } from "./context.js";

export function hermesBotRoutes({ deps, repos, authed }: RouterContext) {
  return {
    linkedHermesOrigins: authed.bots.linkedHermesOrigins.handler(() => configuredHermesOrigins()),
    linkHermes: authed.bots.linkHermes.handler(({ context, input }) =>
      linkHermes(deps, repos, context.actor, input, context.signal),
    ),
    revokeHermesLink: authed.bots.revokeHermesLink.handler(async ({ context, input }) => {
      const { actor } = context;
      const revoked = await deps.prisma.externalAgentLink.updateMany({
        where: {
          botId: input.botId,
          provider: "hermes",
          bot: { spaceId: actor.spaceId, userId: actor.userId },
        },
        data: { revokedAt: new Date() },
      });
      if (!revoked.count) throw new ORPCError("NOT_FOUND", { message: "Linked agent not found." });
      return { ok: true as const };
    }),
  };
}
