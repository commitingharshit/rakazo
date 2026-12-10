import { Trans, useLingui } from "@lingui/react/macro";
import { Button, Input, SectionHeading, Spinner } from "@rakazo/ui-web";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router-dom";
import { SettingsGroup, SettingsListRow } from "../../components/settings/SettingsRows";
import { useSpaceQueries } from "../../lib/query/query";
import { InstructionSettings } from "../shell/bots/instruction-settings";
import { DirectoryPage } from "./DirectoryPage";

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
  const selected = bots.data?.find((bot) => bot.id === selectedId);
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
                  className={selectedId === bot.id ? "bg-accent" : undefined}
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
            <InstructionSettings key={selected.id} bot={selected} />
          </section>
        ) : (
          <p className="text-body-sm text-muted-foreground">
            <Trans>Select an agent to open its SOUL.md.</Trans>
          </p>
        )}
      </div>
    </DirectoryPage>
  );
}
