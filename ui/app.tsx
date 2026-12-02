import { confirmAction } from "./question";
import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { invoke } from "@tauri-apps/api/core";
import { Updates } from "./updates";
import {
  Cable,
  FolderOpen,
  Users,
  Blocks,
  Settings2,
  RefreshCw,
  Save,
  PanelLeft,
  ChevronRight,
  Download,
} from "lucide-react";
import {
  load,
  save,
  decode,
  equal,
  sections,
  cloneEdit,
  type Obj,
  type Document,
} from "./store";
import { Locale, Field, ErrorBox, Dialog } from "./common";
import { Providers } from "./providers";
import { Agents, Mcp } from "./integrations";
import { Workspaces } from "./workspaces";
import "./style.css";
export type PageProps = {
  data: Obj;
  update: (d: Obj) => void;
  notify: (s: string) => void;
};
function App() {
  const [lang, setLang] = useState(
    localStorage.getItem("language") ??
      (navigator.language.startsWith("ru") ? "ru" : "en"),
  );
  const t = (a: string, b: string) => (lang === "ru" ? b : a);
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  const tabs = [
    { key: "providers", name: t("Providers", "Провайдеры"), icon: Cable },
    {
      key: "workspaces",
      name: t("Workspaces", "Рабочие пространства"),
      icon: FolderOpen,
    },
    {
      key: "agents",
      name: t("Agents and teams", "Агенты и команды"),
      icon: Users,
    },
    { key: "mcp", name: "MCP", icon: Blocks },
    { key: "settings", name: t("Settings", "Настройки"), icon: Settings2 },
  ];
  const [page, setPage] = useState("providers"),
    [doc, setDoc] = useState<Document>(),
    [data, update] = useState<Obj>({}),
    [error, notify] = useState(""),
    [busy, setBusy] = useState(false),
    [search, filter] = useState(""),
    [version, setVersion] = useState(""),
    [collapsed, collapse] = useState(false);
  const dirty = !!doc && !equal(data, decode(doc));
  async function reload() {
    try {
      const next = await load();
      const d = decode(next);
      update(d);
      setDoc(next);
      notify("");
    } catch (e) {
      notify(String(e));
    }
  }
  useEffect(() => {
    void reload();
    if (!localStorage.getItem("language"))
      invoke<string | null>("previous_language")
        .then((l) => {
          if (l && !localStorage.getItem("language")) setLang(l);
        })
        .catch(() => {});
  }, []);
  async function persist() {
    if (!doc) return;
    const invalid =
      document.querySelector<HTMLInputElement>(".settings :invalid");
    if (invalid) {
      invalid.reportValidity();
      return;
    }
    setBusy(true);
    try {
      const result = await save("config", doc, data);
      setDoc(result);
      update(decode(result));
      notify("");
    } catch (e) {
      notify(String(e));
    } finally {
      setBusy(false);
    }
  }
  const props = { data, update, notify };
  return (
    <Locale.Provider value={t}>
      <div className={"shell " + (collapsed ? "compact" : "")}>
        <aside>
          <div className="brand">
            <span className="mark" /> <b>opencode</b>
          </div>
          <div className="companion">Companion</div>
          <nav>
            {tabs.map(({ key, name, icon: Icon }) => (
              <button
                key={key}
                title={name}
                aria-current={page === key ? "page" : undefined}
                onClick={() => setPage(key)}
              >
                <Icon size={17} />
                <span>{name}</span>
              </button>
            ))}
          </nav>
          <div className="asidefoot">
            <button
              title={t("Check for updates", "Проверить обновления")}
              onClick={() => setVersion("open")}
            >
              <Download size={15} />
              <span>v0.8.1</span>
            </button>
            <button
              onClick={() => {
                const l = lang === "ru" ? "en" : "ru";
                localStorage.setItem("language", l);
                setLang(l);
              }}
            >
              {lang.toUpperCase()}
            </button>
          </div>
        </aside>
        <main>
          <div className="bar">
            <button aria-label="Sidebar" onClick={() => collapse(!collapsed)}>
              <PanelLeft size={16} />
            </button>
            <span>Companion</span>
            <ChevronRight size={13} />
            <strong>{tabs.find((x) => x.key === page)?.name}</strong>
          </div>
          <section>
            <header>
              <h1>{tabs.find((x) => x.key === page)?.name}</h1>
              <div className="actions">
                <button
                  title={t("Reload configuration", "Перечитать конфигурацию")}
                  disabled={busy}
                  onClick={async () => {
                    if (
                      !dirty ||
                      (await confirmAction(
                        t(
                          "Discard draft changes?",
                          "Сбросить изменения черновика?",
                        ),
                      ))
                    )
                      void reload();
                  }}
                >
                  <RefreshCw size={15} />
                </button>
                <button
                  className="primary"
                  disabled={!dirty || busy}
                  onClick={persist}
                >
                  <Save size={14} />
                  {t("Save", "Сохранить")}
                </button>
              </div>
            </header>
            <ErrorBox error={error} />
            <fieldset disabled={busy || !doc} className="body">
              {page === "providers" && <Providers {...props} />}
              {page === "agents" && <Agents {...props} />}
              {page === "mcp" && <Mcp {...props} />}
              {page === "workspaces" && <Workspaces notify={notify} />}
              {page === "settings" && (
                <>
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => filter(e.target.value)}
                    placeholder={t("Search settings…", "Поиск настроек…")}
                  />
                  <div className="settings">
                    {Object.entries(sections)
                      .filter(([k, s]) =>
                        (k + " " + JSON.stringify(s))
                          .toLowerCase()
                          .includes(search.toLowerCase()),
                      )
                      .map(([k, s]) => (
                        <Field
                          key={k}
                          name={k}
                          spec={s}
                          value={data[k]}
                          set={(v) => update(cloneEdit(data, [k], v))}
                        />
                      ))}
                  </div>
                </>
              )}
            </fieldset>
          </section>
          <div className="status">
            <i className={dirty ? "changed" : ""} />
            {dirty
              ? t("Unsaved changes", "Есть изменения")
              : t("Configuration", "Конфигурация")}
            <code title={doc?.path}>{doc?.path}</code>
          </div>
        </main>
      </div>
      {version && <Updates close={() => setVersion("")} />}
    </Locale.Provider>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
