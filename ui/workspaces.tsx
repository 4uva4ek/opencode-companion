import { confirmAction, askText } from "./question";
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { FolderOpen, RefreshCw, FolderGit2 } from "lucide-react";
import { load, save, decode, type Document, type Obj } from "./store";
import { Empty, Add, useT } from "./common";
export function Workspaces({ notify }: { notify: (e: string) => void }) {
  const t = useT(),
    [rows, setRows] = useState<Obj[]>([]),
    [doc, setDoc] = useState<Document>(),
    [hidden, showHidden] = useState(false),
    [archive, showArchive] = useState(false),
    [failed, setFailed] = useState(false),
    [busy, setBusy] = useState(true);
  async function refresh() {
    setBusy(true);
    try {
      const [r, d] = await Promise.all([
        invoke<Obj[]>("workspaces"),
        load("excluded"),
      ]);
      const excluded = decode(d).excluded;
      if (
        excluded !== undefined &&
        (!Array.isArray(excluded) ||
          excluded.some((x) => typeof x !== "string"))
      )
        throw Error(
          t("Invalid exclusions file", "Неверный формат файла исключений"),
        );
      setRows(r);
      setDoc(d);
      setFailed(false);
      notify("");
    } catch (e) {
      setFailed(true);
      notify(String(e));
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    void refresh();
  }, []);
  const excluded: string[] = doc ? (decode(doc).excluded ?? []) : [];
  const norm = (s: string) => {
    const p = s.replaceAll("\\", "/").replace(/\/+$/, "");
    return navigator.userAgent.includes("Windows") ? p.toLowerCase() : p;
  };
  async function exclude(path: string) {
    if (!doc) return;
    const k = norm(path);
    try {
      setDoc(
        await save("excluded", doc, {
          ...decode(doc),
          excluded: excluded.includes(k)
            ? excluded.filter((x) => x !== k)
            : [...excluded, k],
        }),
      );
    } catch (e) {
      notify(String(e));
    }
  }
  async function change(action: string, r: Obj, force = false) {
    if (
      !["add", "open"].includes(action) &&
      !force &&
      !(await confirmAction(
        (
          {
            archive: t("Archive", "Архивировать"),
            restore: t("Restore", "Восстановить"),
            remove: t("Remove worktree", "Удалить рабочее дерево"),
          } as Record<string, string>
        )[action] +
          " · " +
          r.path +
          "?",
      ))
    )
      return;
    try {
      await invoke("change_workspace", {
        action,
        id: r.id ?? "",
        path: r.path,
        force,
      });
      await refresh();
    } catch (e) {
      if (
        !force &&
        action === "remove" &&
        String(e).includes("forceRequired") &&
        (await confirmAction(
          t("Discard uncommitted changes?", "Удалить несохранённые изменения?"),
        ))
      )
        return void change(action, r, true);
      notify(String(e));
    }
  }
  const visible = rows.filter(
    (r) =>
      (archive || !r.archived) && (hidden || !excluded.includes(norm(r.path))),
  );
  return (
    <>
      <div className="subhead">
        <span>
          {t("Folders", "Папки")} · {rows.length}
        </span>
        <div className="actions">
          <button
            title={t("Refresh workspaces", "Обновить проекты")}
            disabled={busy}
            onClick={refresh}
          >
            <RefreshCw size={14} />
          </button>
          <Add
            onClick={async () => {
              const path = await askText(
                t("Absolute folder path", "Полный путь к папке"),
              );
              if (path) void change("add", { path });
            }}
          >
            {t("Folder", "Папка")}
          </Add>
        </div>
      </div>
      <div className="actions">
        <label className="check">
          <input
            type="checkbox"
            checked={hidden}
            onChange={(e) => showHidden(e.target.checked)}
          />
          {t("Show excluded", "Исключённые")}
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={archive}
            onChange={(e) => showArchive(e.target.checked)}
          />
          {t("Show archived", "Архив")}
        </label>
      </div>
      {visible.map((r) => (
        <div className="row" key={r.path}>
          {r.tree ? <FolderGit2 size={17} /> : <FolderOpen size={17} />}
          <div className="grow">
            <b>{r.path.split(/[\\/]/).at(-1)}</b>
            <code>{r.path}</code>
            <small>
              {t("Sessions", "Сессии")} · {r.sessions} ·{" "}
              {r.exists
                ? t("On disk", "На диске")
                : t("Missing folder", "Папка отсутствует")}
              {r.active ? " · " + new Date(r.active).toLocaleDateString() : ""}
            </small>
          </div>
          <button disabled={!r.exists} onClick={() => change("open", r)}>
            {t("Open", "Открыть")}
          </button>
          <button onClick={() => exclude(r.path)}>
            {excluded.includes(norm(r.path))
              ? t("Include", "Вернуть")
              : t("Exclude", "Исключить")}
          </button>
          <button
            disabled={r.can_remove === false}
            title={
              r.can_remove === false
                ? t(
                    "Archiving requires a compatible local OpenCode database",
                    "Для архивации нужна совместимая локальная база OpenCode",
                  )
                : undefined
            }
            onClick={() =>
              change(r.tree ? "remove" : r.archived ? "restore" : "archive", r)
            }
          >
            {r.tree
              ? t("Remove", "Удалить")
              : r.archived
                ? t("Restore", "Восстановить")
                : t("Archive", "В архив")}
          </button>
        </div>
      ))}
      {!visible.length && (
        <Empty icon={<FolderOpen size={30} />}>
          {busy
            ? t("Loading workspaces…", "Загрузка…")
            : failed
              ? t("Could not load workspaces", "Не удалось загрузить проекты")
              : t("No workspaces to show", "Нет рабочих пространств")}
        </Empty>
      )}
    </>
  );
}
