import { ORPCError } from "@orpc/server";
import type { Actor, PairedComputerPolicy } from "@rakazo/contracts";
import {
  PAIRED_DEVICE_KIND,
  PairedComputerPolicy as PolicySchema,
  pairedComputerPolicyFor,
} from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import { lockOwner, readJsonColumn, runAsSystem } from "@rakazo/db";
import { z } from "zod";

const pairedComputers = (userId: string) => ({
  userId,
  kind: PAIRED_DEVICE_KIND.computer,
  revokedAt: null,
});

export async function listPairedComputerPolicies(prisma: PrismaClient, actor: Actor) {
  const devices = await runAsSystem("read the member's paired computer permissions", () =>
    prisma.userDevice.findMany({
      where: pairedComputers(actor.userId),
      select: { id: true, agentAccess: true },
    }),
  );
  const policies: Record<string, PairedComputerPolicy> = {};
  for (const device of devices) {
    const policy = pairedComputerPolicyFor(device.agentAccess, actor.spaceId);
    if (policy) policies[device.id] = policy;
  }
  return policies;
}

export async function setPairedComputerPolicy(
  prisma: PrismaClient,
  actor: Actor,
  deviceId: string,
  policy: PairedComputerPolicy,
) {
  if (policy.mode === "browser" && policy.scope.kind === "agent") {
    const bot = await prisma.bot.findFirst({
      where: {
        id: policy.scope.botId,
        spaceId: actor.spaceId,
        userId: actor.userId,
        archivedAt: null,
      },
      select: { id: true },
    });
    if (!bot) throw new ORPCError("NOT_FOUND", { message: "Owned agent not found in this space." });
  }

  await runAsSystem("change the member's paired computer permissions", () =>
    prisma.$transaction(async (tx) => {
      await lockOwner(tx, actor.userId, "user-devices");
      const device = await tx.userDevice.findFirst({
        where: { id: deviceId, ...pairedComputers(actor.userId) },
        select: { agentAccess: true, platform: true },
      });
      if (!device) throw new ORPCError("NOT_FOUND", { message: "Paired computer not found." });
      if (policy.mode === "browser" && !["darwin", "win32"].includes(device.platform))
        throw new ORPCError("BAD_REQUEST", {
          message: "Browser control is unavailable on this computer.",
        });
      const previous = readJsonColumn(
        z.record(z.string(), PolicySchema),
        device.agentAccess,
        { table: "user_devices", column: "agentAccess", id: deviceId },
        "reject",
      );
      await tx.userDevice.update({
        where: { id: deviceId },
        data: {
          agentAccess: {
            ...previous,
            [actor.spaceId]: policy,
          },
        },
      });
    }),
  );
  return { ok: true as const };
}
