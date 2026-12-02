import { confirmAction, askText } from "./question";
import { useEffect, useState } from "react";
import { load, save, decode, type Document, type Obj } from "./store";
import { useT, ErrorBox } from "./common";
const fields = [
  "temperature",
  "topP",
  "topK",
  "minP",
  "presencePenalty",
  "frequencyPenalty",
  "maxOutputTokens",
  "seed",
  "stopSequences",
  "reasoningEffort",
];
const defaults = [
  ["Repeatable", [0, 1, 1, 0, 0, 0]],
  ["Code and edits", [0.3, 0.9, 40, 0, 0, 0]],
  ["Everyday", [0.6, 0.95, 40, 0, 0, 0]],
  ["Short answers", [0.4, 0.9, 40, 0.05, 0, 0, 2048]],
  ["Creative writing", [1.1, 0.98, 120, 0, 0.3, 0.3]],
] as const;
const builtins = defaults.map(([name, values]) => ({
  name,
  id: name,
  values: Object.fromEntries(values.map((v, i) => [fields[i], v])),
}));
export function Templates({
  entry,
  set,
}: {
  entry: Obj;
  set: (d: Obj) => void;
}) {
  const t = useT(),
    [doc, setDoc] = useState<Document>(),
    [id, select] = useState(""),
    [error, fail] = useState("");
  useEffect(() => {
    load("presets")
      .then(setDoc)
      .catch((e) => fail(String(e)));
  }, []);
  const own: Obj[] = doc ? (decode(doc).presets ?? []) : [],
    items = [...builtins, ...own];
  async function write(remove = false) {
    if (!doc) return;
    try {
      let presets = [...own];
      if (remove) {
        if (
          !(await confirmAction(t("Delete this template?", "Удалить шаблон?")))
        )
          return;
        presets = own.filter((x) => x.id !== id);
        select("");
      } else {
        const name = (
          await askText(t("Template name", "Название шаблона"))
        )?.trim();
        if (!name) return;
        const old = own.find(
          (x) => x.name.toLowerCase() === name.toLowerCase(),
        );
        const description = await askText(
          t("Description", "Описание"),
          old?.description ?? "",
        );
        if (description === null) return;
        const item = {
          id: old?.id ?? "u-" + crypto.randomUUID(),
          name,
          description,
          values: Object.fromEntries(
            fields
              .filter((k) => entry.settings?.[k] !== undefined)
              .map((k) => [k, entry.settings[k]]),
          ),
        };
        presets = old ? own.map((x) => (x === old ? item : x)) : [...own, item];
        select(item.id);
      }
      setDoc(await save("presets", doc, { ...decode(doc), presets }));
      fail("");
    } catch (e) {
      fail(String(e));
    }
  }
  return (
    <>
      <label>
        {t("Generation template", "Шаблон генерации")}
        <select
          value={id}
          onChange={(e) => {
            select(e.target.value);
            const p = items.find((x) => x.id === e.target.value);
            if (!p) return;
            const settings = { ...entry.settings };
            for (const k of fields) {
              if (p.values[k] == null) delete settings[k];
              else settings[k] = p.values[k];
            }
            set({ ...entry, settings });
          }}
        >
          <option value="">—</option>
          {items.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
        </select>
      </label>
      <div className="actions">
        <button type="button" onClick={() => write()}>
          {t("Save template as…", "Сохранить шаблон как…")}
        </button>
        {own.some((x) => x.id === id) && (
          <button type="button" onClick={() => write(true)}>
            {t("Delete template", "Удалить шаблон")}
          </button>
        )}
      </div>
      <ErrorBox error={error} />
    </>
  );
}
