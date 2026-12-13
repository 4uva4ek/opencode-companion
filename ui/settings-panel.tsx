import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import index from "./settings-index.json";
import { Field, ErrorBox, useT } from "./common";
import { sections, cloneEdit, defs, type Obj } from "./store";
const frequent = new Set([
  "model",
  "default_agent",
  "update",
  "snapshots",
  "compaction.auto",
  "instructions",
]);
type Backup = { name: string; modified: number };

export function SettingsPanel({
  data,
  update,
  replace,
  unavailable,
}: {
  data: Obj;
  update: (value: Obj) => void;
  replace: (name?: string) => Promise<void>;
  unavailable: boolean;
}) {
  const t = useT(),
    [query, search] = useState(""),
    [category, choose] = useState("frequent"),
    [copies, setCopies] = useState<Backup[]>(),
    [error, fail] = useState("");
  async function list() {
    try {
      setCopies(await invoke<Backup[]>("backups"));
      fail("");
    } catch (e) {
      fail(String(e));
    }
  }
  const term = query.trim().toLowerCase();
  const basic = !term && category === "frequent";
  const items = index.fields.filter(
    ({ path, category: key, label }) =>
      (term ||
        !category ||
        (basic ? frequent.has(path.join(".")) : category === key)) &&
      [path.join("."), ...(label ?? [])].join(" ").toLowerCase().includes(term),
  );
  return (
    <>
      {!unavailable && (
        <>
          <div className="actions">
            <input
              type="search"
              value={query}
              onChange={(e) => search(e.target.value)}
              placeholder={t(
                "Search all settings…",
                "Поиск по всем настройкам…",
              )}
            />
            <select
              aria-label={t("Category", "Раздел")}
              value={term ? "" : category}
              onChange={(e) => {
                search("");
                choose(e.target.value);
              }}
            >
              <option value="frequent">
                {t("Frequently used", "Частые настройки")}
              </option>
              <option value="">{t("All settings", "Все настройки")}</option>
              {Object.entries(index.categories).map(([k, v]) => (
                <option key={k} value={k}>
                  {t(v[0], v[1])}
                </option>
              ))}
            </select>
          </div>
          <div className="settings">
            {!items.length && (
              <p className="muted">
                {t("No matching settings", "Настройки не найдены")}
              </p>
            )}
            {items.map(({ path, label }) => {
              let spec = sections[path[0]],
                v = data[path[0]];
              for (const k of path.slice(1)) {
                if (spec.$ref) spec = defs[spec.$ref.split("/").pop()];
                spec = spec.properties[k];
                v = v?.[k];
              }
              const key = path.join(".");
              return (
                <div key={key}>
                  {!basic && (
                    <small>
                      <code>{key}</code>
                    </small>
                  )}
                  {key === "model" && typeof v !== "object" ? (
                    <label>
                      {t("Default model", "Модель по умолчанию")}
                      <input
                        list="model-options"
                        placeholder="provider/model"
                        value={v ?? ""}
                        onChange={(e) =>
                          update(
                            cloneEdit(data, path, e.target.value || undefined),
                          )
                        }
                      />
                      <datalist id="model-options">
                        {Object.entries(data.providers ?? {}).flatMap(
                          ([id, p]) =>
                            Object.entries((p as Obj)?.models ?? {})
                              .filter(([, m]) => !(m as Obj)?.disabled)
                              .map(([m]) => (
                                <option
                                  key={`${id}/${m}`}
                                  value={`${id}/${m}`}
                                />
                              )),
                        )}
                      </datalist>
                    </label>
                  ) : key === "default_agent" ? (
                    <label>
                      {t("Default agent", "Агент по умолчанию")}
                      <input
                        list="agent-options"
                        value={v ?? ""}
                        onChange={(e) =>
                          update(
                            cloneEdit(data, path, e.target.value || undefined),
                          )
                        }
                      />
                      <datalist id="agent-options">
                        {Object.entries(data.agents ?? {})
                          .filter(
                            ([, a]) =>
                              (a as Obj)?.mode !== "subagent" &&
                              !(a as Obj)?.disabled,
                          )
                          .map(([id]) => (
                            <option key={id} value={id} />
                          ))}
                      </datalist>
                    </label>
                  ) : (
                    <Field
                      name={label ? t(label[0], label[1]) : key}
                      spec={{
                        ...spec,
                        description: label
                          ? t(label[2], label[3])
                          : spec.description,
                      }}
                      value={v}
                      set={(value) => update(cloneEdit(data, path, value))}
                    />
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}
      <details
        className="recovery"
        open={unavailable || undefined}
        onToggle={(e) => {
          if (e.currentTarget.open) void list();
        }}
      >
        <summary>{t("Backups and reset", "Резервные копии и сброс")}</summary>
        <ErrorBox error={error} />
        {copies?.length === 0 && (
          <p>{t("No backups found", "Резервных копий пока нет")}</p>
        )}
        <div className="copies">
          {copies?.map(({ name, modified }) => (
            <div className="row" key={name}>
              <div className="grow">
                <b>{new Date(modified).toLocaleString()}</b>
                <code>{name}</code>
              </div>
              <button
                onClick={async () => {
                  await replace(name);
                  await list();
                }}
              >
                {t("Restore", "Восстановить")}
              </button>
            </div>
          ))}
        </div>
        <button
          className="danger"
          onClick={async () => {
            await replace();
            await list();
          }}
        >
          {t("Reset configuration", "Сбросить конфигурацию")}
        </button>
      </details>
    </>
  );
}
