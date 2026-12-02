import { useState } from "react";
import index from "./settings-index.json";
import { Field, useT } from "./common";
import { sections, cloneEdit, defs, type Obj } from "./store";
export function SettingsPanel({
  data,
  update,
}: {
  data: Obj;
  update: (value: Obj) => void;
}) {
  const t = useT(),
    [query, search] = useState(""),
    [category, choose] = useState("");
  const items = index.fields.filter(
    ({ path, category: key, label }) =>
      (!category || category === key) &&
      [path.join("."), ...(label ?? [])]
        .join(" ")
        .toLowerCase()
        .includes(query.toLowerCase()),
  );
  return (
    <>
      <div className="actions">
        <input
          type="search"
          value={query}
          onChange={(e) => search(e.target.value)}
          placeholder={t("Search settings…", "Поиск настроек…")}
        />
        <select
          aria-label={t("Category", "Раздел")}
          value={category}
          onChange={(e) => choose(e.target.value)}
        >
          <option value="">{t("All settings", "Все настройки")}</option>
          {Object.entries(index.categories).map(([k, v]) => (
            <option key={k} value={k}>
              {t(v[0], v[1])}
            </option>
          ))}
        </select>
      </div>
      <div className="settings">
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
              <small>
                <code>{key}</code>
              </small>
              <Field
                name={label ? t(label[0], label[1]) : key}
                spec={{
                  ...spec,
                  description: label ? t(label[2], label[3]) : spec.description,
                }}
                value={v}
                set={(value) => update(cloneEdit(data, path, value))}
              />
            </div>
          );
        })}
      </div>
    </>
  );
}
