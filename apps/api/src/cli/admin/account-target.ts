import type { PrismaClient } from "@rakazo/db";
import { z } from "zod";
import { AdminCommandError } from "./admin-command.js";

export function adminEmail(address: string | undefined) {
  return z.email().safeParse(address?.trim()).data;
}

export async function findAdminAccount(prisma: PrismaClient, email: string) {
  const accounts = await prisma.user.findMany({
    where: { email: { equals: email, mode: "insensitive" } },
    select: { id: true, email: true },
    take: 2,
  });
  if (accounts.length !== 1 || !accounts[0])
    throw new AdminCommandError("No single account has that email");
  return accounts[0];
}

export async function findActiveAdminSpaceMember(
  prisma: PrismaClient,
  email: string,
  spaceId: string,
) {
  const user = await findAdminAccount(prisma, email);
  const membership = await prisma.spaceMember.findUnique({
    where: { spaceId_userId: { spaceId, userId: user.id } },
    select: {
      space: { select: { pausedAt: true, deletingAt: true } },
      member: { select: { user: { select: { deactivatedAt: true } } } },
    },
  });
  if (!membership || membership.member.user.deactivatedAt)
    throw new AdminCommandError("The account must be an active member of that Space");
  if (membership.space.pausedAt || membership.space.deletingAt)
    throw new AdminCommandError("That Space is paused or being deleted");
  return { userId: user.id, email: user.email, spaceId, isDeploymentOwner: false };
}
