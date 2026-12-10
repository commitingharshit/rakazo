import { Trans, useLingui } from "@lingui/react/macro";
import type { ListedBot, PairedComputerPolicy, UserDeviceSummary } from "@rakazo/contracts";
import { Button, OptionSelect } from "@rakazo/ui-web";
import { useQuery } from "@tanstack/react-query";
import { useId, useState } from "react";
import { AgentComputerChoice } from "../../components/computers/AgentComputerChoice";
import { userDevicesQuery } from "../../components/computers/ComputerDeviceSettings";
import {
  SettingsGroup,
  SettingsListRow,
  SettingsRow,
} from "../../components/settings/SettingsRows";
import { useQueryUserId, useSave, useSpaceQueries } from "../../lib/query/query";
import { ManagedComputersSettings } from "../settings/ManagedComputersSettings";
import { DirectoryPage } from "./DirectoryPage";

export function ComputerDirectoryPage() {
  const queries = useSpaceQueries();
  const { data: account } = useQuery(queries.me.queryOptions());
  const spaceId = account?.spaceId;
  const devicesQuery = userDevicesQuery(useQueryUserId());
  const devices = useQuery(devicesQuery);
  const bots = useQuery(queries.bots.list.queryOptions());
  const policies = useQuery(queries.devices.pairedComputerPolicies.queryOptions());
  const [selectedId, setSelectedId] = useState<string>();
  const selected = devices.data?.devices.find((device) => device.deviceId === selectedId);

  return (
    <DirectoryPage title={<Trans>Computers</Trans>}>
      <div className="grid items-start gap-6 lg:grid-cols-2">
        {spaceId ? (
          <ManagedComputersSettings
            spaceId={spaceId}
            title={<Trans>Tailscale computers</Trans>}
            showWhenUnavailable
            showDiscovered
          />
        ) : null}
        <div className="min-w-0 space-y-5">
          <SettingsGroup title={<Trans>Paired computers</Trans>}>
            {devices.data?.devices.length ? (
              <>
                <AgentComputerChoice
                  devices={devices.data.devices}
                  deviceListKey={devicesQuery.queryKey}
                />
                {devices.data.devices.map((device) => (
                  <SettingsListRow
                    key={device.deviceId}
                    label={device.name}
                    onClick={() => setSelectedId(device.deviceId)}
                    className={selectedId === device.deviceId ? "bg-accent" : undefined}
                  >
                    <span className="text-body-sm text-muted-foreground">
                      {device.connected ? <Trans>Connected</Trans> : <Trans>Offline</Trans>}
                    </span>
                  </SettingsListRow>
                ))}
              </>
            ) : (
              <SettingsRow
                label={
                  devices.isPending ? (
                    <Trans>Loading computers</Trans>
                  ) : devices.isError ? (
                    <Trans>Could not load paired computers</Trans>
                  ) : (
                    <Trans>No paired computers</Trans>
                  )
                }
                description={
                  devices.data ? (
                    <Trans>Enable “Let bots use this computer” in Rakazo Desktop to pair it.</Trans>
                  ) : undefined
                }
              />
            )}
          </SettingsGroup>
          {selected && policies.data ? (
            <ComputerPolicyEditor
              key={selected.deviceId}
              device={selected}
              policy={policies.data[selected.deviceId]}
              agents={bots.data?.filter((bot) => bot.ownedByViewer) ?? []}
            />
          ) : selected && policies.isError ? (
            <Button variant="secondary" onClick={() => void policies.refetch()}>
              <Trans>Retry loading permissions</Trans>
            </Button>
          ) : null}
        </div>
      </div>
    </DirectoryPage>
  );
}

