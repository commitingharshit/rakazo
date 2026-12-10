import { Trans, useLingui } from "@lingui/react/macro";
import type { UserDeviceSummary } from "@rakazo/contracts";
import { OptionSelect } from "@rakazo/ui-web";
import type { QueryKey } from "@tanstack/react-query";
import { useQuery } from "@tanstack/react-query";
import { useId } from "react";
import { useSave, useSpaceQueries } from "../../lib/query/query";
import { SettingsRow } from "../settings/SettingsRows";

const AUTOMATIC = "automatic";

export function AgentComputerChoice({
  devices,
  deviceListKey,
}: {
  devices: UserDeviceSummary[];
  deviceListKey: QueryKey;
}) {
  const { t } = useLingui();
  const id = useId();
  const queries = useSpaceQueries();
  const query = queries.devices.agentComputer.queryOptions();
  const choice = useQuery(query);
  const update = useSave({
    save: (deviceId: string | null, rpc) => rpc.devices.setAgentComputer({ deviceId }),
    stale: [query.queryKey, deviceListKey],
    failed: t`Could not change agent computer`,
  });

  if (!choice.data || (!choice.data.deviceId && devices.length === 0)) return null;
  const preferred = choice.data.deviceId;
  const listed = devices.some((device) => device.deviceId === preferred);
  const options = [
    { value: AUTOMATIC, label: t`Automatic` },
    ...devices.map((device) => ({
      value: device.deviceId,
      label: device.connected ? device.name : t`${device.name} (offline)`,
    })),
    ...(preferred && !listed ? [{ value: preferred, label: t`Unavailable computer` }] : []),
  ];

  return (
    <SettingsRow
      label={<Trans>Preferred paired computer</Trans>}
      labelFor={id}
      description={<Trans>Used when a bot works on one of your paired computers.</Trans>}
      control={
        <OptionSelect
          id={id}
          aria-labelledby={`${id}-label`}
          value={preferred ?? AUTOMATIC}
          options={options}
          disabled={update.pending}
          onValueChange={(value) => update.run(value === AUTOMATIC ? null : value)}
          size="sm"
        />
      }
    />
  );
}
