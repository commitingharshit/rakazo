import { ORPCError } from "@orpc/server";
import { Id, LinkHermesInput } from "@rakazo/contracts";
import { createRepos, publishRosterChange, recordSecurityEvent, runAsTenant } from "@rakazo/db";
import { linkHermes } from "../../bots/link-hermes.js";
import { adminEmail, findAdminAccount } from "./account-target.js";
import type { AdminCommand } from "./admin-command.js";
import { AdminCommandError } from "./admin-command.js";

const TargetInput = LinkHermesInput.omit({ key: true }).extend({ spaceId: Id });

export const botLinkHermesCommand: AdminCommand = {
  path: ["bot", "link-hermes"],
  usage: "<email> <space-id> <name> <origin> <request-id> < gateway-key-file",
  flags: [],
  parse: ([address, spaceId, name, origin, requestId, ...extra]) => {
    const email = adminEmail(address);
    const target = TargetInput.safeParse({ spaceId, name, origin, requestId });
    if (!email || !target.success || extra.length) return null;
    return async ({ prisma, secrets, realtime, signal }) => {
      const user = await findAdminAccount(prisma, email);
      const membership = await prisma.spaceMember.findUnique({
        where: { spaceId_userId: { spaceId: target.data.spaceId, userId: user.id } },
        select: {
          spaceId: true,
          space: { select: { pausedAt: true, deletingAt: true } },
          member: { select: { user: { select: { deactivatedAt: true } } } },
        },
      });
      if (!membership || membership.member.user.deactivatedAt)
        throw new AdminCommandError("The account must be an active member of that Space");
      if (membership.space.pausedAt || membership.space.deletingAt)
        throw new AdminCommandError("That Space is paused or being deleted");

      const key = await readGatewayKey();
      const actor = {
        userId: user.id,
        email: user.email,
        spaceId: membership.spaceId,
        isDeploymentOwner: false,
      };
      let bot: Awaited<ReturnType<typeof linkHermes>>;
      try {
        bot = await runAsTenant(actor, () =>
          linkHermes(
            { prisma, secrets },
            createRepos(prisma),
            actor,
            { ...target.data, key },
            signal,
          ),
        );
      } catch (error) {
        if (error instanceof ORPCError) throw new AdminCommandError(error.message);
        throw error;
      }

      await recordSecurityEvent({
        type: "credential.changed",
        userId: actor.userId,
        spaceId: actor.spaceId,
        metadata: {
          procedure: "admin.bot.linkHermes",
          kind: "external-agent",
          botId: bot.id,
          by: "operator",
        },
      });
      await publishRosterChange(realtime, { userIds: [actor.userId] });
      return { text: `Linked ${bot.name} (${bot.id}).`, json: { botId: bot.id } };
    };
  },
};

async function readGatewayKey(): Promise<string> {
  if (process.stdin.isTTY)
    throw new AdminCommandError("Supply the Hermes gateway key through stdin");
  process.stdin.setEncoding("utf8");
  let input = "";
  for await (const chunk of process.stdin) {
    input += chunk;
    if (input.length > 8192) throw new AdminCommandError("Hermes gateway key exceeds the limit");
  }
  const key = LinkHermesInput.shape.key.safeParse(input);
  if (!key.success) throw new AdminCommandError("Supply a valid Hermes gateway key through stdin");
  return key.data;
}
