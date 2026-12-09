import { abortableDelay, redactSecrets } from "@rakazo/core";
import {
  configuredHermesOrigins,
  hermesRunFailure,
  hermesTransport,
} from "../../providers/external-agent/hermes/transport.js";
import type { RunHold } from "../lifecycle/run-attempt.js";
import { enqueueSteeringContinuation } from "../lifecycle/run-lifecycle.js";

/** Returns false only for a native bot. A linked bot must always use its own harness. */
export async function runExternalAgent(hold: RunHold): Promise<boolean> {
  const { run, deps } = hold;
  const { prisma } = deps;
  const link = await prisma.externalAgentLink.findUnique({
    where: { botId: run.botId },
    include: {
      bot: { select: { userId: true, spaceId: true, name: true } },
      secret: { select: { id: true, userId: true, spaceId: true, kind: true, ciphertext: true } },
    },
  });
  // Revocation leaves this row in place so linked bots cannot fall back to native execution.
  if (!link) return false;

  const finalize = async (
    result:
      | { outcome: "completed"; blocks: [{ kind: "text"; text: string }] }
      | { outcome: "failed"; error: string },
  ) => {
    const finished = await deps.events.finalizeRun({
      spaceId: run.spaceId,
      threadId: run.threadId,
      botId: run.botId,
      runId: run.id,
      taskId: run.taskId,
      attemptId: hold.attempt.id,
      leaseOwner: hold.workerId,
      leaseFence: hold.fence,
      ...result,
    });
    if (finished) {
      hold.stopHeartbeatAfterCompletion();
      await enqueueSteeringContinuation(deps, finished.continuationRunId);
    }
    return true;
  };

  const turn = await prisma.externalAgentTurn.findUnique({
    where: { runId: run.id },
    include: {
      session: { include: { thread: { select: { memberUserId: true, memberBotId: true } } } },
      run: { select: { task: { select: { prompt: true } } } },
    },
  });
  const secret = link.secret;
  if (
    link.provider !== "hermes" ||
    link.revokedAt ||
    !configuredHermesOrigins().includes(link.origin) ||
    link.bot.spaceId !== run.spaceId ||
    link.bot.userId !== run.userId ||
    !secret ||
    secret.kind !== "external-agent" ||
    secret.spaceId !== run.spaceId ||
    secret.userId !== run.userId ||
    run.trigger !== "user" ||
    !turn ||
    turn.threadId !== run.threadId ||
    turn.session.linkBotId !== run.botId ||
    turn.session.thread.memberUserId !== run.userId ||
    turn.session.thread.memberBotId !== run.botId
  ) {
    return finalize({
      outcome: "failed",
      error: "This run is not authorized to use the linked agent.",
    });
  }

  const key = await deps.secretStore.load(secret.ciphertext, secret.id);
  hold.secrets.push(key);
  const gateway = hermesTransport({ origin: link.origin, key });
  const sessionId = turn.session.remoteSessionId;
  const ownsRun = {
    id: run.id,
    status: "running",
    leaseOwner: hold.workerId,
    leaseFence: hold.fence,
  };
  const currentRun = () =>
    prisma.run.findUnique({
      where: { id: run.id },
      select: { status: true, leaseOwner: true, leaseFence: true },
    });
  const stillOwned = (current: Awaited<ReturnType<typeof currentRun>>) =>
    hold.lease.valid &&
    !deps.shutdownSignal?.aborted &&
    current?.status === "running" &&
    current.leaseOwner === hold.workerId &&
    current.leaseFence === hold.fence;

  if (!stillOwned(await currentRun())) return true;
  let remoteRunId = turn.remoteRunId;
  if (!remoteRunId) {
    await gateway.createSession(sessionId, link.bot.name);
    if (!stillOwned(await currentRun())) return true;
    const remote = await gateway.submitTurn(sessionId, turn.run.task.prompt, run.id);
    remoteRunId = remote.run_id;
    await prisma.externalAgentTurn.updateMany({
      where: { runId: run.id, remoteRunId: null, run: ownsRun },
      data: { remoteRunId },
    });
  }

  while (!deps.shutdownSignal?.aborted && hold.lease.valid) {
    const current = await currentRun();
    if (current?.status === "cancelled") {
      await gateway.stopRun(remoteRunId);
      return true;
    }
    if (!stillOwned(current)) return true;
    const binding = await prisma.externalAgentLink.findUnique({
      where: { botId: run.botId },
      select: { revokedAt: true, secretId: true, origin: true },
    });
    if (
      !binding ||
      binding.revokedAt ||
      binding.secretId !== secret.id ||
      binding.origin !== link.origin
    ) {
      await gateway.stopRun(remoteRunId);
      return finalize({ outcome: "failed", error: "Access to the linked agent was revoked." });
    }
    const status = await gateway.runStatus(remoteRunId);
    if (status.session_id !== sessionId) {
      return finalize({
        outcome: "failed",
        error: "The linked agent returned a different session.",
      });
    }
    if (status.status === "completed") {
      const text = redactSecrets(status.output ?? "", hold.secrets).trim();
      return text
        ? finalize({ outcome: "completed", blocks: [{ kind: "text", text }] })
        : finalize({ outcome: "failed", error: "The linked agent completed without a reply." });
    }
    if (
      ["failed", "error", "cancelled", "canceled", "interrupted", "stopped", "timed_out"].includes(
        status.status,
      )
    ) {
      return finalize({
        outcome: "failed",
        error: hermesRunFailure(status.status, status.error),
      });
    }
    await abortableDelay(1500, deps.shutdownSignal);
  }
  return true;
}
