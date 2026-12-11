import { Trans, useLingui } from "@lingui/react/macro";
import { McpServerConfigInput } from "@rakazo/contracts";
import { Disclosure, Textarea } from "@rakazo/ui-web";
import { useState } from "react";
import { SettingsListRow, SettingsRow } from "../../components/settings/SettingsRows";
import { useSave, useSpaceQueries } from "../../lib/query/query";

function rows(source: string) {
  try {
    const document = JSON.parse(source);
    const servers = document?.mcpServers ?? document?.mcp_servers ?? document?.mcp?.servers;
    if (!servers || typeof servers !== "object" || Array.isArray(servers)) return null;
    return Object.entries(servers)
      .slice(0, 50)
      .map(([name, raw]) => {
        const server = typeof raw === "object" && raw ? raw : {};
        const endpoint =
          "url" in server && typeof server.url === "string" ? URL.parse(server.url) : null;
        const config =
          endpoint && !endpoint.search && !endpoint.username && !endpoint.password
            ? McpServerConfigInput.safeParse({
                slug: name
                  .toLowerCase()
                  .replace(/[^a-z0-9_-]+/g, "-")
                  .replace(/^[^a-z0-9]+/, "")
                  .slice(0, 64),
                name,
                transport: "type" in server && server.type === "sse" ? "sse" : "streamable_http",
                endpoint: endpoint.href,
                enabled: false,
              })
            : undefined;
        return { name, config: config?.success ? config.data : null };
      });
  } catch {
    return null;
  }
}

export function McpImportPreview() {
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const [source, setSource] = useState("");
  const [imported, setImported] = useState<string[]>([]);
  const choices = source.trim() ? rows(source) : null;
  const save = useSave({
    save: (config: McpServerConfigInput, rpc) =>
      rpc.mcp.servers.createForBots({ config, botIds: [] }),
    stale: [queries.mcp.servers.list.queryKey()],
    onSaved: (server) => setImported((previous) => [...previous, server.name]),
    failed: t`Could not import the connection`,
  });

  return (
    <SettingsRow
      label={
        <Disclosure summary={<Trans>Import MCP connections</Trans>}>
          <div className="space-y-3">
            <Textarea
              aria-label={t`MCP JSON configuration`}
              placeholder={t`Paste MCP JSON configuration`}
              value={source}
              maxLength={100000}
              autoComplete="off"
              spellCheck={false}
              onChange={(event) => setSource(event.target.value)}
            />
            <p className="text-body-sm text-muted-foreground">
              <Trans>
                Remote connection definitions are saved disabled. Review credentials and tool
                permissions before enabling them.
              </Trans>
            </p>
            {source && !choices ? (
              <p role="status">
                <Trans>Enter JSON containing an MCP server list.</Trans>
              </p>
            ) : null}
            {choices?.map(({ name, config }) => (
              <SettingsListRow
                key={name}
                label={name}
                disabled={save.pending || !config || imported.includes(name)}
                onClick={() => config && save.run(config)}
              >
                <span className="text-body-sm text-muted-foreground">
                  {imported.includes(name) ? (
                    <Trans>Imported</Trans>
                  ) : config ? (
                    <Trans>Import disabled</Trans>
                  ) : (
                    <Trans>Requires manual setup</Trans>
                  )}
                </span>
              </SettingsListRow>
            ))}
          </div>
        </Disclosure>
      }
    />
  );
}
