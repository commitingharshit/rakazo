import { Trans, useLingui } from "@lingui/react/macro";
import { Button, toast } from "@rakazo/ui-web";
import { SettingsGroup, SettingsRow } from "../../components/settings/SettingsRows";
import { desktopBridge } from "../../lib/platform/desktop";
import { SpaceRpcProvider } from "../../lib/query/space-rpc";
import { ManagedComputersSettings } from "./ManagedComputersSettings";

export function ComputerConnectionsSettings({
  spaceId,
  sandboxProvider,
}: {
  spaceId: string | null;
  sandboxProvider?: string | null;
}) {
  const { t } = useLingui();
  const desktop = desktopBridge();
  const server = window.location.host;
  return (
    <>
      <SettingsGroup title={<Trans>Server and client</Trans>}>
        <SettingsRow
          label={<Trans>Rakazo server</Trans>}
          description={server}
          control={
            desktop?.server ? (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  void desktop.server
                    ?.change()
                    .catch(() => toast.error(t`Could not open server setup`));
                }}
              >
                <Trans>Change server</Trans>
              </Button>
            ) : null
          }
        />
        <SettingsRow
          label={<Trans>This client</Trans>}
          description={desktop ? t`Rakazo Desktop` : t`Web browser`}
        />
        {sandboxProvider === "docker" ? (
          <SettingsRow
            label={<Trans>Default agent desktop</Trans>}
            description={<Trans>Isolated desktop on the Rakazo server</Trans>}
          />
        ) : null}
      </SettingsGroup>
      {spaceId ? (
        <SpaceRpcProvider spaceId={spaceId}>
          <ManagedComputersSettings
            spaceId={spaceId}
            title={<Trans>Tailscale VNC manual access</Trans>}
            showWhenUnavailable
          />
        </SpaceRpcProvider>
      ) : null}
    </>
  );
}
