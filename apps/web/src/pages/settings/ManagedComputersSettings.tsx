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
  Input,
} from "@rakazo/ui-web";
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { useState } from "react";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import {
  SettingsGroup,
  SettingsListRow,
  SettingsRow,
  SettingsSwitchRow,
} from "../../components/settings/SettingsRows";
import { useSave, useSpaceQueries } from "../../lib/query/query";
import { ManagedDesktopViewer } from "./ManagedDesktopViewer";

type Device = RpcOutput<"devices/managed">["devices"][number];
type DesktopState = RpcOutput<"devices/checkManagedDesktop">["state"];

export function ManagedComputersSettings({
  spaceId,
  title = <Trans>Managed computers</Trans>,
  showWhenUnavailable = false,
  showDiscovered = false,
}: {
  spaceId: string;
  title?: ReactNode;
  showWhenUnavailable?: boolean;
  showDiscovered?: boolean;
}) {
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const query = queries.devices.managed.queryOptions();
  const add = useSave({
    save: (deviceId: string, rpc) => rpc.devices.addDiscovered({ deviceId }),
    stale: [query.queryKey],
    failed: t`Could not add computer`,
  });
  const { data, isError, isPending } = useQuery(query);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const filter = search.trim().toLocaleLowerCase();
  const matches =
    data?.devices.filter((entry) =>
      `${entry.name} ${entry.platform}`.toLocaleLowerCase().includes(filter),
    ) ?? [];
  const discovered = showDiscovered ? (data?.discovered ?? []) : [];
  const discoveredMatches = discovered.filter((entry) =>
    `${entry.name} ${entry.platform}`.toLocaleLowerCase().includes(filter),
  );
  const total = (data?.devices.length ?? 0) + discovered.length;
  const device = data?.devices.find(({ id }) => id === selectedId);
  if (!showWhenUnavailable && (!data || (!data.providerConfigured && !data.devices.length)))
    return null;

  return (
    <SettingsGroup title={title}>
      {total > 1 ? (
        <SettingsRow
          label={
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={t`Search computers`}
              aria-label={t`Search computers`}
            />
          }
        />
      ) : null}
      {matches.length || discoveredMatches.length ? (
        <>
          {matches.map((entry) => (
            <SettingsListRow
              key={entry.id}
              label={entry.name}
              onClick={() => setSelectedId(entry.id)}
            >
              <span className="text-body-sm text-muted-foreground">
                <NetworkStatus network={entry.network} />
              </span>
            </SettingsListRow>
          ))}
          {discoveredMatches.map((entry) => (
            <SettingsRow
              key={entry.id}
              label={entry.name}
              description={
                <>
                  <span className="me-3">{entry.platform}</span>
                  <NetworkStatus network={entry.network} />
                </>
              }
              control={
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={add.pending}
                  onClick={() => add.run(entry.id)}
                >
                  <Trans>Add computer</Trans>
                </Button>
              }
            />
          ))}
        </>
      ) : (
        <SettingsRow
          label={
            isPending ? (
              <Trans>Loading computers</Trans>
            ) : isError ? (
              <Trans>Could not load managed computers</Trans>
            ) : total ? (
              <Trans>No matching computers</Trans>
            ) : !data?.providerConfigured ? (
              <Trans>Tailscale VNC is unavailable on this server</Trans>
            ) : (
              <Trans>No managed computers</Trans>
            )
          }
        />
      )}
      {device ? (
        <ManagedComputerDetails
          key={device.id}
          device={device}
          spaceId={spaceId}
          onClose={() => setSelectedId(null)}
        />
      ) : null}
    </SettingsGroup>
  );
}

