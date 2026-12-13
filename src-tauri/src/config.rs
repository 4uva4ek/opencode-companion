use serde::Serialize;
use std::{
    env, fs,
    io::{ErrorKind, Write},
    path::{Path, PathBuf},
    sync::Mutex,
    time::{SystemTime, UNIX_EPOCH},
};
use tempfile::NamedTempFile;
pub type Result<T> = std::result::Result<T, String>;
pub fn msg(e: impl std::fmt::Display) -> String {
    e.to_string()
}
pub fn home() -> Result<PathBuf> {
    dirs::home_dir().ok_or_else(|| "Home directory unavailable".into())
}
pub fn directory() -> Result<PathBuf> {
    if let Some(path) = env::var_os("OPENCODE_CONFIG_DIR") {
        return Ok(path.into());
    }
    Ok(env::var_os("XDG_CONFIG_HOME")
        .map(PathBuf::from)
        .unwrap_or(home()?.join(".config"))
        .join("opencode"))
}
fn path(kind: &str) -> Result<PathBuf> {
    let dir = directory()?;
    match kind {
        "config" => {
            let commented = dir.join("opencode.jsonc");
            Ok(if commented.is_file() {
                commented
            } else {
                dir.join("opencode.json")
            })
        }
        "presets" => Ok(env::var_os("OPENCODE_MODEL_SYNC_PRESETS")
            .map(PathBuf::from)
            .unwrap_or(dir.join("model-sync-presets.json"))),
        "excluded" => Ok(env::var_os("OPENCODE_MODEL_SYNC_STATE")
            .map(PathBuf::from)
            .unwrap_or(dir.join("model-sync-workspaces.json"))),
        _ => Err("Unknown document".into()),
    }
}
#[derive(Serialize)]
pub struct Document {
    path: PathBuf,
    text: Option<String>,
}
fn read(path: &Path) -> Result<Option<String>> {
    match fs::read_to_string(path) {
        Ok(s) => Ok(Some(s)),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(None),
        Err(e) => Err(msg(e)),
    }
}
#[tauri::command]
pub fn document(kind: String) -> Result<Document> {
    let path = path(&kind)?;
    Ok(Document {
        text: read(&path)?,
        path,
    })
}
pub fn stamp() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos()
}
fn replace(path: &Path, original: Option<&str>, text: &str) -> Result<()> {
    if read(path)?.as_deref() != original {
        return Err("File changed on disk. Reload and retry.".into());
    }
    let dir = path.parent().ok_or("Missing directory")?;
    fs::create_dir_all(dir).map_err(msg)?;
    let mut next = NamedTempFile::new_in(dir).map_err(msg)?;
    next.write_all(text.as_bytes()).map_err(msg)?;
    next.as_file().sync_all().map_err(msg)?;
    if let Some(old) = original {
        let mut backup = NamedTempFile::new_in(dir).map_err(msg)?;
        backup.write_all(old.as_bytes()).map_err(msg)?;
        backup
            .persist_noclobber(path.with_file_name(format!(
                "{}.bak-model-sync-{}",
                path.file_name().unwrap().to_string_lossy(),
                stamp()
            )))
            .map_err(msg)?;
    }
    if read(path)?.as_deref() != original {
        return Err("File changed on disk. Reload and retry.".into());
    }
    next.persist(path).map_err(msg)?;
    Ok(())
}
static SAVE: Mutex<()> = Mutex::new(());

#[derive(Serialize)]
pub struct Backup {
    name: String,
    modified: u64,
}

fn backup_name(config: &Path, name: &str) -> bool {
    let Some(base) = config.file_name().and_then(|s| s.to_str()) else {
        return false;
    };
    name.strip_prefix(&format!("{base}.bak-model-sync-"))
        .is_some_and(|stamp| {
            !stamp.is_empty() && stamp.bytes().all(|b| b.is_ascii_digit() || b == b'-')
        })
}

