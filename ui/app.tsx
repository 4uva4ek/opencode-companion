import { version } from "../package.json";
import { SettingsPanel } from "./settings-panel";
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
import { load, save, decode, equal, type Obj, type Document } from "./store";
import { Locale, ErrorBox } from "./common";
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
    {
      key: "providers",
      name: t("Providers and models", "Провайдеры и модели"),
      short: t("Providers", "Провайдеры"),
      icon: Cable,
    },
    {
      key: "workspaces",
      name: t("Workspaces", "Рабочие пространства"),
      short: t("Workspaces", "Проекты"),
      icon: FolderOpen,
    },
    {
      key: "agents",
      name: t("Agents and teams", "Агенты и команды"),
      short: t("Agents", "Агенты"),
      icon: Users,
    },
    { key: "mcp", name: "MCP", icon: Blocks },
    { key: "settings", name: t("Settings", "Настройки"), icon: Settings2 },
  ];
  const [page, setPage] = useState("providers"),
    [latest, setDoc] = useState<Document>(),
    [drafts, setDrafts] = useState<
      Record<string, { base: Document; data: Obj }>
    >({}),
    [error, notify] = useState(""),
    [busy, setBusy] = useState(false),
    [updatesOpen, setUpdatesOpen] = useState(false),
    [collapsed, collapse] = useState(false);
  const draft = drafts[page],
    doc = draft?.base ?? latest,
    data = draft?.data ?? (latest ? decode(latest) : {});
  function update(next: Obj) {
    if (!doc) return;
    if (equal(next, decode(doc))) forgetDraft();
    else setDrafts((all) => ({ ...all, [page]: { base: doc, data: next } }));
  }
  function forgetDraft() {
    setDrafts((all) => {
      const next = { ...all };
      delete next[page];
      return next;
    });
  }
  const dirty = !!doc && !equal(data, decode(doc));
  async function reload() {
    setBusy(true);
    try {
      const next = await load();
      decode(next);
      forgetDraft();
      setDoc(next);
      notify("");
    } catch (e) {
      notify(String(e));
    } finally {
      setBusy(false);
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
      forgetDraft();
      notify("");
    } catch (e) {
      notify(String(e));
    } finally {
      setBusy(false);
    }
  }
  async function replaceConfig(name?: string) {
    if (
      !(await confirmAction(
        name
          ? t(
              "Restore this backup and discard all drafts? The current file will be backed up.",
              "Восстановить копию и отменить все черновики? Текущий файл сохранится в резервной копии.",
            ) +
              "\n" +
              name
          : t(
              "Reset the entire OpenCode configuration and discard all drafts? A backup will be kept.",
              "Сбросить конфигурацию OpenCode и все черновики? Текущий файл будет сохранён в резервной копии.",
            ),
      ))
    )
      return;
    setBusy(true);
    try {
      const current = latest ?? (await load());
      const copy = name
        ? await invoke<Document>("backup", { name })
        : undefined;
      if (copy) decode(copy);
      const result = await invoke<Document>("save_document", {
        kind: "config",
        expectedPath: current.path,
        original: current.text,
        text: copy?.text ?? "{}\n",
      });
      setDoc(result);
      setDrafts({});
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
            {tabs.map(({ key, name, short, icon: Icon }) => (
              <button
                key={key}
                title={name}
                aria-current={page === key ? "page" : undefined}
                disabled={busy}
                onClick={() => setPage(key)}
              >
                <Icon size={17} />
                <span>{short ?? name}</span>
                {drafts[key] && (
                  <i
                    className="draft-dot"
                    title={t("Unsaved changes", "Есть изменения")}
                  />
                )}
              </button>
            ))}
          </nav>
          <div className="asidefoot">
            <button
              title={t("Check for updates", "Проверить обновления")}
              onClick={() => setUpdatesOpen(true)}
            >
              <Download size={15} />
              <span>v{version}</span>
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
            <button
              aria-label={t("Sidebar", "Боковое меню")}
              onClick={() => collapse(!collapsed)}
            >
              <PanelLeft size={16} />
            </button>
            <span>Companion</span>
            <ChevronRight size={13} />
            <strong>{tabs.find((x) => x.key === page)?.name}</strong>
          </div>
          <section>
            <header>
              <h1>{tabs.find((x) => x.key === page)?.name}</h1>
              {page !== "workspaces" && (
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
              )}
            </header>
            <ErrorBox error={error} />
            <fieldset
              disabled={
                busy || (!doc && page !== "settings" && page !== "workspaces")
              }
              className="body"
            >
              {page === "providers" && <Providers {...props} />}
              {page === "agents" && <Agents {...props} />}
              {page === "mcp" && <Mcp {...props} />}
              {page === "workspaces" && <Workspaces notify={notify} />}
              {page === "settings" && (
                <SettingsPanel
                  data={data}
                  update={update}
                  replace={replaceConfig}
                  unavailable={!doc}
                />
              )}
            </fieldset>
          </section>
          <div className="status">
            <i className={dirty ? "changed" : ""} />
            {page === "workspaces"
              ? t("Changes apply immediately", "Изменения применяются сразу")
              : dirty
                ? t("Unsaved changes", "Есть изменения")
                : t("Configuration", "Конфигурация")}
            {page !== "workspaces" && (
              <code title={doc?.path}>{doc?.path}</code>
            )}
          </div>
        </main>
      </div>
      {updatesOpen && <Updates close={() => setUpdatesOpen(false)} />}
    </Locale.Provider>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
