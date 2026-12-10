import { Trans, useLingui } from "@lingui/react/macro";
import type { RpcOutput } from "@rakazo/contracts";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@rakazo/ui-web";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import {
  SettingsGroup,
  SettingsListRow,
  SettingsRow,
} from "../../components/settings/SettingsRows";
import { useSave, useSpaceQueries } from "../../lib/query/query";

type Device = RpcOutput<"devices/managed">["devices"][number];
type DesktopState = RpcOutput<"devices/checkManagedDesktop">["state"];

export function ManagedComputersSettings() {
  const query = useSpaceQueries().devices.managed.queryOptions();
  const { data } = useQuery(query);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const device = data?.devices.find(({ id }) => id === selectedId);
  if (!data || (!data.providerConfigured && !data.devices.length)) return null;

  return (
    <SettingsGroup title={<Trans>Managed computers</Trans>}>
      {data.devices.length ? (
        data.devices.map((entry) => (
          <SettingsListRow
            key={entry.id}
            label={entry.name}
            onClick={() => setSelectedId(entry.id)}
          >
            <span className="text-body-sm text-muted-foreground">
              <NetworkStatus network={entry.network} />
            </span>
          </SettingsListRow>
        ))
      ) : (
        <SettingsRow label={<Trans>No managed computers</Trans>} />
      )}
      {device ? (
        <ManagedComputerDetails
          key={device.id}
          device={device}
          onClose={() => setSelectedId(null)}
        />
      ) : null}
    </SettingsGroup>
  );
}

function ManagedComputerDetails({ device, onClose }: { device: Device; onClose: () => void }) {
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const [readiness, setReadiness] = useState<DesktopState | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const check = useSave({
    save: (deviceId: string, rpc) => rpc.devices.checkManagedDesktop({ deviceId }),
    onSaved: (result) => setReadiness(result.state),
    failed: t`Could not check the desktop`,
  });
  const remove = useSave({
    save: (deviceId: string, rpc) => rpc.devices.removeManaged({ deviceId }),
    stale: [queries.devices.managed.queryKey()],
    onSaved: onClose,
    failed: t`Could not remove computer`,
  });

  if (confirmRemove) {
    return (
      <ConfirmDialog
        title={<Trans>Remove {device.name}?</Trans>}
        confirmLabel={<Trans>Remove computer</Trans>}
        onCancel={() => setConfirmRemove(false)}
        busy={remove.pending}
        onConfirm={() => remove.run(device.id)}
      />
    );
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{device.name}</DialogTitle>
          <DialogDescription className="flex flex-wrap gap-x-3">
            <span>{device.platform}</span>
            <span>
              <NetworkStatus network={device.network} />
            </span>
          </DialogDescription>
        </DialogHeader>
        {readiness ? (
          <p className="text-body text-muted-foreground" role="status">
            <DesktopStatus state={readiness} />
          </p>
        ) : null}
        <DialogFooter>
          <Button
            variant="destructive-secondary"
            className="sm:me-auto"
            onClick={() => setConfirmRemove(true)}
          >
            <Trans>Remove computer</Trans>
          </Button>
          <Button
            variant="secondary"
            disabled={check.pending || !device.canCheckDesktop}
            onClick={() => {
              setReadiness(null);
              check.run(device.id);
            }}
          >
            {check.pending ? <Trans>Checking desktop</Trans> : <Trans>Check desktop</Trans>}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function NetworkStatus({ network }: { network: Device["network"] }) {
  switch (network) {
    case "online":
      return <Trans>Online</Trans>;
    case "offline":
      return <Trans>Offline</Trans>;
    case "unknown":
      return <Trans>Network status unknown</Trans>;
  }
}

function DesktopStatus({ state }: { state: DesktopState }) {
  switch (state) {
    case "ready":
      return <Trans>Desktop is ready for a VNC connection.</Trans>;
    case "refused":
      return <Trans>The desktop refused the connection.</Trans>;
    case "timeout":
      return <Trans>The desktop did not respond.</Trans>;
    case "not-vnc":
      return <Trans>The desktop port is running a different service.</Trans>;
    case "unavailable":
      return <Trans>Desktop readiness is unavailable.</Trans>;
  }
}
