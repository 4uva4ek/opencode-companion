import {
  useEffect,
  useRef,
  useState,
  createContext,
  useContext,
  type ReactNode,
} from "react";
import strings from "./field-text.json";
import { X, Plus, ChevronRight } from "lucide-react";
import { pretty, object, defs, type Obj } from "./store";
export type T = (en: string, ru: string) => string;
export const Locale = createContext<T>((en) => en);
export const useT = () => useContext(Locale);
export function Dialog({
  title,
  children,
  editor = false,
  close,
}: {
  editor?: boolean;
  title: string;
  children: ReactNode;
  close: () => void;
}) {
  const t = useT();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog ref={ref} onCancel={close}>
      <header>
        <h2>{title}</h2>
        <button type="button" aria-label={t("Close", "Закрыть")} onClick={close}>
          <X size={17} />
        </button>
      </header>
      {editor ? children : <div className="dialog-stack">{children}</div>}
    </dialog>
  );
}
export function Empty({
  icon,
  children,
  action,
}: {
  icon: ReactNode;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="empty">
      {icon}
      <h3>{children}</h3>
      {action}
    </div>
  );
}
export function Add({
  children,
  onClick,
}: {
  children: ReactNode;
  onClick: () => void;
}) {
  return (
    <button className="primary" onClick={onClick}>
      <Plus size={14} />
      {children}
    </button>
  );
}
export function ErrorBox({ error }: { error: string }) {
  return error ? (
    <p className="error" role="alert">
      {error}
    </p>
  ) : null;
}
export function JsonField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: any;
  onChange: (v: any) => void;
}) {
  const [raw, setRaw] = useState(pretty(value) ?? ""),
    [error, setError] = useState("");
  const mine = useRef(raw);
  useEffect(() => {
    if (pretty(value) !== mine.current) {
      setRaw(pretty(value) ?? "");
      setError("");
    }
  }, [value]);
  return (
    <label>
      {label}
      <textarea
        spellCheck={false}
        value={raw}
        onChange={(e) => {
          setRaw(e.target.value);
          try {
            const v = e.target.value.trim()
              ? JSON.parse(e.target.value)
              : undefined;
            mine.current = pretty(v);
            onChange(v);
            setError("");
            e.target.setCustomValidity("");
          } catch (err) {
            setError(String(err));
            e.target.setCustomValidity(String(err));
          }
        }}
      />
      <ErrorBox error={error} />
    </label>
  );
}
export function Field({
  name,
  spec,
  value,
  set,
}: {
  name: string;
  spec: Obj;
  value: any;
  set: (v: any) => void;
}) {
  const t = useT();
  if (spec.$ref) spec = defs[spec.$ref.split("/").pop()];
  const label = (strings.fields as Record<string, string[]>)[name];
  if (label) {
    name = t(label[0], label[1]);
    spec = { ...spec, description: t(spec.description ?? label[2], label[3]) };
  }

  if (spec.type === "array" && spec.items?.type === "string") {
    const items: string[] = Array.isArray(value) ? value : [];
    return (
      <details>
        <summary>
          {name} ({items.length})
        </summary>
        {items.map((item, i) => (
          <div className="worker" key={i}>
            <input
              aria-label={name + " " + (i + 1)}
              value={item}
              onChange={(e) =>
                set(items.map((x, j) => (i === j ? e.target.value : x)))
              }
            />
            <button
              type="button"
              onClick={() => set(items.filter((_, j) => i !== j))}
            >
              −
            </button>
          </div>
        ))}
        <div className="actions array-actions">
          <button type="button" onClick={() => set([...items, ""])}>
            {t("Add", "Добавить")}
          </button>
          {value !== undefined && (
            <button type="button" onClick={() => set(undefined)}>
              {t("Inherit", "По умолчанию")}
            </button>
          )}
        </div>
      </details>
    );
  }
  const choices = spec.enum ?? (spec.type === "boolean" ? [true, false] : null);
  if (choices)
    return (
      <label title={spec.description}>
        {name}
        <select
          value={value === undefined ? "" : JSON.stringify(value)}
          onChange={(e) =>
            set(e.target.value ? JSON.parse(e.target.value) : undefined)
          }
        >
          <option value="">{t("Inherit", "По умолчанию")}</option>
          {choices.map((v: any) => (
            <option key={String(v)} value={JSON.stringify(v)}>
              {v === true
                ? t("Enabled", "Включено")
                : v === false
                  ? t("Disabled", "Выключено")
                  : t(
                      String(v),
                      (strings.enums as Record<string, string>)[v] ?? String(v),
                    )}
            </option>
          ))}
        </select>
      </label>
    );
  if (["string", "number", "integer"].includes(spec.type))
    return (
      <label title={spec.description}>
        {name}
        <input
          type={spec.type === "string" ? "text" : "number"}
          step={spec.type === "integer" ? 1 : "any"}
          placeholder={t("Inherit", "По умолчанию")}
          value={value ?? ""}
          onChange={(e) =>
            set(
              e.target.value === ""
                ? undefined
                : spec.type === "string"
                  ? e.target.value
                  : Number(e.target.value),
            )
          }
        />
      </label>
    );
  if (spec.properties && spec.additionalProperties === false)
    return (
      <details>
        <summary>
          <ChevronRight size={14} />
          {name}
        </summary>
        <div className="nested">
          {Object.entries(spec.properties).map(([k, s]) => (
            <Field
              key={k}
              name={k}
              spec={s as Obj}
              value={value?.[k]}
              set={(v) => {
                const next = { ...value };
                if (v === undefined) delete next[k];
                else next[k] = v;
                set(Object.keys(next).length ? next : undefined);
              }}
            />
          ))}
        </div>
      </details>
    );
  return <JsonField label={name} value={value} onChange={set} />;
}
export function EntryEditor({
  title,
  name,
  entry,
  close,
  submit,
  children,
  existing = false,
}: {
  title: string;
  name: string;
  entry: Obj;
  close: () => void;
  submit: (key: string, data: Obj) => void;
  children?: (data: Obj, set: (d: Obj) => void) => ReactNode;
  existing?: boolean;
}) {
  const [key, setKey] = useState(name),
    [data, setData] = useState(entry),
    [error, setError] = useState("");
  const t = useT();
  return (
    <Dialog title={title} close={close} editor>
      <form
        className="entry-form"
        onSubmit={(e) => {
          e.preventDefault();
          try {
            if (!object(data)) throw Error("Expected object");
            submit(key.trim(), data);
            close();
          } catch (err) {
            setError(String(err));
          }
        }}
      >
        <div className="entry-fields">
          <label>
            ID
            <input
              autoFocus
              required
              pattern="[A-Za-z0-9][A-Za-z0-9._\-]*"
              disabled={existing}
              value={key}
              onChange={(e) => setKey(e.target.value)}
            />
          </label>
          {children?.(data, setData)}
          <details open={!children}>
            <summary>JSON</summary>
            <JsonField
              label={t("Configuration", "Конфигурация")}
              value={data}
              onChange={setData}
            />
          </details>
          <ErrorBox error={error} />
        </div>
        <footer>
          <button type="button" onClick={close}>
            {t("Cancel", "Отмена")}
          </button>
          <button className="primary">{t("Apply", "Применить")}</button>
        </footer>
      </form>
    </Dialog>
  );
}
