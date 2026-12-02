import { useState } from "react";
import { Dialog, useT } from "./common";
import type { Obj } from "./store";
export function ModelPicker({
  value,
  set,
  models,
  catalog,
  providers,
}: {
  value: string;
  set: (s: string) => void;
  models: Set<string>;
  catalog: Obj;
  providers: Obj;
}) {
  const t = useT(),
    [open, show] = useState(false),
    [query, search] = useState(""),
    [filter, choose] = useState(""),
    [collapsed, fold] = useState<string[]>([]);
  const groups = new Map<string, { ref: string; labels: string[] }[]>();
  for (const ref of [...models].sort()) {
    const ix = ref.indexOf("/"),
      pid = ref.slice(0, ix),
      id = ref.slice(ix + 1),
      p = providers[pid],
      m = p?.models?.[id],
      info = catalog[pid]?.models?.[id],
      url = p?.settings?.baseURL ?? "";
    const local =
        /^https?:\/\/(localhost|127\.|10\.|192\.168\.|\[::1\]|172\.(1[6-9]|2\d|3[01])\.)/i.test(
          url,
        ),
      free =
        local ||
        /[:-]free$/.test(id) ||
        (info?.cost && !(info.cost.input || info.cost.output)),
      tools = m?.capabilities?.tools ?? info?.tool_call;
    if (
      !ref.toLowerCase().includes(query.toLowerCase()) ||
      (filter === "free" && !free) ||
      (filter === "tools" && !tools) ||
      (filter === "local" && !local)
    )
      continue;
    const labels = [
      local ? t("Local", "Локальная") : "",
      free ? t("Free", "Бесплатная") : "",
      tools ? t("Tools", "Инструменты") : "",
      m?.limit?.context ?? info?.limit?.context,
    ]
      .filter(Boolean)
      .map(String);
    if (!groups.has(pid)) groups.set(pid, []);
    groups.get(pid)!.push({ ref, labels });
  }
  return (
    <>
      <button type="button" onClick={() => show(true)}>
        {value || t("Inherited model", "Модель по умолчанию")}
      </button>
      {open && (
        <Dialog
          title={t("Choose model", "Выбрать модель")}
          close={() => show(false)}
        >
          <input
            type="search"
            placeholder={t("Find model…", "Найти модель…")}
            value={query}
            onChange={(e) => search(e.target.value)}
          />
          <select
            aria-label={t("Filter", "Фильтр")}
            value={filter}
            onChange={(e) => choose(e.target.value)}
          >
            {[
              ["", t("All models", "Все модели")],
              ["local", t("Local", "Локальные")],
              ["free", t("Free", "Бесплатные")],
              ["tools", t("Tools", "Инструменты")],
            ].map(([k, n]) => (
              <option key={k} value={k}>
                {n}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => {
              set("");
              show(false);
            }}
          >
            {t("Inherit", "От провайдера")}
          </button>
          {Array.from(groups, ([pid, rows]) => (
            <div key={pid}>
              <button
                type="button"
                aria-expanded={!!query || !collapsed.includes(pid)}
                onClick={() =>
                  fold(
                    collapsed.includes(pid)
                      ? collapsed.filter((k) => k !== pid)
                      : [...collapsed, pid],
                  )
                }
              >
                {pid} · {rows.length}
              </button>
              {(query || !collapsed.includes(pid)) &&
                rows.map((x) => (
                  <div className="row" key={x.ref}>
                    <button
                      type="button"
                      aria-pressed={x.ref === value}
                      onClick={() => {
                        set(x.ref);
                        show(false);
                      }}
                    >
                      {x.ref}
                    </button>
                    <small>{x.labels.join(" · ")}</small>
                  </div>
                ))}
            </div>
          ))}
        </Dialog>
      )}
    </>
  );
}