#[tauri::command]
pub fn backups() -> Result<Vec<Backup>> {
    let config = path("config")?;
    let mut copies = vec![];
    let entries = match fs::read_dir(config.parent().ok_or("Missing directory")?) {
        Ok(entries) => entries,
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(copies),
        Err(e) => return Err(msg(e)),
    };
    for entry in entries {
        let entry = entry.map_err(msg)?;
        let name = entry.file_name().to_string_lossy().into_owned();
        if backup_name(&config, &name) && entry.file_type().map_err(msg)?.is_file() {
            let modified = entry
                .metadata()
                .and_then(|m| m.modified())
                .map_err(msg)?
                .duration_since(UNIX_EPOCH)
                .unwrap_or_default()
                .as_millis() as u64;
            copies.push(Backup { name, modified });
        }
    }
    copies.sort_by_key(|b| std::cmp::Reverse(b.modified));
    Ok(copies)
}

fn read_backup(config: &Path, name: &str) -> Result<Document> {
    if !backup_name(config, name) {
        return Err("Invalid backup name".into());
    }
    let path = config.with_file_name(name);
    if !path.symlink_metadata().map_err(msg)?.is_file() {
        return Err("Expected a regular backup file".into());
    }
    Ok(Document {
        text: Some(fs::read_to_string(&path).map_err(msg)?),
        path,
    })
}

#[tauri::command]
pub fn backup(name: String) -> Result<Document> {
    read_backup(&path("config")?, &name)
}
#[tauri::command]
pub fn save_document(
    kind: String,
    expected_path: PathBuf,
    original: Option<String>,
    text: String,
) -> Result<Document> {
    let _guard = SAVE.lock().map_err(msg)?;
    let path = path(&kind)?;
    if path != expected_path {
        return Err("Active config path changed".into());
    }
    replace(&path, original.as_deref(), &text)?;
    Ok(Document {
        path,
        text: Some(text),
    })
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn restore_only_matching_files_and_keep_rollback_copy() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("opencode.jsonc");
        let name = "opencode.jsonc.bak-model-sync-20260101-120000";
        fs::write(dir.path().join(name), "// old\n{}").unwrap();
        assert!(read_backup(&path, "../opencode.json").is_err());
        assert!(read_backup(&path, "opencode.json.bak-model-sync-123").is_err());
        #[cfg(unix)]
        {
            let link = "opencode.jsonc.bak-model-sync-42";
            std::os::unix::fs::symlink(name, dir.path().join(link)).unwrap();
            assert!(read_backup(&path, link).is_err());
        }
        let text = read_backup(&path, name).unwrap().text.unwrap();
        fs::write(&path, "broken").unwrap();
        replace(&path, Some("broken"), &text).unwrap();
        assert_eq!(read(&path).unwrap().unwrap(), "// old\n{}");
        assert!(fs::read_dir(dir.path())
            .unwrap()
            .flatten()
            .any(|f| read(&f.path()).unwrap().as_deref() == Some("broken")));
    }
    #[test]
    fn concurrent_change_keeps_original_and_backup() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("opencode.jsonc");
        replace(&path, None, "{}").unwrap();
        replace(&path, Some("{}"), "// keep\n{}").unwrap();
        assert!(replace(&path, Some("{}"), "lost").is_err());
        assert_eq!(fs::read_to_string(&path).unwrap(), "// keep\n{}");
        let backup = fs::read_dir(dir.path())
            .unwrap()
            .flatten()
            .find(|f| f.path() != path)
            .unwrap();
        assert_eq!(fs::read_to_string(backup.path()).unwrap(), "{}");
    }
}

#[tauri::command]
pub fn previous_language() -> Option<String> {
    #[cfg(target_os = "macos")]
    let value = {
        let output = std::process::Command::new("/usr/bin/defaults")
            .args([
                "read",
                "com.opencode-model-sync.opencode-model-sync",
                "language",
            ])
            .output()
            .ok()?;
        String::from_utf8_lossy(&output.stdout).trim().to_owned()
    };
    #[cfg(target_os = "windows")]
    let value = {
        let output = std::process::Command::new("reg")
            .args([
                "query",
                r"HKCU\Software\opencode-model-sync\opencode-model-sync",
                "/v",
                "language",
            ])
            .output()
            .ok()?;
        String::from_utf8_lossy(&output.stdout)
            .split_whitespace()
            .last()?
            .to_owned()
    };
    #[cfg(target_os = "linux")]
    let value = {
        let path = dirs::config_dir()?.join("opencode-model-sync/opencode-model-sync.conf");
        fs::read_to_string(path)
            .ok()?
            .lines()
            .find_map(|line| line.strip_prefix("language="))?
            .trim()
            .to_owned()
    };
    matches!(value.as_str(), "en" | "ru").then_some(value)
}
