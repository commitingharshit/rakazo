import { Trans, useLingui } from "@lingui/react/macro";
import type { HermesProfileEdit, RpcOutput } from "@rakazo/contracts";
import { BOT_INSTRUCTIONS_MAX_LENGTH } from "@rakazo/contracts";
import { Button, Textarea } from "@rakazo/ui-web";
import { useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { SettingsGroup, SettingsSwitchRow } from "../../../components/settings/SettingsRows";
import { useSave, useSpaceQueries } from "../../../lib/query/query";
import { HermesMcpSettings } from "./hermes-mcp-settings";

export function HermesProfileSettings({
  botId,
  profile,
}: {
  botId: string;
  profile: NonNullable<RpcOutput<"bots/hermesProfile">>;
}) {
  const { t } = useLingui();
  const id = useId();
  const queries = useSpaceQueries();
  const queryClient = useQueryClient();
  const options = queries.bots.hermesProfile.queryOptions({ input: { botId } });
  const [draft, setDraft] = useState<string>();
  const [revision, setRevision] = useState(profile.revision);
  const save = useSave({
    save: (edit: HermesProfileEdit, rpc) => rpc.bots.updateHermesProfile({ botId, edit }),
    onSaved: (result, edit) => {
      queryClient.setQueryData(options.queryKey, result);
      if (edit.kind === "soul") setDraft(undefined);
      setRevision(result.revision);
    },
  });
  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <label htmlFor={id} className="text-label font-medium">
          <Trans>Hermes SOUL.md</Trans>
        </label>
        <Textarea
          id={id}
          rows={12}
          maxLength={BOT_INSTRUCTIONS_MAX_LENGTH}
          value={draft ?? profile.soul}
          disabled={save.pending}
          onChange={(event) => {
            if (draft === undefined) setRevision(profile.revision);
            setDraft(event.target.value);
          }}
        />
        {draft !== undefined && draft !== profile.soul ? (
          <div className="flex justify-end gap-2">
            <Button variant="secondary" disabled={save.pending} onClick={() => setDraft(undefined)}>
              <Trans>Discard changes</Trans>
            </Button>
            <Button
              disabled={save.pending}
              onClick={() => save.run({ kind: "soul", revision, soul: draft })}
            >
              <Trans>Save to Hermes</Trans>
            </Button>
          </div>
        ) : null}
      </div>
      <SettingsGroup title={<Trans>Hermes tool permissions</Trans>}>
        {profile.toolsets.map((tool) => (
          <SettingsSwitchRow
            key={tool.id}
            label={t`Block ${tool.label}`}
            checked={tool.blocked}
            description={
              tool.blocked
                ? t`Blocked on all Hermes channels`
                : tool.rakazo && tool.telegram
                  ? t`Available in Rakazo and Telegram`
                  : tool.rakazo
                    ? t`Available in Rakazo`
                    : tool.telegram
                      ? t`Available in Telegram`
                      : t`Disabled by platform configuration`
            }
            disabled={save.pending || draft !== undefined}
            onCheckedChange={(blocked) =>
              save.run({ kind: "toolset", revision: profile.revision, id: tool.id, blocked })
            }
          />
        ))}
      </SettingsGroup>
      <HermesMcpSettings
        servers={profile.mcpServers}
        revision={profile.revision}
        pending={save.pending}
        disabled={draft !== undefined}
        onSave={(edit) => save.run(edit)}
      />
      {save.error ? (
        <Button variant="secondary" onClick={() => void queryClient.invalidateQueries(options)}>
          <Trans>Reload Hermes settings</Trans>
        </Button>
      ) : null}
    </div>
  );
}
