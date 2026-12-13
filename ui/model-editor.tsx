import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Dialog, Field, ErrorBox, useT } from "./common";
import { cloneEdit, defs, validate, type Obj } from "./store";
import { Templates } from "./templates";
import { confirmAction } from "./question";
import { probe } from "./vision";

const sizes = [8, 16, 32, 64, 128, 200, 256, 384, 512, 768, 1024];
export function withContext(entry: Obj, n: number | undefined) {
  if (n === undefined) return cloneEdit(entry, ["limit"], undefined);
  const limit = { ...entry.limit, context: n };
  if (!Number.isInteger(limit.output) || limit.output <= 0 || limit.output >= n)
    limit.output = Math.min(32768, Math.floor(n / 2));
  return { ...entry, limit };
}
function modality(entry: Obj, choice: string) {
  const caps = { ...entry.capabilities };
  if (choice === "") delete caps.input;
  else {
    const inputs = Array.isArray(caps.input) ? caps.input : ["text"];
    caps.input =
      choice === "true"
        ? [...new Set([...inputs, "image"])]
        : inputs.filter((x: string) => x !== "image");
    caps.output ??= ["text"];
  }
  return cloneEdit(
    entry,
    ["capabilities"],
    Object.keys(caps).length ? caps : undefined,
  );
}
export function ModelEditor({
  id,
  provider,
  initial,
  close,
  apply,
}: {
  id: string;
  provider: Obj;
  initial: Obj;
  close: () => void;
  apply: (v: Obj) => void;
}) {
  const t = useT(),
    [tab, show] = useState(0),
    [entry, set] = useState(initial),
    [error, fail] = useState(""),
    [busy, wait] = useState(false);
  const context = entry.limit?.context,
    inputs = entry.capabilities?.input;
  const labels = [
    t("Display", "Отображение"),
    t("Behavior", "Поведение"),
    t("Advanced", "Дополнительно"),
  ];
  async function request(kind: "vision" | "context") {
    if (
      kind === "vision" &&
      !(await confirmAction(
        t(
          "Send up to two synthetic images? Generation may incur charges.",
          "Отправить до двух тестовых изображений? Возможна плата за генерацию.",
        ),
      ))
    )
      return;
    wait(true);
    fail("");
    try {
      if (kind === "vision") {
        await probe(provider, id, entry);
        set((v) => modality(v, "true"));
      } else {
        const settings = {
          ...provider.settings,
          ...entry.settings,
          headers: {
            ...provider.settings?.headers,
            ...provider.headers,
            ...entry.settings?.headers,
            ...entry.headers,
          },
        };
        const res = await invoke<{ models: { id: string; entry: Obj }[] }>(
          "discover",
          { settings },
        );
        const count = res.models.find((x) => x.id === (entry.modelID ?? id))
          ?.entry.limit?.context;
        if (!count)
          throw Error(
            t(
              "Server did not report a context size",
              "Сервер не сообщил размер контекста",
            ),
          );
        set((v) => withContext(v, count));
      }
    } catch (e) {
      fail(String(e));
    } finally {
      wait(false);
    }
  }
  return (
    <Dialog title={id} close={close} editor>
      <form
        className="model-form"
        onSubmit={(e) => {
          e.preventDefault();
          try {
            validate("providers", { sample: { models: { model: entry } } });
            apply(entry);
            close();
          } catch (err) {
            fail(String(err));
          }
        }}
      >
        <div className="tabstrip" role="tablist">
          {labels.map((label, i) => (
            <button
              key={i}
              type="button"
              role="tab"
              aria-selected={i === tab}
              aria-pressed={i === tab}
              onClick={() => show(i)}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="model-scroll">
          <fieldset disabled={busy} className="body">
            <div className="model-display" hidden={tab !== 0}>
              <label>
                {t("Context preset", "Шаблон контекста")}
                <select
                  value={sizes.includes(context / 1024) ? context : ""}
                  onChange={(e) => {
                    if (e.target.value)
                      set(withContext(entry, Number(e.target.value)));
                  }}
                >
                  <option value="">
                    {t("Custom / inherited", "Вручную / от провайдера")}
                  </option>
                  {sizes.map((k) => (
                    <option key={k} value={k * 1024}>
                      {k}K · {(k * 1024).toLocaleString()}
                    </option>
                  ))}
                </select>
              </label>
              <div className="field-action">
                <label>
                  {t("Context window (tokens)", "Размер контекста в токенах")}
                  <input
                    type="number"
                    min={1}
                    max={100000000}
                    step={1}
                    placeholder={t("Inherited", "От провайдера")}
                    value={context ?? ""}
                    onChange={(e) =>
                      set(
                        withContext(
                          entry,
                          e.target.value ? Number(e.target.value) : undefined,
                        ),
                      )
                    }
                  />
                </label>
                <button type="button" onClick={() => request("context")}>
                  {t("Read from server", "Узнать у сервера")}
                </button>
              </div>
              <label className="check">
                <input
                  type="checkbox"
                  checked={!entry.disabled}
                  onChange={(e) =>
                    set(
                      cloneEdit(
                        entry,
                        ["disabled"],
                        e.target.checked ? undefined : true,
                      ),
                    )
                  }
                />
                {t("Show in OpenCode", "Показывать в OpenCode")}
              </label>
              {(["tools", "temperature", "input"] as const).map((k) => (
                <div className="field-action" key={k}>
                  <label>
                    {k === "tools"
                      ? t("Tools", "Инструменты")
                      : k === "temperature"
                        ? t("Accepts temperature", "Принимает температуру")
                        : t("Images", "Изображения")}
                    <select
                      value={
                        k === "input"
                          ? Array.isArray(inputs)
                            ? String(inputs.includes("image"))
                            : ""
                          : String(entry.capabilities?.[k] ?? "")
                      }
                      onChange={(e) => {
                        const v = e.target.value;
                        if (k === "input") set(modality(entry, v));
                        else
                          set(
                            cloneEdit(
                              entry,
                              ["capabilities", k],
                              v === "" ? undefined : v === "true",
                            ),
                          );
                      }}
                    >
                      <option value="">{t("Inherit", "От провайдера")}</option>
                      <option value="true">{t("On", "Включено")}</option>
                      <option value="false">{t("Off", "Выключено")}</option>
                    </select>
                  </label>
                  {k === "input" && (
                    <button type="button" onClick={() => request("vision")}>
                      {t("Test image input", "Проверить изображения")}
                    </button>
                  )}
                </div>
              ))}
            </div>
            <div hidden={tab !== 1}>
              <Templates entry={entry} set={set} />
            </div>
            <div hidden={tab !== 2}>
              {Object.entries(defs["Config.ModelEncoded"].properties).map(
                ([k, s]) => (
                  <Field
                    key={k}
                    name={k}
                    spec={s as Obj}
                    value={entry[k]}
                    set={(v) => set(cloneEdit(entry, [k], v))}
                  />
                ),
              )}
            </div>
          </fieldset>
          <ErrorBox error={error} />
        </div>
        <footer>
          <button type="button" onClick={() => set({})}>
            {t("Defaults", "По умолчанию")}
          </button>
          <button type="button" onClick={close}>
            {t("Cancel", "Отмена")}
          </button>
          <button className="primary" disabled={busy}>
            {t("Apply", "Применить")}
          </button>
        </footer>
      </form>
    </Dialog>
  );
}