function ComputerPolicyEditor({
  device,
  policy,
  agents,
}: {
  device: UserDeviceSummary;
  policy?: PairedComputerPolicy;
  agents: ListedBot[];
}) {
  const { t } = useLingui();
  const id = useId();
  const queries = useSpaceQueries();
  const [editing, setEditing] = useState(false);
  const [mode, setMode] = useState<PairedComputerPolicy["mode"]>(policy?.mode ?? "sandbox");
  const [scope, setScope] = useState(
    policy?.mode === "browser" && policy.scope.kind === "agent" ? policy.scope.botId : "all",
  );
  const update = useSave({
    save: (next: PairedComputerPolicy, rpc) =>
      rpc.devices.setPairedComputerPolicy({ deviceId: device.deviceId, policy: next }),
    stale: [queries.devices.pairedComputerPolicies.queryKey()],
    failed: t`Could not save computer permissions`,
    onSaved: () => setEditing(false),
  });
  const supportsBrowser = device.platform === "darwin" || device.platform === "win32";
  const scoped = policy?.mode === "browser" ? policy.scope : undefined;
  const scopedName =
    scoped?.kind === "agent" ? agents.find((agent) => agent.id === scoped.botId)?.name : undefined;

  return (
    <SettingsGroup
      title={device.name}
      action={
        !editing ? (
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              setMode(policy?.mode ?? "sandbox");
              setScope(scoped?.kind === "agent" ? scoped.botId : "all");
              setEditing(true);
            }}
          >
            <Trans>Edit permissions</Trans>
          </Button>
        ) : null
      }
    >
      {editing ? (
        <>
          <SettingsRow
            label={<Trans>Agent environment</Trans>}
            labelFor={`${id}-mode`}
            description={
              supportsBrowser ? undefined : (
                <Trans>Native browser control is unavailable on this computer.</Trans>
              )
            }
            control={
              <OptionSelect
                id={`${id}-mode`}
                aria-labelledby={`${id}-mode-label`}
                value={mode}
                options={[
                  { value: "sandbox", label: t`Isolated agent computer` },
                  ...(supportsBrowser
                    ? [{ value: "browser", label: t`This computer’s browser` }]
                    : []),
                ]}
                onValueChange={(value) => setMode(value === "browser" ? "browser" : "sandbox")}
              />
            }
          />
          {mode === "browser" ? (
            <SettingsRow
              label={<Trans>Allow browser access for</Trans>}
              labelFor={`${id}-scope`}
              description={
                <Trans>
                  Uses the browser window and its signed-in sessions. Rakazo’s app approvals still
                  apply.
                </Trans>
              }
              control={
                <OptionSelect
                  id={`${id}-scope`}
                  aria-labelledby={`${id}-scope-label`}
                  value={scope}
                  options={[
                    { value: "all", label: t`All my agents in this space` },
                    ...agents.map((agent) => ({ value: agent.id, label: agent.name })),
                    ...(scope !== "all" && !agents.some((agent) => agent.id === scope)
                      ? [{ value: scope, label: t`Unavailable agent` }]
                      : []),
                  ]}
                  onValueChange={setScope}
                />
              }
            />
          ) : null}
          <div className="flex justify-end gap-2 px-4 py-3">
            <Button variant="secondary" disabled={update.pending} onClick={() => setEditing(false)}>
              <Trans>Cancel</Trans>
            </Button>
            <Button
              disabled={
                update.pending ||
                (mode === "browser" &&
                  scope !== "all" &&
                  !agents.some((agent) => agent.id === scope))
              }
              onClick={() =>
                update.run(
                  mode === "sandbox"
                    ? { mode }
                    : {
                        mode,
                        scope: scope === "all" ? { kind: "all" } : { kind: "agent", botId: scope },
                      },
                )
              }
            >
              <Trans>Save permissions</Trans>
            </Button>
          </div>
        </>
      ) : (
        <SettingsRow
          label={
            policy?.mode === "browser" ? (
              <Trans>This computer’s browser</Trans>
            ) : policy?.mode === "sandbox" ? (
              <Trans>Isolated agent computer</Trans>
            ) : (
              <Trans>Existing pairing permissions</Trans>
            )
          }
          description={
            scoped?.kind === "all" ? (
              <Trans>All my agents in this space</Trans>
            ) : scoped?.kind === "agent" ? (
              (scopedName ?? <Trans>Unavailable agent</Trans>)
            ) : undefined
          }
        />
      )}
    </SettingsGroup>
  );
}
