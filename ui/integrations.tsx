import teamCopy from "./team-text.json";
import { ModelPicker } from "./model-picker";
import { confirmAction } from "./question";
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Users, Blocks, Trash2, Pencil, Library, Network } from "lucide-react";
import {
  useT,
  Add,
  Empty,
  Dialog,
  EntryEditor,
  Field,
  ErrorBox,
} from "./common";
import { cloneEdit, defs, teamMember, type Obj } from "./store";
import type { PageProps } from "./app";
import { Catalog } from "./mcp-catalog";
const rule = (action: string, effect: string, resource = "*") => ({
  action,
  resource,
  effect,
});
function Permissions({
  rules,
  set,
}: {
  rules: Obj[];
  set: (rules: Obj[]) => void;
}) {
  const t = useT();
  return (
    <details>
      <summary>
        {t("Permissions", "Права доступа")} ({rules.length})
      </summary>
      <p className="muted">
        {t(
          "Last matching rule wins. Use * for all resources.",
          "Действует последнее подходящее правило. * означает все ресурсы.",
        )}
      </p>
      <datalist id="actions">
        {[
          "edit",
          "shell",
          "subagent",
          "read",
          "webfetch",
          "websearch",
          "skill",
          "*",
        ].map((a) => (
          <option key={a} value={a} />
        ))}
      </datalist>
      {rules.map((r, i) => {
        const change = (k: string, v: string) =>
          set(rules.map((item, j) => (i === j ? { ...item, [k]: v } : item)));
        return (
          <div className="permission-row" key={i}>
            <input
              required
              list="actions"
              aria-label={t("Action", "Действие")}
              value={r.action}
              onChange={(e) => change("action", e.target.value)}
            />
            <input
              required
              aria-label={t("Resource", "Ресурс")}
              value={r.resource}
              onChange={(e) => change("resource", e.target.value)}
            />
            <select
              aria-label={t("Effect", "Решение")}
              value={r.effect}
              onChange={(e) => change("effect", e.target.value)}
            >
              <option value="ask">{t("Ask", "Спросить")}</option>
              <option value="allow">{t("Allow", "Разрешить")}</option>
              <option value="deny">{t("Deny", "Запретить")}</option>
            </select>
            <button
              type="button"
              title={t("Remove rule", "Удалить правило")}
              onClick={() => set(rules.filter((_, j) => i !== j))}
            >
              <Trash2 size={14} />
            </button>
          </div>
        );
      })}
      <button
        type="button"
        onClick={() => set([...rules, rule("edit", "ask")])}
      >
        {t("Add rule", "Добавить правило")}
      </button>
    </details>
  );
}
export function Agents({ data, update }: PageProps) {
  const t = useT(),
    agents: Record<string, Obj> = data.agents ?? {},
    [edit, setEdit] = useState<string | null>(null),
    [team, setTeam] = useState(false),
    [refs, setRefs] = useState<string[] | null>(null),
    [planner, lead] = useState("planner"),
    [delegate, only] = useState(true),
    [defaultAgent, makeDefault] = useState(false),
    [model, pick] = useState(""),
    [workers, setWorkers] = useState([
      { name: "coder", role: "coder", model: "" },
    ]),
    [error, fail] = useState("");
  useEffect(() => {
    invoke<string[]>("connected_models")
      .then(setRefs)
      .catch(() => {});
  }, []);
  const [catalog, setCatalog] = useState<Obj>({});
  useEffect(() => {
    invoke<Obj>("model_catalog")
      .then(setCatalog)
      .catch(() => {});
  }, []);
  const models = new Set(refs ?? []);
  for (const [id, p] of Object.entries(data.providers ?? {}) as [string, Obj][])
    for (const [k, m] of Object.entries(p.models ?? {}) as [string, Obj][]) {
      const ref = id + "/" + k;
      if (m.disabled) models.delete(ref);
      else if (refs === null) models.add(ref);
    }
  const teamText = (key: string) => {
    const [en, ru] = (teamCopy as Record<string, string[]>)[key] ?? [key, key];
    return t(en, ru);
  };
  async function build() {
    try {
      const names = [planner, ...workers.map((x) => x.name)];
      if (
        !workers.length ||
        names.some((n) => !/^([a-z0-9][a-z0-9._-]*)$/i.test(n)) ||
        new Set(names).size !== names.length
      )
        throw Error(t("Use unique agent IDs", "Укажите уникальные ID агентов"));
      const existing = names.filter((n) => Object.hasOwn(agents, n));
      if (
        existing.length &&
        !(await confirmAction(
          t(
            "Replace roles, instructions and team permissions for these agents? Blank models keep their previous values.",
            "Заменить роли, инструкции и права команды у этих агентов? Пустой выбор модели сохранит прежнее значение.",
          ) +
            "\n" +
            existing.join(", "),
        ))
      )
        return;
      let result = cloneEdit(
        data,
        ["agents", planner],
        teamMember(agents[planner], {
          mode: "primary",
          ...(model ? { model } : {}),
          description: teamText("team.plannerDescription"),
          system: teamText(
            delegate ? "team.plannerPrompt" : "team.plannerPromptHands",
          ).replace(
            "{workers}",
            workers
              .map(
                (w) =>
                  "- " +
                  w.name +
                  ": " +
                  teamText("role." + w.role + ".description"),
              )
              .join("\n"),
          ),
          permissions: [
            ...(delegate ? [rule("edit", "deny"), rule("shell", "deny")] : []),
            rule("subagent", "deny"),
            ...workers.map((w) => rule("subagent", "allow", w.name)),
          ],
        }),
      );
      for (const w of workers) {
        result = cloneEdit(
          result,
          ["agents", w.name],
          teamMember(agents[w.name], {
            mode: "subagent",
            description: teamText("role." + w.role + ".description"),
            system: teamText("role." + w.role + ".prompt"),
            ...(w.model ? { model: w.model } : {}),
            permissions: [
              ...(["tester", "reviewer", "researcher"].includes(w.role)
                ? [rule("edit", "deny")]
                : []),
              ...(["reviewer", "researcher"].includes(w.role)
                ? [rule("shell", "deny")]
                : []),
            ],
          }),
        );
      }
      if (defaultAgent) result.default_agent = planner;
      update(result);
      setTeam(false);
    } catch (e) {
      fail(String(e));
    }
  }
  async function remove(k: string) {
    if (
      !(await confirmAction(
        t("Remove agent", "Удалить агента") + " " + k + "?",
      ))
    )
      return;
    const next = cloneEdit(data, ["agents", k], undefined);
    if (next.default_agent === k) delete next.default_agent;
    for (const command of Object.values(next.commands ?? {}) as Obj[])
      if (command.agent === k) delete command.agent;
    for (const a of [next, ...Object.values(next.agents)] as Obj[]) {
      if (Array.isArray(a.permissions))
        a.permissions = a.permissions.filter(
          (r: Obj) =>
            !["task", "subagent"].includes(r.action) || r.resource !== k,
        );
    }
    update(next);
  }
  const picker = (v: string, set: (v: string) => void) => (
    <ModelPicker
      value={v}
      set={set}
      models={models}
      catalog={catalog}
      providers={data.providers ?? {}}
    />
  );
  return (
    <>
      <div className="subhead">
        <span>
          {Object.keys(agents).length} {t("configured", "в конфигурации")}
        </span>
        <div className="actions">
          <button
            onClick={() => {
              fail("");
              setTeam(true);
            }}
          >
            <Network size={15} />
            {t("Build team", "Собрать команду")}
          </button>
          <Add onClick={() => setEdit("")}>{t("Agent", "Агент")}</Add>
        </div>
      </div>
      {Object.entries(agents).map(([k, a]) => (
        <div className="row" key={k}>
          <Users size={17} />
          <div className="grow">
            <b>{k}</b>
            <code>
              {typeof a.model === "string"
                ? a.model
                : (a.model?.model ??
                  t("Inherited model", "Модель по умолчанию"))}{" "}
              · {a.mode ?? "all"}
            </code>
          </div>
          <button title={t("Edit", "Изменить")} onClick={() => setEdit(k)}>
            <Pencil size={14} />
          </button>
          <button title={t("Remove", "Удалить")} onClick={() => remove(k)}>
            <Trash2 size={14} />
          </button>
        </div>
      ))}
      {!Object.keys(agents).length && (
        <Empty icon={<Users size={30} />}>
          {t("No agents configured", "Агенты ещё не настроены")}
        </Empty>
      )}
      {edit !== null && (
        <EntryEditor
          title={t("Agent", "Агент")}
          name={edit}
          entry={agents[edit] ?? { mode: "all" }}
          close={() => setEdit(null)}
          submit={(k, v) => {
            if (edit !== k && Object.hasOwn(agents, k))
              throw Error("ID already exists");
            const next = cloneEdit(data, ["agents", k], v);
            if (edit && edit !== k) {
              delete next.agents[edit];
              if (next.default_agent === edit) next.default_agent = k;
              for (const command of Object.values(next.commands ?? {}) as Obj[])
                if (command.agent === edit) command.agent = k;
              for (const a of [next, ...Object.values(next.agents)] as Obj[])
                for (const r of a.permissions ?? [])
                  if (
                    ["task", "subagent"].includes(r.action) &&
                    r.resource === edit
                  )
                    r.resource = k;
            }
            update(next);
          }}
        >
          {(v, set) => (
            <>
              {typeof v.model !== "object" && (
                <label>
                  {t("Model", "Модель")}
                  {picker(v.model ?? "", (m) =>
                    set(cloneEdit(v, ["model"], m || undefined)),
                  )}
                </label>
              )}
              <Field
                name="mode"
                spec={defs["Config.AgentEncoded"].properties.mode}
                value={v.mode}
                set={(value) => set(cloneEdit(v, ["mode"], value))}
              />
              <Field
                name="description"
                spec={{ type: "string" }}
                value={v.description}
                set={(value) => set(cloneEdit(v, ["description"], value))}
              />
              <label>
                {t("Instructions", "Инструкции")}
                <textarea
                  value={v.system ?? ""}
                  onChange={(e) =>
                    set(cloneEdit(v, ["system"], e.target.value || undefined))
                  }
                />
              </label>
              <Permissions
                rules={v.permissions ?? []}
                set={(rules) =>
                  set(
                    cloneEdit(
                      v,
                      ["permissions"],
                      rules.length ? rules : undefined,
                    ),
                  )
                }
              />
              <details>
                <summary>{t("Advanced", "Дополнительно")}</summary>
                {Object.entries(defs["Config.AgentEncoded"].properties)
                  .filter(
                    ([k]) =>
                      ![
                        "system",
                        "description",
                        "mode",
                        "permissions",
                      ].includes(k) &&
                      (k !== "model" || typeof v.model === "object"),
                  )
                  .map(([k, s]) => (
                    <Field
                      key={k}
                      name={k}
                      spec={s as Obj}
                      value={v[k]}
                      set={(value) => set(cloneEdit(v, [k], value))}
                    />
                  ))}
              </details>
            </>
          )}
        </EntryEditor>
      )}
      {team && (
        <Dialog
          title={t("Build team", "Собрать команду")}
          close={() => setTeam(false)}
        >
          <label>
            {t("Planner", "Планировщик")}
            <input value={planner} onChange={(e) => lead(e.target.value)} />
          </label>
          {picker(model, pick)}
          <label className="check">
            <input
              type="checkbox"
              checked={delegate}
              onChange={(e) => only(e.target.checked)}
            />
            {t("Delegate only", "Только делегирование")}
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={defaultAgent}
              onChange={(e) => makeDefault(e.target.checked)}
            />
            {t("Default agent", "Основной агент")}
          </label>
          {workers.map((w, i) => {
            const change = (key: string, v: string) =>
              setWorkers(
                workers.map((x, j) => (j === i ? { ...x, [key]: v } : x)),
              );
            return (
              <div className="team-worker" key={i}>
                <input
                  aria-label="ID"
                  value={w.name}
                  onChange={(e) => change("name", e.target.value)}
                />
                <select
                  aria-label={t("Role", "Роль")}
                  value={w.role}
                  onChange={(e) => change("role", e.target.value)}
                >
                  {["coder", "tester", "reviewer", "researcher", "custom"].map(
                    (r) => (
                      <option key={r} value={r}>
                        {teamText("role." + r)}
                      </option>
                    ),
                  )}
                </select>
                {picker(w.model, (v) => change("model", v))}
                <button
                  aria-label={t("Remove worker", "Удалить участника")}
                  onClick={() => setWorkers(workers.filter((_, j) => j !== i))}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            );
          })}
          <ErrorBox error={error} />
          <footer>
            <button
              onClick={() =>
                setWorkers([...workers, { name: "", model: "", role: "coder" }])
              }
            >
              {t("Add worker", "Добавить участника")}
            </button>
            <button className="primary" onClick={build}>
              {t("Apply", "Применить")}
            </button>
          </footer>
        </Dialog>
      )}
    </>
  );
}
export function Mcp({ data, update }: PageProps) {
  const t = useT(),
    servers: Record<string, Obj> = data.mcp?.servers ?? {},
    [edit, setEdit] = useState<{
      name: string;
      config: Obj;
      existing?: boolean;
    } | null>(null),
    [catalog, openCatalog] = useState(false);
  const write = (k: string, v: any) =>
    update(cloneEdit(data, ["mcp", "servers", k], v));
  return (
    <>
      <div className="subhead">
        <span>
          {t("Servers", "Серверы")} · {Object.keys(servers).length}
        </span>
        <div className="actions">
          <button onClick={() => openCatalog(true)}>
            <Library size={15} />
            {t("Catalog", "Каталог")}
          </button>
          <Add
            onClick={() =>
              setEdit({ name: "", config: { type: "remote", url: "" } })
            }
          >
            {t("Server", "Сервер")}
          </Add>
        </div>
      </div>
      {Object.entries(servers).map(([k, v]) => (
        <div key={k} className="row">
          <Blocks size={17} />
          <div className="grow">
            <b>{k}</b>
            <code>{v.url ?? v.command?.join(" ")}</code>
          </div>
          <button
            aria-pressed={!v.disabled}
            onClick={() =>
              write(
                k,
                cloneEdit(v, ["disabled"], v.disabled ? undefined : true),
              )
            }
          >
            {v.disabled ? t("Disabled", "Выключен") : t("Enabled", "Включён")}
          </button>
          <button
            title={t("Edit", "Изменить")}
            onClick={() => setEdit({ name: k, config: v, existing: true })}
          >
            <Pencil size={14} />
          </button>
          <button
            title={t("Remove", "Удалить")}
            onClick={async () => {
              if (
                await confirmAction(
                  t("Remove server", "Удалить сервер") + " " + k + "?",
                )
              )
                write(k, undefined);
            }}
          >
            <Trash2 size={14} />
          </button>
        </div>
      ))}
      {!Object.keys(servers).length && (
        <Empty icon={<Blocks size={30} />}>
          {t("No MCP servers configured", "Серверы MCP ещё не настроены")}
        </Empty>
      )}
      {catalog && (
        <Catalog
          close={() => openCatalog(false)}
          choose={(name, config) => {
            openCatalog(false);
            setEdit({ name, config });
          }}
        />
      )}
      {edit && (
        <EntryEditor
          existing={edit.existing}
          title={t("MCP server", "Сервер MCP")}
          name={edit.name}
          entry={edit.config}
          close={() => setEdit(null)}
          submit={(k, v) => {
            if (!edit.existing && Object.hasOwn(servers, k))
              throw Error("ID already exists");
            write(k, v);
          }}
        >
          {(v, set) => (
            <>
              <label>
                {t("Connection", "Подключение")}
                <select
                  value={v.type}
                  onChange={(e) =>
                    set(
                      e.target.value === "local"
                        ? { type: "local", command: [] }
                        : { type: "remote", url: "" },
                    )
                  }
                >
                  <option>local</option>
                  <option>remote</option>
                </select>
              </label>
              {["connection", "advanced"].map((group) => {
                const fields = Object.entries(
                  defs[
                    v.type === "local"
                      ? "Mcp.LocalConfigEncoded"
                      : "Mcp.RemoteConfigEncoded"
                  ].properties,
                )
                  .filter(
                    ([k]) =>
                      k !== "type" &&
                      [
                        "command",
                        "url",
                        "disabled",
                        "environment",
                        "headers",
                        "oauth",
                      ].includes(k) ===
                        (group === "connection"),
                  )
                  .map(([k, s]) => (
                    <Field
                      key={k}
                      name={k}
                      spec={s as Obj}
                      value={v[k]}
                      set={(value) => set(cloneEdit(v, [k], value))}
                    />
                  ));
                return group === "connection" ? (
                  <div key={group}>{fields}</div>
                ) : (
                  <details key={group}>
                    <summary>{t("Advanced", "Дополнительно")}</summary>
                    {fields}
                  </details>
                );
              })}
            </>
          )}
        </EntryEditor>
      )}
    </>
  );
}
