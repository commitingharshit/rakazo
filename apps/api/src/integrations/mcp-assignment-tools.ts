import type { Actor, RpcInput } from "@rakazo/contracts";
import { ClientError } from "@rakazo/core";
import type { PrismaClient } from "@rakazo/db";
import { personalOrOrganizationItemIn } from "@rakazo/db";
import { mcpAssignmentDto } from "./mcp-servers.js";

export async function limitMcpAssignmentTools(
  prisma: Pick<PrismaClient, "botMcpServer">,
  actor: Actor,
  input: RpcInput<"mcp/assignments/limitTools">,
) {
  const [assignment] = await prisma.botMcpServer.updateManyAndReturn({
    where: {
      id: input.assignmentId,
      spaceId: actor.spaceId,
      userId: actor.userId,
      bot: { archivedAt: null },
      server: personalOrOrganizationItemIn(actor),
      updatedAt: new Date(input.updatedAt),
    },
    data: {
      allowAllTools: input.allowAllTools,
      allowedTools: input.allowAllTools ? [] : [...new Set(input.allowedTools)],
    },
  });
  if (!assignment)
    throw new ClientError("CONFLICT", "The assignment changed. Reload it and try again.");
  return mcpAssignmentDto(assignment);
}
