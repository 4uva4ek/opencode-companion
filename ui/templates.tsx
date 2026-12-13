import { confirmAction, askText } from "./question";
import { useEffect, useState } from "react";
import { load, save, decode, type Document, type Obj } from "./store";
import { useT, ErrorBox, Field } from "./common";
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
const labels: Record<string, [string, string]> = {
  temperature: ["Temperature", "Температура"],
  topP: ["Top P", "Top P"],
  topK: ["Top K", "Top K"],
  minP: ["Min P", "Min P"],
  presencePenalty: ["Presence penalty", "Штраф за присутствие"],
  frequencyPenalty: ["Frequency penalty", "Штраф за частоту"],
  maxOutputTokens: ["Maximum output tokens", "Максимум токенов ответа"],
  seed: ["Seed", "Зерно генерации"],
  stopSequences: ["Stop sequences", "Стоп-последовательности"],
  reasoningEffort: ["Reasoning effort", "Глубина рассуждений"],
};
const bounds: Record<string, [number, number, number]> = {
  temperature: [0, 2, 0.05],
  topP: [0, 1, 0.01],
  topK: [1, 100000000, 1],
  minP: [0, 1, 0.01],
  presencePenalty: [-2, 2, 0.1],
  frequencyPenalty: [-2, 2, 0.1],
  maxOutputTokens: [1, 100000000, 1],
  seed: [-2147483647, 2147483647, 1],
};
const names = [
  "Предсказуемый",
  "Код и правки",
  "Повседневный",
  "Короткие ответы",
  "Креативный текст",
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
  let own: Obj[] = [];
  if (doc) {
    try {
      const saved = decode(doc).presets;
      if (Array.isArray(saved))
        own = saved.filter(
          (x) =>
            x &&
            typeof x.name === "string" &&
            x.name.trim() &&
            x.values &&
            typeof x.values === "object",
        );
    } catch {
      /* A broken presets file still allows using standard templates. */
    }
  }
  const items = [
    ...builtins.map((x, i) => ({ ...x, name: t(x.name, names[i]) })),
    ...own,
  ];
  const matches = (item: Obj) =>
    fields.every(
      (k) =>
        JSON.stringify(entry.settings?.[k] ?? null) ===
        JSON.stringify(item.values[k] ?? null),
    );
  const active =
    items.find((x) => x.id === id && matches(x)) ?? items.find(matches);
  const hint = (x: Obj) =>
    [
      x.description,
      ...fields.map((k) => t(...labels[k]) + " · " + (x.values[k] ?? "—")),
    ]
      .filter(Boolean)
      .join("\n");
  function change(k: string, v: any) {
    const next = { ...entry.settings };
    if (v === undefined) delete next[k];
    else next[k] = v;
    const result = { ...entry };
    if (Object.keys(next).length) result.settings = next;
    else delete result.settings;
    set(result);
  }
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
        {t("Behavior template", "Шаблон поведения")}
        <select
          value={active?.id ?? ""}
          title={active ? hint(active) : undefined}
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
            <option key={x.id} value={x.id} title={hint(x)}>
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
      {(["basic", "advanced"] as const).map((group) => {
        const main = ["temperature", "maxOutputTokens", "reasoningEffort"];
        const controls = fields
          .filter((k) => main.includes(k) === (group === "basic"))
          .map((k) => {
            const label = t(...labels[k]),
              value = entry.settings?.[k];
            if (k === "stopSequences" || k === "reasoningEffort")
              return (
                <Field
                  key={k}
                  name={label}
                  spec={
                    k === "stopSequences"
                      ? { type: "array", items: { type: "string" } }
                      : {
                          type: "string",
                          enum: ["minimal", "low", "medium", "high"],
                        }
                  }
                  value={value}
                  set={(v) => change(k, v)}
                />
              );
            const [min, max, step] = bounds[k];
            return (
              <div className="generation-control" key={k}>
                <label>
                  {label}
                  <input
                    type="number"
                    min={min}
                    max={max}
                    step={step === 1 ? 1 : "any"}
                    placeholder={t("Inherited", "От провайдера")}
                    value={value ?? ""}
                    onChange={(e) =>
                      change(
                        k,
                        e.target.value === ""
                          ? undefined
                          : Number(e.target.value),
                      )
                    }
                  />
                </label>
                <button
                  type="button"
                  disabled={value == null}
                  onClick={() => change(k, undefined)}
                >
                  {t("Inherit", "От провайдера")}
                </button>
                {step < 1 && (
                  <input
                    type="range"
                    aria-label={label + t(" slider", " — ползунок")}
                    min={min}
                    max={max}
                    step={step}
                    value={value ?? min}
                    onChange={(e) => change(k, Number(e.target.value))}
                  />
                )}
              </div>
            );
          });
        return group === "basic" ? (
          <div key={group}>{controls}</div>
        ) : (
          <details key={group}>
            <summary>
              {t("Advanced sampling", "Дополнительные параметры генерации")}
            </summary>
            {controls}
          </details>
        );
      })}
      <ErrorBox error={error} />
    </>
  );
}
