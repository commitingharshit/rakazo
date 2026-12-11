import { Trans, useLingui } from "@lingui/react/macro";
import type { BotMcpServer } from "@rakazo/contracts";
import { Button, Checkbox, Textarea } from "@rakazo/ui-web";
import { useId, useState } from "react";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { useSave, useSpaceQueries } from "../../lib/query/query";

export function AgentMcpTools({
  assignment,
  botName,
  serverName,
}: {
  assignment: BotMcpServer;
  botName: string;
  serverName: string;
}) {
  const { t } = useLingui();
  const id = useId();
  const queries = useSpaceQueries();
  const [edit, setEdit] = useState<{ all: boolean; tools: string; revision: string }>();
  const tools =
    edit?.tools
      .split("\n")
      .map((name) => name.trim())
      .filter(Boolean) ?? [];
  const save = useSave({
    save: (draft: NonNullable<typeof edit>, rpc) =>
      rpc.mcp.assignments.limitTools({
        assignmentId: assignment.id,
        updatedAt: draft.revision,
        allowAllTools: draft.all,
        allowedTools: draft.all ? [] : tools,
      }),
    stale: [
      queries.mcp.assignments.list.queryOptions({ input: { botId: assignment.botId } }).queryKey,
      queries.mcp.assignments.all.queryKey(),
    ],
    failed: t`Could not save tool access`,
    onSaved: () => setEdit(undefined),
  });
  return (
    <>
      <Button
        size="sm"
        variant="secondary"
        onClick={() =>
          setEdit({
            all: assignment.allowAllTools,
            tools: assignment.allowedTools.join("\n"),
            revision: assignment.updatedAt,
          })
        }
      >
        <Trans>Tool access</Trans>
      </Button>
      {edit ? (
        <ConfirmDialog
          title={
            <Trans>
              {serverName} tools for {botName}
            </Trans>
          }
          description={
            <Trans>
              Enter exact MCP tool names. An empty list blocks every tool on this connection.
            </Trans>
          }
          confirmLabel={<Trans>Save tool access</Trans>}
          busy={save.pending}
          confirmDisabled={
            !edit.all && (tools.length > 500 || tools.some((name) => name.length > 200))
          }
          variant="default"
          onCancel={() => setEdit(undefined)}
          onConfirm={() => save.run(edit)}
        >
          <label htmlFor={id} className="flex items-center gap-2">
            <Checkbox
              id={id}
              checked={edit.all}
              onCheckedChange={(checked) => setEdit({ ...edit, all: checked === true })}
            />
            <Trans>Allow all tools</Trans>
          </label>
          {!edit.all ? (
            <Textarea
              aria-label={t`Allowed tool names`}
              placeholder={t`One tool name per line`}
              maxLength={100500}
              value={edit.tools}
              onChange={(event) => setEdit({ ...edit, tools: event.target.value })}
            />
          ) : null}
        </ConfirmDialog>
      ) : null}
    </>
  );
}
