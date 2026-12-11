import { Trans, useLingui } from "@lingui/react/macro";
import type { RpcOutput } from "@rakazo/contracts";
import { Button, Popover, PopoverContent, PopoverTrigger, Textarea } from "@rakazo/ui-web";
import { useQuery } from "@tanstack/react-query";
import { Goal, Monitor, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { useSave, useSpaceQueries } from "../../../lib/query/query";

export function ChatGoal({
  botId,
  running,
  onComputers,
  onPermissions,
  threadId,
}: {
  botId: string;
  running: boolean;
  onComputers: () => void;
  onPermissions: () => void;
  threadId?: string;
}) {
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const input = { botId };
  const options = queries.bots.goal.queryOptions({ input });
  const read = useQuery(options);
  const goal = read.data;
  const [objective, setObjective] = useState("");
  const save = useSave({
    save: (next: RpcOutput<"bots/goal">, rpc) =>
      rpc.bots.saveGoal({ ...input, goal: next, expected: goal ?? null }),
    stale: [options.queryKey],
    failed: t`Could not save goal`,
  });

  const work = useSave({
    save: (text: string, rpc) =>
      rpc.threads.send({
        botId,
        text,
        expectedThreadId: threadId,
        clientNonce: crypto.randomUUID(),
      }),
    failed: t`Could not start work on goal`,
  });

  return (
    <div className="pointer-events-auto mx-auto flex w-full max-w-3xl flex-wrap items-center gap-2 px-4 pb-2">
      <Popover>
        <PopoverTrigger render={<Button variant="secondary" size="sm" className="max-w-full" />}>
          <Goal />
          <span className="truncate">{goal?.objective ?? t`Goal`}</span>
          {goal?.paused ? <Trans>Paused</Trans> : null}
        </PopoverTrigger>
        <PopoverContent className="space-y-3" align="start">
          {goal ? (
            <>
              <p className="text-body whitespace-pre-wrap">{goal.objective}</p>
              <div className="flex flex-wrap justify-end gap-2">
                <Button variant="ghost" disabled={save.pending} onClick={() => save.run(null)}>
                  <Trans>Clear goal</Trans>
                </Button>
                <Button
                  variant="secondary"
                  disabled={save.pending}
                  onClick={() => save.run({ ...goal, paused: !goal.paused })}
                >
                  {goal.paused ? <Trans>Resume</Trans> : <Trans>Pause</Trans>}
                </Button>
                <Button
                  disabled={running || goal.paused || work.pending}
                  onClick={() => work.run(goal.objective)}
                >
                  <Trans>Work on goal</Trans>
                </Button>
              </div>
            </>
          ) : (
            <>
              <Textarea
                aria-label={t`Goal objective`}
                placeholder={t`Describe the outcome you want`}
                value={objective}
                maxLength={3000}
                onChange={(event) => setObjective(event.target.value)}
              />
              <Button
                disabled={!objective.trim() || save.pending || !read.isSuccess}
                onClick={() => save.run({ objective: objective.trim(), paused: false })}
              >
                <Trans>Set goal</Trans>
              </Button>
            </>
          )}
        </PopoverContent>
      </Popover>
      <Button variant="ghost" size="sm" onClick={onComputers}>
        <Monitor />
        <Trans>Computer</Trans>
      </Button>
      <Button variant="ghost" size="sm" onClick={onPermissions}>
        <ShieldCheck />
        <Trans>Permissions</Trans>
      </Button>
    </div>
  );
}