function ManagedComputerDetails({
  device,
  spaceId,
  onClose,
}: {
  device: Device;
  spaceId: string;
  onClose: () => void;
}) {
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const [rdp, setRdp] = useState<{ ready: boolean | null }>();
  const [network, setNetwork] = useState<Device["network"]>();
  const checkNetwork = useSave({
    save: (_, rpc) => rpc.devices.managed(),
    onSaved: (result) =>
      setNetwork(result.devices.find((entry) => entry.id === device.id)?.network ?? "unknown"),
    failed: t`Could not check Tailscale`,
  });
  const checkRdp = useSave({
    save: (_, rpc) => rpc.devices.checkManagedRdp({ deviceId: device.id }),
    onSaved: setRdp,
    failed: t`Could not check RDP`,
  });
  const address = device.address?.includes(":") ? `[${device.address}]` : device.address;
  const rdpFile = address
    ? `data:application/x-rdp;charset=utf-8,${encodeURIComponent(
        `full address:s:${address}:3389
prompt for credentials:i:1
redirectclipboard:i:0
redirectdrives:i:0
`,
      )}`
    : undefined;
  const [storage, setStorage] = useState<RpcOutput<"devices/managedHostStorage">>();
  const [confirmStorage, setConfirmStorage] = useState(false);
  const inspectStorage = useSave({
    save: (_, rpc) => rpc.devices.managedHostStorage({ deviceId: device.id }),
    onSaved: (result) => {
      setStorage(result);
      setConfirmStorage(false);
    },
    failed: t`Could not read host storage`,
  });
  const [readiness, setReadiness] = useState<DesktopState | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [confirmDesktop, setConfirmDesktop] = useState(false);
  const [showDesktop, setShowDesktop] = useState(false);
  const access = useSave({
    save: (enabled: boolean, rpc) =>
      rpc.devices.setManagedDesktop({ deviceId: device.id, enabled }),
    stale: [queries.devices.managed.queryKey()],
    onSaved: () => setConfirmDesktop(false),
    failed: t`Could not update desktop access`,
  });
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

  if (showDesktop && device.desktopEnabled) {
    return (
      <ManagedDesktopViewer
        spaceId={spaceId}
        deviceId={device.id}
        name={device.name}
        onClose={() => setShowDesktop(false)}
      />
    );
  }
  if (confirmDesktop) {
    return (
      <ConfirmDialog
        title={<Trans>Allow desktop access?</Trans>}
        description={
          <Trans>This lets you view and control {device.name} with your Rakazo account.</Trans>
        }
        confirmLabel={<Trans>Allow access</Trans>}
        variant="default"
        onCancel={() => setConfirmDesktop(false)}
        busy={access.pending}
        onConfirm={() => access.run(true)}
      />
    );
  }
  if (confirmStorage) {
    return (
      <ConfirmDialog
        title={<Trans>Read storage on {device.name}?</Trans>}
        description={
          <Trans>Read capacity and free space on this computer’s root filesystem.</Trans>
        }
        confirmLabel={<Trans>Read storage</Trans>}
        variant="default"
        busy={inspectStorage.pending}
        onCancel={() => setConfirmStorage(false)}
        onConfirm={() => inspectStorage.run()}
      />
    );
  }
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
        <SettingsGroup title={<Trans>Connections</Trans>}>
          <SettingsRow
            label={<Trans>Tailscale</Trans>}
            description={
              <>
                <NetworkStatus network={network ?? device.network} />
                {device.dnsName ? <div className="break-all">{device.dnsName}</div> : null}
                {device.address ? <div>{device.address}</div> : null}
              </>
            }
            control={
              <Button
                variant="secondary"
                disabled={checkNetwork.pending}
                onClick={() => checkNetwork.run()}
              >
                <Trans>Check Tailscale</Trans>
              </Button>
            }
          />
          {device.address && device.canCheckDesktop ? (
            <SettingsRow
              label={<Trans>Remote Desktop (RDP)</Trans>}
              description={
                rdp ? (
                  rdp.ready ? (
                    <Trans>RDP responded on port 3389.</Trans>
                  ) : rdp.ready === false ? (
                    <Trans>No RDP response on port 3389.</Trans>
                  ) : (
                    <Trans>RDP check unavailable.</Trans>
                  )
                ) : undefined
              }
              control={
                <Button
                  variant="secondary"
                  disabled={checkRdp.pending}
                  onClick={() => checkRdp.run()}
                >
                  <Trans>Check RDP</Trans>
                </Button>
              }
            >
              {rdp?.ready && rdpFile ? (
                <Button
                  variant="secondary"
                  render={<a download="remote-desktop.rdp" href={rdpFile} />}
                  nativeButton={false}
                >
                  <Trans>Download RDP connection</Trans>
                </Button>
              ) : null}
            </SettingsRow>
          ) : null}
        </SettingsGroup>
        {device.desktopSupported || device.desktopEnabled ? (
          <SettingsGroup>
            <SettingsSwitchRow
              label={<Trans>Desktop access</Trans>}
              checked={device.desktopEnabled}
              disabled={access.pending}
              onCheckedChange={(enabled) => {
                if (enabled) setConfirmDesktop(true);
                else access.run(false);
              }}
            />
          </SettingsGroup>
        ) : null}
        {device.address ? (
          <SettingsGroup title={<Trans>Host storage</Trans>}>
            <SettingsRow
              label={<Trans>Root filesystem</Trans>}
              description={
                storage ? (
                  t`${new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }).format(storage.available / 1e9)} GB available`
                ) : storage === null ? (
                  <Trans>Storage reporting is unavailable for this computer.</Trans>
                ) : undefined
              }
              control={
                <Button variant="secondary" onClick={() => setConfirmStorage(true)}>
                  <Trans>Inspect storage</Trans>
                </Button>
              }
            />
          </SettingsGroup>
        ) : null}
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
            {check.pending ? <Trans>Checking desktop</Trans> : <Trans>Check VNC</Trans>}
          </Button>
          {device.desktopEnabled && device.desktopSupported ? (
            <Button onClick={() => setShowDesktop(true)}>
              <Trans>Open desktop</Trans>
            </Button>
          ) : null}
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
