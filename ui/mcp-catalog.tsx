import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Dialog, useT, ErrorBox } from "./common";
import type { Obj } from "./store";
interface Recipe {
  name: string;
  config: Obj;
  note?: string;
  listing?: string;
}
const starter: Recipe[] = [
  {
    name: "context7",
    config: { type: "remote", url: "https://mcp.context7.com/mcp" },
  },
  {
    name: "sentry",
    config: { type: "remote", url: "https://mcp.sentry.dev/mcp", oauth: {} },
  },
  { name: "gh-grep", config: { type: "remote", url: "https://mcp.grep.app" } },
  {
    name: "playwright",
    config: { type: "local", command: ["npx", "-y", "@playwright/mcp@latest"] },
  },
  {
    name: "github",
    config: {
      type: "remote",
      url: "https://api.githubcopilot.com/mcp/",
      oauth: false,
      headers: { Authorization: "Bearer {env:GITHUB_TOKEN}" },
    },
  },
];
function mapping(items: Obj[] = []): Obj {
  return Object.fromEntries(
    items
      .filter((i) => i.name && (i.value || i.default || i.isRequired !== false))
      .map((i) => [
        i.name,
        String(
          i.value ||
            i.default ||
            "{env:" + i.name.replace(/\W+/g, "_").toUpperCase() + "}",
        ),
      ]),
  );
}
function args(items: Obj[] = []): string[] | null {
  const result: string[] = [];
  for (const i of items) {
    if (i.isRepeated || i.variables) return null;
    const v = i.value ?? i.default;
    if (v == null) {
      if (i.isRequired) return null;
      continue;
    }
    if (i.type === "named") {
      if (!i.name) return null;
      result.push(i.name);
    }
    if (String(v)) result.push(String(v));
  }
  return result;
}
function recipe(p: Obj): Obj | null {
  const name = p.identifier,
    kind = p.registryType,
    version = p.version && p.version !== "latest" ? p.version : "";
  if (
    typeof name !== "string" ||
    !name ||
    name.startsWith("-") ||
    (p.transport?.type ?? "stdio") !== "stdio"
  )
    return null;
  const registries: Obj = {
    npm: "https://registry.npmjs.org",
    pypi: "https://pypi.org",
  };
  if (
    p.registryBaseUrl &&
    registries[kind] &&
    p.registryBaseUrl.replace(/\/$/, "") !== registries[kind]
  )
    return null;
  const before = args(p.runtimeArguments),
    after = args(p.packageArguments);
  if (!before || !after) return null;
  const environment = mapping(p.environmentVariables);
  let command: string[];
  if (kind === "npm")
    command = [
      "npx",
      "-y",
      ...before,
      name + (version ? "@" + version : ""),
      ...after,
    ];
  else if (kind === "pypi")
    command = [
      "uvx",
      ...before,
      name + (version ? "==" + version : ""),
      ...after,
    ];
  else if (kind === "oci")
    command = [
      "docker",
      "run",
      "--rm",
      "-i",
      ...before,
      ...Object.keys(environment).flatMap((k) => ["-e", k]),
      name,
      ...after,
    ];
  else return null;
  return {
    type: "local",
    command,
    ...(Object.keys(environment).length ? { environment } : {}),
  };
}
function webUrl(input: unknown) {
  try {
    const u = new URL(String(input));
    return ["http:", "https:"].includes(u.protocol) &&
      !u.username &&
      !u.password
      ? u
      : null;
  } catch {
    return null;
  }
}
function catalogRows(data: Obj, source: string): Recipe[] {
  const result: Recipe[] = [];
  if (source === "registry") {
    const seen = new Set<string>();
    for (const item of data.servers ?? []) {
      const s = item.server ?? item;
      const meta =
        item._meta?.["io.modelcontextprotocol.registry/official"] ?? {};
      if (
        !s.name ||
        seen.has(s.name) ||
        meta.isLatest === false ||
        (meta.status ?? "active") !== "active"
      )
        continue;
      seen.add(s.name);
      for (const r of s.remotes ?? []) {
        if (!["streamable-http", "sse"].includes(r.type) || !webUrl(r.url))
          continue;
        const headers = mapping(r.headers);
        result.push({
          name: s.name,
          note: s.description,
          config: {
            type: "remote",
            url: r.url,
            ...(Object.keys(headers).length ? { headers, oauth: false } : {}),
          },
        });
      }

      for (const p of s.packages ?? []) {
        const config = recipe(p);
        if (config) result.push({ name: s.name, note: s.description, config });
      }
      if (!result.some((r) => r.name === s.name))
        result.push({
          name: s.name,
          note: s.description,
          config: { type: "remote", url: "" },
        });
    }
  } else
    for (const s of data[source === "glama" ? "servers" : "connectors"] ?? []) {
      const listing = webUrl(s.url);
      if (s.deprecatedAt || listing?.hostname !== "glama.ai") continue;
      const c = s.connection;
      result.push({
        name: s.name ?? s.slug,
        listing: listing.href,
        note: (s.isBoosted ? "Sponsored · " : "") + (s.description ?? ""),
        config:
          c?.transport === "streamable_http" &&
          webUrl(c.url) &&
          ["none", "oauth2"].includes(c.authType ?? "none")
            ? {
                type: "remote",
                url: c.url,
                oauth: c.authType === "oauth2" ? {} : false,
              }
            : { type: "remote", url: "" },
      });
    }
  return result;
}
export function Catalog({
  close,
  choose,
}: {
  close: () => void;
  choose: (name: string, config: Obj) => void;
}) {
  const t = useT(),
    [source, setSource] = useState("starter"),
    [q, query] = useState(""),
    [token, key] = useState(""),
    [rows, list] = useState<Recipe[]>([]),
    [cursor, next] = useState(""),
    [busy, wait] = useState(false),
    [error, fail] = useState("");
  async function search(more = false) {
    wait(true);
    try {
      const result = await invoke<Obj>("catalog", {
        source,
        query: q,
        token,
        cursor: more ? cursor : "",
      });
      const fresh = catalogRows(result, source);
      list(more ? [...rows, ...fresh] : fresh);
      next(
        result.metadata?.nextCursor ??
          (result.pageInfo?.hasNextPage ? result.pageInfo.endCursor : ""),
      );
      fail("");
    } catch (e) {
      fail(String(e));
    } finally {
      wait(false);
    }
  }
  const shown =
    source === "starter"
      ? starter.filter((s) => s.name.includes(q.toLowerCase()))
      : rows;
  return (
    <Dialog title={t("MCP catalog", "Каталог MCP")} close={close}>
      <select
        disabled={busy}
        value={source}
        onChange={(e) => {
          setSource(e.target.value);
          list([]);
          next("");
          fail("");
        }}
      >
        <option value="starter">
          {t("Starter collection", "Стартовая коллекция")}
        </option>
        <option value="registry">Official MCP Registry</option>
        <option value="glama">Glama · servers</option>
        <option value="connectors">Glama · connectors</option>
      </select>
      <input
        type="search"
        placeholder={t("Search catalog", "Поиск по каталогу")}
        value={q}
        onChange={(e) => query(e.target.value)}
      />
      {["glama", "connectors"].includes(source) && (
        <input
          type="password"
          placeholder="GLAMA_API_KEY"
          value={token}
          onChange={(e) => key(e.target.value)}
        />
      )}
      <ErrorBox error={error} />
      {source !== "starter" && (
        <button disabled={busy} onClick={() => search()}>
          {t("Search", "Найти")}
        </button>
      )}
      {shown.map((r, i) => (
        <div className="row" key={i}>
          <div className="grow">
            <b>{r.name}</b>
            {r.listing && (
              <a href={r.listing} target="_blank" rel="noreferrer">
                Glama ↗
              </a>
            )}
            <small>
              {r.note ?? r.config.url ?? r.config.command?.join(" ")}
            </small>
          </div>
          <button
            onClick={() => choose(r.name.replace(/[^\w.-]/g, "-"), r.config)}
          >
            {t("Configure…", "Настроить…")}
          </button>
        </div>
      ))}
      {cursor && (
        <button disabled={busy} onClick={() => search(true)}>
          {t("More", "Ещё")}
        </button>
      )}
    </Dialog>
  );
}
