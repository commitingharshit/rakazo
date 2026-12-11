import { Trans, useLingui } from "@lingui/react/macro";
import type { HermesProfileEdit, RpcOutput } from "@rakazo/contracts";
import { Button, Checkbox, OptionSelect, Textarea } from "@rakazo/ui-web";
import { useId, useState } from "react";
import { ConfirmDialog } from "../../../components/ConfirmDialog";
import { SettingsGroup, SettingsRow } from "../../../components/settings/SettingsRows";

type McpEdit = Extract<HermesProfileEdit, { kind: "mcp" }>;
type Server = NonNullable<RpcOutput<"bots/hermesProfile">>["mcpServers"][number];

export function HermesMcpSettings({
  servers,
  revision,
  pending,
  disabled,
  onSave,
}: {
  servers: Server[];
  revision: string;
  pending: boolean;
  disabled: boolean;
  onSave: (edit: McpEdit) => void;
}) {
  const [draft, setDraft] = useState<{
    name: string;
    enabled: boolean;
    revision: string;
    mode: McpEdit["mode"];
    patterns: string;
  }>();
  const { t } = useLingui();
  const labelId = useId();
  const patterns =
    draft?.patterns
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean) ?? [];
  return (
    <SettingsGroup title={<Trans>Hermes MCP connections</Trans>}>
      {servers.length ? (
        servers.map((server) => (
          <SettingsRow
            key={server.name}
            label={server.name}
            description={server.enabled ? <Trans>Enabled</Trans> : <Trans>Disabled</Trans>}
            control={
              <Button
                variant="secondary"
                disabled={disabled || pending}
                onClick={() =>
                  setDraft({
                    name: server.name,
                    revision,
                    enabled: server.enabled,
                    mode: server.include ? "include" : server.exclude.length ? "exclude" : "all",
                    patterns: (server.include ?? server.exclude).join("\n"),
                  })
                }
              >
                <Trans>Edit access</Trans>
              </Button>
            }
          />
        ))
      ) : (
        <SettingsRow label={<Trans>No MCP connections in this Hermes profile.</Trans>} />
      )}
      {draft ? (
        <ConfirmDialog
          title={<Trans>Edit access to {draft.name}</Trans>}
          description={
            <Trans>
              This changes the shared Hermes profile used by Rakazo and Telegram. Run /reload-mcp in
              Telegram to refresh tools in the running gateway.
            </Trans>
          }
          onCancel={() => setDraft(undefined)}
          confirmLabel={<Trans>Save to Hermes</Trans>}
          confirmDisabled={
            draft.revision !== revision ||
            (draft.mode !== "all" &&
              (patterns.length > 200 || patterns.some((line) => line.length > 256)))
          }
          variant="default"
          onConfirm={() => {
            const { patterns: _, ...edit } = draft;
            onSave({ ...edit, kind: "mcp", patterns: draft.mode === "all" ? [] : patterns });
            setDraft(undefined);
          }}
        >
          <label htmlFor={`${labelId}-enabled`} className="flex items-center gap-2">
            <Checkbox
              id={`${labelId}-enabled`}
              checked={draft.enabled}
              onCheckedChange={(checked) => setDraft({ ...draft, enabled: checked === true })}
            />
            <Trans>Enable connection</Trans>
          </label>
          <div className="space-y-2">
            <span id={labelId}>
              <Trans>Tool access</Trans>
            </span>
            <OptionSelect<McpEdit["mode"]>
              aria-labelledby={labelId}
              value={draft.mode}
              options={[
                { value: "all", label: t`All tools` },
                { value: "include", label: t`Allow listed tools only` },
                { value: "exclude", label: t`Block listed tools` },
              ]}
              onValueChange={(mode) => setDraft({ ...draft, mode })}
            />
          </div>
          {draft.mode !== "all" ? (
            <Textarea
              aria-label={t`Tool names or patterns`}
              placeholder={t`One tool name or pattern per line`}
              maxLength={52000}
              value={draft.patterns}
              onChange={(event) => setDraft({ ...draft, patterns: event.target.value })}
            />
          ) : null}
        </ConfirmDialog>
      ) : null}
    </SettingsGroup>
  );
}
