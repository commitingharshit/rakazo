import { Trans, useLingui } from "@lingui/react/macro";
import type { ListedBot } from "@rakazo/contracts";
import { Button, Input, SectionHeading, Spinner } from "@rakazo/ui-web";
import { useQuery } from "@tanstack/react-query";
import { useId, useState } from "react";
import { Link } from "react-router-dom";
import {
  SettingsGroup,
  SettingsListRow,
  SettingsRow,
} from "../../components/settings/SettingsRows";
import { useSave, useSpaceQueries } from "../../lib/query/query";
import { ToolsGroup } from "../shell/bots/bot-settings-sections";
import { HermesProfileSettings } from "../shell/bots/hermes-profile-settings";
import { InstructionSettings } from "../shell/bots/instruction-settings";
import { AgentMcpTools } from "./agent-mcp-tools";
import { DirectoryPage } from "./DirectoryPage";
import { McpImportPreview } from "./mcp-import-preview";

export function AgentDirectoryPage() {
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const bots = useQuery(queries.bots.list.queryOptions());
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string>();
  const filter = search.trim().toLocaleLowerCase();
  const matches =
    bots.data?.filter((bot) =>
      `${bot.name}\n${bot.instructions}`.toLocaleLowerCase().includes(filter),
    ) ?? [];
  const selected = matches.find((bot) => bot.id === selectedId) ?? matches[0];
  return (
    <DirectoryPage title={<Trans>Agents</Trans>}>
      <div className="grid items-start gap-6 md:grid-cols-[minmax(0,16rem)_minmax(0,1fr)]">
        <div className="space-y-3">
          <Input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            aria-label={t`Search agents and souls`}
            placeholder={t`Search agents and souls`}
          />
          {matches.length ? (
            <SettingsGroup>
              {matches.map((bot) => (
                <SettingsListRow
                  key={bot.id}
                  label={bot.name}
                  onClick={() => setSelectedId(bot.id)}
                  className={selected?.id === bot.id ? "bg-accent" : undefined}
                />
              ))}
            </SettingsGroup>
          ) : bots.isPending ? (
            <Spinner aria-label={t`Loading agents`} />
          ) : bots.isError ? (
            <Button variant="secondary" onClick={() => void bots.refetch()}>
              <Trans>Retry loading agents</Trans>
            </Button>
          ) : (
            <p className="text-body-sm text-muted-foreground">
              {filter ? (
                <Trans>No matching agents or souls</Trans>
              ) : (
                <Trans>No agents in this space</Trans>
              )}
            </p>
          )}
        </div>
        {selected ? (
          <section
            key={selected.id}
            className="min-w-0 space-y-4 rounded-xl border border-border p-4"
          >
            <div className="flex items-center justify-between gap-3">
              <SectionHeading as="h2" className="min-w-0 truncate">
                {selected.name}
              </SectionHeading>
              <Button variant="secondary" size="sm" render={<Link to={`/app/${selected.id}`} />}>
                <Trans>Open chat</Trans>
              </Button>
            </div>
            <AgentProfile bot={selected} />
          </section>
        ) : (
          <p className="text-body-sm text-muted-foreground">
            <Trans>No agent selected.</Trans>
          </p>
        )}
      </div>
    </DirectoryPage>
  );
}

function AgentProfile({ bot }: { bot: ListedBot }) {
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const profile = useQuery(queries.bots.hermesProfile.queryOptions({ input: { botId: bot.id } }));
  if (profile.isPending) return <Spinner aria-label={t`Loading agent settings`} />;
  if (profile.isError)
    return (
      <Button variant="secondary" onClick={() => void profile.refetch()}>
        <Trans>Retry loading agent settings</Trans>
      </Button>
    );
  if (profile.data) return <HermesProfileSettings botId={bot.id} profile={profile.data} />;
  return (
    <>
      <InstructionSettings bot={bot} />
      <AgentActions bot={bot} />
    </>
  );
}

function AgentActions({ bot }: { bot: ListedBot }) {
  const id = useId();
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const input = { botId: bot.id };
  const skills = useQuery(queries.skills.list.queryOptions({ input }));
  const servers = useQuery(queries.mcp.servers.list.queryOptions());
  const assignments = useQuery(queries.mcp.assignments.list.queryOptions({ input }));
  const update = useSave({
    save: (disabledBuiltinTools: string[], rpc) =>
      rpc.bots.update({
        ...input,
        disabledBuiltinTools,
        expectedDisabledBuiltinTools: bot.disabledBuiltinTools,
      }),
    stale: [queries.bots.list.queryKey()],
    failed: t`Could not save agent tools`,
  });
  const chat = `/app/${bot.id}`;
  return (
    <div className="space-y-4">
      <SettingsGroup
        title={<Trans>App permissions</Trans>}
        action={
          <Button variant="secondary" size="sm" render={<Link to={`${chat}?mcp`} />}>
            <Trans>Manage connections</Trans>
          </Button>
        }
      >
        <McpImportPreview />
        {servers.data?.length && assignments.data ? (
          servers.data.map((server) => {
            const assignment = assignments.data.find((entry) => entry.serverId === server.id);
            return (
              <SettingsRow
                key={server.id}
                label={server.name}
                description={
                  assignment && !assignment.allowAllTools ? (
                    <Trans>Selected tools only</Trans>
                  ) : server.allBots || assignment ? (
                    <Trans>Allowed</Trans>
                  ) : (
                    <Trans>No access</Trans>
                  )
                }
                control={
                  <>
                    {assignment ? (
                      <AgentMcpTools
                        assignment={assignment}
                        botName={bot.name}
                        serverName={server.name}
                      />
                    ) : null}
                    <Button
                      variant="secondary"
                      size="sm"
                      render={<Link to={`${chat}?mcp=${encodeURIComponent(server.id)}`} />}
                    >
                      <Trans>Manage</Trans>
                    </Button>
                  </>
                }
              />
            );
          })
        ) : (
          <SettingsRow
            label={
              servers.isPending || assignments.isPending ? (
                <Trans>Loading connections</Trans>
              ) : servers.isError || assignments.isError ? (
                <Trans>Could not load app permissions</Trans>
              ) : (
                <Trans>No MCP connections in this space</Trans>
              )
            }
          />
        )}
      </SettingsGroup>
      <SettingsGroup
        title={<Trans>Skills</Trans>}
        action={
          <Button variant="secondary" size="sm" render={<Link to={`${chat}?skills`} />}>
            <Trans>Open skills</Trans>
          </Button>
        }
      >
        {skills.data?.length ? (
          skills.data.map((skill) => <SettingsRow key={skill.id} label={skill.name} />)
        ) : (
          <SettingsRow
            label={
              skills.isPending ? (
                <Trans>Loading skills</Trans>
              ) : skills.isError ? (
                <Trans>Could not load skills</Trans>
              ) : (
                <Trans>No recorded skills</Trans>
              )
            }
          />
        )}
      </SettingsGroup>
      <fieldset disabled={update.pending}>
        <ToolsGroup
          ids={id}
          disabledBuiltinTools={bot.disabledBuiltinTools}
          onDisable={(name) => update.run([...bot.disabledBuiltinTools, name])}
          onEnable={(name) => update.run(bot.disabledBuiltinTools.filter((tool) => tool !== name))}
        />
      </fieldset>
    </div>
  );
}
