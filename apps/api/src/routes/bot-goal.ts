import { ClientError } from "@rakazo/core";
import type { RouterContext } from "./context.js";

export function botGoalRoutes({ deps, authed }: RouterContext) {
  return {
    goal: authed.bots.goal.handler(async ({ context: { actor }, input }) => {
      const bot = await deps.prisma.bot.findFirst({
        where: {
          id: input.botId,
          spaceId: actor.spaceId,
          userId: actor.userId,
          archivedAt: null,
        },
        select: { goalObjective: true, goalPaused: true },
      });
      return bot?.goalObjective ? { objective: bot.goalObjective, paused: bot.goalPaused } : null;
    }),
    saveGoal: authed.bots.saveGoal.handler(async ({ context: { actor }, input }) => {
      const { count } = await deps.prisma.bot.updateMany({
        where: {
          id: input.botId,
          spaceId: actor.spaceId,
          userId: actor.userId,
          archivedAt: null,
          goalObjective: input.expected?.objective ?? null,
          goalPaused: input.expected?.paused ?? false,
        },
        data: {
          goalObjective: input.goal?.objective ?? null,
          goalPaused: input.goal?.paused ?? false,
        },
      });
      if (!count) throw new ClientError("CONFLICT", "The goal changed. Reload it and try again.");
      return input.goal;
    }),
  };
}
