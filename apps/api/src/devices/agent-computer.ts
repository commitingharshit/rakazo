import { ORPCError } from "@orpc/server";
import { PAIRED_DEVICE_KIND } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import { lockOwner, runAsSystem } from "@rakazo/db";

export async function agentComputer(prisma: PrismaClient, userId: string) {
  const user = await runAsSystem("read the account's preferred paired computer", () =>
    prisma.user.findUnique({
      where: { id: userId },
      select: { preferredComputerDeviceId: true },
    }),
  );
  return { deviceId: user?.preferredComputerDeviceId ?? null };
}

export async function setAgentComputer(
  prisma: PrismaClient,
  userId: string,
  deviceId: string | null,
) {
  await runAsSystem("set the account's preferred paired computer", () =>
    prisma.$transaction(async (tx) => {
      await lockOwner(tx, userId, "user-devices");
      if (deviceId !== null) {
        const device = await tx.userDevice.findFirst({
          where: { id: deviceId, userId, revokedAt: null, kind: PAIRED_DEVICE_KIND.computer },
          select: { id: true },
        });
        if (!device) throw new ORPCError("NOT_FOUND", { message: "Paired computer not found." });
      }
      await tx.user.update({
        where: { id: userId },
        data: { preferredComputerDeviceId: deviceId },
      });
    }),
  );
  return { deviceId };
}
