import { confirmAction } from "./question";
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  Cable,
  Server,
  SlidersHorizontal,
  Trash2,
  Radio,
  RefreshCw,
} from "lucide-react";
import { Add, Dialog, EntryEditor, Empty, useT } from "./common";
import { changeProvider, cloneEdit, object, type Obj } from "./store";
import type { PageProps } from "./app";
import { ModelEditor } from "./model-editor";
type Remote = { id: string; entry: Obj };
export function Providers({ data, update, notify }: PageProps) {
  const t = useT(),
    providers: Record<string, Obj> = data.providers ?? {},
    ids = Object.keys(providers);
  const [selected, select] = useState(""),
    [edit, setEdit] = useState<string | null>(null),
    [model, editModel] = useState<string | null>(null),
    [listing, setListing] = useState<{
      key: string;
      server: string;
      models: Remote[];
    }>(),
    [work, setWork] = useState(false),
    [query, filter] = useState(""),
    [chosen, choose] = useState<string[]>([]),
    [suggest, setSuggest] = useState<Obj[] | null>(null);
  const id = Object.hasOwn(providers, selected) ? selected : ids[0],
    p = providers[id] ?? {},
    models: Record<string, Obj> = p.models ?? {},
    key = JSON.stringify([id, p.settings, p.headers]);
  const remote = listing?.key === key ? listing : undefined;
  const patch = (path: string[], v: any) =>
    update(cloneEdit(data, ["providers", id, ...path], v));
  async function refresh() {
    if (!p.settings?.baseURL) return;
    setWork(true);
    try {
      const result = await invoke<{ server: string; models: Remote[] }>(
        "discover",
        {
          settings: {
            ...p.settings,
            headers: { ...p.settings.headers, ...p.headers },
          },
        },
      );
      setListing({ ...result, key });
      notify("");
    } catch (e) {
      setListing(undefined);
      notify(String(e));
    } finally {
      setWork(false);
    }
  }
  useEffect(() => {
    filter("");
    choose([]);
    setListing(undefined);
  }, [key]);
  async function scan() {
    setWork(true);
    try {
      const hosts = [
        ["ollama", "Ollama", 11434],
        ["lmstudio", "LM Studio", 1234],
        ["vllm", "vLLM", 8000],
        ["llamacpp", "llama.cpp", 8080],
      ];
      const found = await Promise.all(
        hosts.map(async ([id, name, port]) => {
          const baseURL = "http://127.0.0.1:" + port + "/v1";
          if (
            Object.values(providers).some(
              (x) =>
                x.settings?.baseURL
                  ?.replace("localhost", "127.0.0.1")
                  .replace(/\/$/, "") === baseURL,
            )
          )
            return null;
          try {
            await invoke("discover", { settings: { baseURL } });
            return { id, name, baseURL };
          } catch {
            return null;
          }
        }),
      );
      setSuggest(found.filter(Boolean) as Obj[]);
    } finally {
      setWork(false);
    }
  }
  function sync(rows: Remote[]) {
    const result = { ...models };
    for (const r of rows) {
      if (!Object.hasOwn(result, r.id))
        Object.defineProperty(result, r.id, {
          value: r.entry,
          enumerable: true,
          configurable: true,
          writable: true,
        });
      else if (
        r.entry.capabilities?.input &&
        object(result[r.id].capabilities ?? {}) &&
        !Object.hasOwn(result[r.id].capabilities ?? {}, "input") &&
        (!Object.hasOwn(result[r.id].capabilities ?? {}, "output") ||
          (Array.isArray(result[r.id].capabilities.output) &&
            result[r.id].capabilities.output.every(
              (m: unknown) => typeof m === "string",
            )))
      )
        result[r.id] = {
          ...result[r.id],
          capabilities: {
            output: ["text"],
            ...result[r.id].capabilities,
            input: r.entry.capabilities.input,
          },
        };
    }
    patch(["models"], result);
  }
  async function removeProvider() {
    if (
      !(await confirmAction(
        t("Remove provider", "Удалить провайдера") + " " + id + "?",
      ))
    )
      return;
    update(changeProvider(data, id));
  }
  const buttons = (
    <div className="actions">
      <button disabled={work} onClick={scan}>
        <Radio size={15} />
        {t("Find local servers", "Найти серверы")}
      </button>
      <Add onClick={() => setEdit("")}>{t("Provider", "Провайдер")}</Add>
    </div>
  );
  return (
    <>
      <div className="subhead">
        <span>
          {ids.length} {t("configured", "в конфигурации")}
        </span>
        {buttons}
      </div>
      {!id ? (
        <Empty icon={<Cable size={32} />}>
          {t("No providers configured", "Провайдеры ещё не настроены")}
        </Empty>
      ) : (
        <>
          <div className="tabstrip">
            {ids.map((k) => (
              <button key={k} aria-pressed={id === k} onClick={() => select(k)}>
                <Server size={14} />
                {providers[k].name || k}
              </button>
            ))}
          </div>
          <div className="provider">
            <div>
              <h2>{p.name || id}</h2>
              <code>{p.settings?.baseURL || id}</code>
            </div>
            <div className="actions">
              <button
                title={t("Edit provider", "Редактировать провайдера")}
                onClick={() => setEdit(id)}
              >
                <SlidersHorizontal size={15} />
              </button>
              <button
                title={t("Remove provider", "Удалить провайдера")}
                onClick={removeProvider}
              >
                <Trash2 size={15} />
              </button>
            </div>
          </div>
          <div className="subhead">
            <h3>{t("Models", "Модели")}</h3>
            <div className="actions">
              <button disabled={work || !p.settings?.baseURL} onClick={refresh}>
                <RefreshCw size={14} />
                {work
                  ? t("Checking…", "Проверка…")
                  : t("Discover", "Проверить сервер")}
              </button>
              {remote && (
                <button
                  onClick={() =>
                    sync(
                      chosen.length
                        ? remote.models.filter((x) => chosen.includes(x.id))
                        : remote.models,
                    )
                  }
                >
                  {chosen.length
                    ? t("Sync selected", "Добавить выбранные")
                    : t("Sync all", "Синхронизировать все")}
                </button>
              )}
              {chosen.some((k) => Object.hasOwn(models, k)) && (
                <button
                  onClick={async () => {
                    if (
                      !(await confirmAction(
                        t(
                          "Remove selected models and their references from defaults, agents and commands?",
                          "Удалить выбранные модели и ссылки на них из настроек, агентов и команд?",
                        ),
                      ))
                    )
                      return;
                    update(
                      changeProvider(
                        data,
                        id,
                        undefined,
                        undefined,
                        chosen.filter((k) => Object.hasOwn(models, k)),
                      ),
                    );
                    choose([]);
                  }}
                >
                  {t("Remove selected", "Удалить выбранные")}
                </button>
              )}
            </div>
          </div>
          <input
            type="search"
            placeholder={t("Filter models…", "Найти модель…")}
            value={query}
            onChange={(e) => filter(e.target.value)}
          />
          {remote && (
            <small>
              {remote.server} · {remote.models.length}
            </small>
          )}
          {Array.from(
            new Set([
              ...Object.keys(models),
              ...(remote?.models.map((x) => x.id) ?? []),
            ]),
          )
            .sort()
            .map((k) => {
              const r = remote?.models.find((x) => x.id === k),
                configured = Object.hasOwn(models, k),
                name = models[k]?.name || r?.entry.name || k;
              if (!(k + " " + name).toLowerCase().includes(query.toLowerCase()))
                return null;
              return (
                <div className="row model-row" key={k}>
                  <label className="check row-select">
                    <input
                      type="checkbox"
                      aria-label={t("Select", "Выбрать") + " " + k}
                      checked={chosen.includes(k)}
                      onChange={(e) =>
                        choose(
                          e.target.checked
                            ? [...chosen, k]
                            : chosen.filter((x) => x !== k),
                        )
                      }
                    />
                  </label>
                  <div className="grow">
                    <b>{name}</b>
                    {name !== k && <code>{k}</code>}
                  </div>
                  <small>
                    {!configured
                      ? t("New", "Новая")
                      : remote && !r
                        ? t("Missing", "Нет на сервере")
                        : t("Configured", "В конфигурации")}
                  </small>
                  <button
                    aria-label={t("Edit model", "Настроить модель") + " " + k}
                    title={t("Model settings", "Настройки модели")}
                    onClick={() => editModel(k)}
                  >
                    <SlidersHorizontal size={14} />
                  </button>
                </div>
              );
            })}
          {!Object.keys(models).length && !remote?.models.length && (
            <p className="muted">
              {t(
                "Discover models on this server to add them.",
                "Проверьте сервер, чтобы добавить его модели.",
              )}
            </p>
          )}
        </>
      )}
      {edit !== null && (
        <EntryEditor
          title={t("Provider", "Провайдер")}
          name={edit}
          entry={
            providers[edit] ?? {
              package: "aisdk:@ai-sdk/openai-compatible",
              name: "",
              settings: { baseURL: "http://localhost:11434/v1" },
              models: {},
            }
          }
          close={() => setEdit(null)}
          submit={(k, v) => {
            if (k !== edit && Object.hasOwn(providers, k))
              throw Error(t("ID already exists", "ID уже занят"));
            update(
              edit && edit !== k
                ? changeProvider(data, edit, k, v)
                : cloneEdit(data, ["providers", k], v),
            );
            select(k);
          }}
        >
          {(v, set) => (
            <>
              <label>
                {t("Name", "Название")}
                <input
                  value={v.name ?? ""}
                  onChange={(e) => set({ ...v, name: e.target.value })}
                />
              </label>
              {["baseURL", "apiKey"].map((k) => (
                <label key={k}>
                  {k === "apiKey"
                    ? t("API key", "Ключ API")
                    : t("Server URL", "Адрес сервера")}
                  <input
                    type={k === "apiKey" ? "password" : "text"}
                    value={v.settings?.[k] ?? ""}
                    onChange={(e) =>
                      set({
                        ...v,
                        settings: { ...v.settings, [k]: e.target.value },
                      })
                    }
                  />
                </label>
              ))}
            </>
          )}
        </EntryEditor>
      )}
      {model && (
        <ModelEditor
          key={id + "/" + model}
          id={model}
          initial={
            models[model] ??
            remote?.models.find((x) => x.id === model)?.entry ??
            {}
          }
          provider={p}
          close={() => editModel(null)}
          apply={(v) => patch(["models", model], v)}
        />
      )}
      {suggest && (
        <Dialog
          title={t("Local servers", "Локальные серверы")}
          close={() => setSuggest(null)}
        >
          {!suggest.length && (
            <p>{t("No new servers found", "Новые серверы не найдены")}</p>
          )}
          {suggest.map((s) => (
            <button
              key={s.id}
              disabled={Object.hasOwn(providers, s.id)}
              onClick={() => {
                update(
                  cloneEdit(data, ["providers", s.id], {
                    name: s.name,
                    package: "aisdk:@ai-sdk/openai-compatible",
                    settings: { baseURL: s.baseURL },
                    models: {},
                  }),
                );
                select(s.id);
                setSuggest(null);
              }}
            >
              {s.name} · {s.baseURL}
            </button>
          ))}
        </Dialog>
      )}
    </>
  );
}
