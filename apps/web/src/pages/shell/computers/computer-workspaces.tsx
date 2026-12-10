import { Trans } from "@lingui/react/macro";
import { Button } from "@rakazo/ui-web";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { SettingsGroup, SettingsRow } from "../../../components/settings/SettingsRows";
import { ManagedComputersSettings } from "../../settings/ManagedComputersSettings";

export function ComputerWorkspaces({
  spaceId,
  sandboxProvider,
  desktop,
  onComputerSettings,
}: {
  spaceId: string;
  sandboxProvider?: string | null;
  desktop: ReactNode;
  onComputerSettings: () => void;
}) {
  return (
    <div className="space-y-5">
      {desktop ? (
        <SettingsGroup title={<Trans>Agent desktop</Trans>}>
          <SettingsRow
            label={
              sandboxProvider === "docker" ? (
                <Trans>Isolated desktop on the Rakazo server</Trans>
              ) : (
                <Trans>Desktop used by this agent</Trans>
              )
            }
          >
            {desktop}
          </SettingsRow>
        </SettingsGroup>
      ) : null}
      <Button variant="secondary" render={<Link to="/app/computers" />}>
        <Trans>See all computers</Trans>
      </Button>
      <ManagedComputersSettings
        spaceId={spaceId}
        title={<Trans>Tailscale VNC computers</Trans>}
        showWhenUnavailable
      />
      <SettingsGroup title={<Trans>Agent access</Trans>}>
        <SettingsRow
          label={<Trans>Paired clients</Trans>}
          control={
            <Button variant="secondary" size="sm" onClick={onComputerSettings}>
              <Trans>Manage</Trans>
            </Button>
          }
        />
      </SettingsGroup>
    </div>
  );
}
