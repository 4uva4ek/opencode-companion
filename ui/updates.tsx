import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Dialog, useT, ErrorBox } from "./common";
export function Updates({ close }: { close: () => void }) {
  const t = useT(),
    [release, setRelease] = useState<{
      tag: string;
      available: boolean;
      installer: string | null;
    }>(),
    [error, fail] = useState(""),
    [busy, wait] = useState(false),
    [done, finish] = useState(false);
  useEffect(() => {
    invoke<typeof release>("release")
      .then(setRelease)
      .catch((e) => fail(String(e)));
  }, []);
  async function install() {
    wait(true);
    try {
      await invoke("install_update", { tag: release?.tag });
      finish(true);
    } catch (e) {
      fail(String(e));
    } finally {
      wait(false);
    }
  }
  return (
    <Dialog title={t("Updates", "Обновления")} close={close}>
      <ErrorBox error={error} />
      {release ? (
        <>
          <p>
            {release.tag} ·{" "}
            {release.available
              ? t("Update available", "Доступно обновление")
              : t("Up to date", "Установлена актуальная версия")}
          </p>
          {release.available &&
            (release.installer ? (
              <button disabled={busy || done} onClick={install}>
                {done
                  ? t("Installer ready", "Установщик готов")
                  : busy
                    ? t("Downloading…", "Загрузка…")
                    : t("Download and install", "Скачать и установить")}{" "}
                · {release.installer}
              </button>
            ) : (
              <p>
                {t(
                  "No compatible installer in this release",
                  "В релизе нет совместимого установщика",
                )}
              </p>
            ))}
        </>
      ) : (
        !error && <p>{t("Checking…", "Проверка…")}</p>
      )}
    </Dialog>
  );
}
