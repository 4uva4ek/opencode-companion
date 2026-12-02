use crate::{
    config::{msg, Result},
    models::{client, fetch},
};
use semver::Version;
use serde::Serialize;
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{io::Write, path::PathBuf, time::Duration};
const REPOSITORY: &str = "https://github.com/4uva4ek/opencode-companion/releases/download/";
#[derive(Serialize)]
pub struct Update {
    tag: String,
    available: bool,
    installer: Option<String>,
}
async fn latest() -> Result<Value> {
    fetch(
        client(20)?.get("https://api.github.com/repos/4uva4ek/opencode-companion/releases/latest"),
    )
    .await
}
fn asset(release: &Value) -> Result<(Update, Option<&Value>)> {
    let tag = release["tag_name"]
        .as_str()
        .ok_or("Missing release version")?;
    let version = Version::parse(tag.trim_start_matches('v')).map_err(msg)?;
    let available = version > Version::parse(env!("CARGO_PKG_VERSION")).map_err(msg)?
        && version.pre.is_empty()
        && release["prerelease"] != true
        && release["draft"] != true;
    let arch = match std::env::consts::ARCH {
        "aarch64" => "aarch64",
        "x86_64" => "x64",
        x => x,
    };
    let ext = match std::env::consts::OS {
        "macos" => ".dmg",
        "windows" => ".exe",
        "linux" => ".AppImage",
        _ => "",
    };
    let selected = release["assets"].as_array().and_then(|assets| {
        assets.iter().find(|a| {
            let name = a["name"].as_str().unwrap_or("");
            let matching = name.contains(arch)
                || (arch == "x64" && (name.contains("amd64") || name.contains("x86_64")));
            !ext.is_empty()
                && name.ends_with(ext)
                && matching
                && a["digest"]
                    .as_str()
                    .is_some_and(|s| s.starts_with("sha256:"))
        })
    });
    Ok((
        Update {
            tag: tag.to_owned(),
            available,
            installer: selected.and_then(|a| a["name"].as_str()).map(str::to_owned),
        },
        selected,
    ))
}
#[tauri::command]
pub async fn release() -> Result<Update> {
    Ok(asset(&latest().await?)?.0)
}
#[tauri::command]
pub async fn install_update(tag: String) -> Result<()> {
    let release = latest().await?;
    let (info, asset) = asset(&release)?;
    if !info.available || info.tag != tag {
        return Err("Release changed. Check again.".into());
    }
    let asset = asset.ok_or("Compatible installer unavailable")?;
    let name = info.installer.ok_or("Missing installer")?;
    if name.contains(['/', '\\']) || name.starts_with('.') {
        return Err("Invalid installer name".into());
    }
    let url = asset["browser_download_url"]
        .as_str()
        .filter(|s| s.starts_with(REPOSITORY))
        .ok_or("Invalid release URL")?;
    let http = reqwest::Client::builder()
        .https_only(true)
        .timeout(Duration::from_secs(180))
        .build()
        .map_err(msg)?;
    let mut res = http
        .get(url)
        .send()
        .await
        .map_err(msg)?
        .error_for_status()
        .map_err(msg)?;
    let directory = dirs::cache_dir()
        .ok_or("Missing cache directory")?
        .join("opencode-companion/updates");
    std::fs::create_dir_all(&directory).map_err(msg)?;
    let mut file = tempfile::NamedTempFile::new_in(&directory).map_err(msg)?;
    let mut hash = Sha256::new();
    let mut size = 0;
    while let Some(chunk) = res.chunk().await.map_err(msg)? {
        size += chunk.len();
        if size > 512 * 1024 * 1024 {
            return Err("Installer too large".into());
        }
        file.write_all(&chunk).map_err(msg)?;
        hash.update(&chunk)
    }
    if format!(
        "sha256:{}",
        hash.finalize()
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect::<String>()
    ) != asset["digest"].as_str().unwrap_or("")
    {
        return Err("Installer checksum mismatch".into());
    }
    let path = directory.join(name);
    file.persist(&path).map_err(msg)?;
    launch(path)
}
fn launch(path: PathBuf) -> Result<()> {
    #[cfg(target_os = "macos")]
    let command = {
        let mut cmd = std::process::Command::new("open");
        cmd.arg(path);
        cmd
    };
    #[cfg(target_os = "windows")]
    let command = std::process::Command::new(path);
    #[cfg(target_os = "linux")]
    {
        use std::os::unix::fs::PermissionsExt;
        let running = std::env::var_os("APPIMAGE")
            .map(PathBuf::from)
            .ok_or("Install the downloaded AppImage from the updates cache")?;
        let parent = running.parent().ok_or("Missing installation directory")?;
        let staged = tempfile::NamedTempFile::new_in(parent).map_err(msg)?;
        std::fs::copy(&path, staged.path()).map_err(msg)?;
        std::fs::set_permissions(staged.path(), std::fs::Permissions::from_mode(0o755))
            .map_err(msg)?;
        std::fs::copy(&running, running.with_extension("AppImage.bak")).map_err(msg)?;
        staged.persist(&running).map_err(msg)?;
        return Ok(());
    }
    #[cfg(any(target_os = "macos", target_os = "windows"))]
    {
        let mut command = command;
        command.spawn().map_err(msg)?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn only_a_new_stable_version_can_be_installed() {
        for (tag, available) in [
            ("v0.8.1", false),
            ("v1.0.0", false),
            ("v1.1.0-beta.1", false),
            ("v1.0.1", false),
            ("v1.0.2", true),
        ] {
            let release = json!({"tag_name":tag,"assets":[]});
            let (info, asset) = asset(&release).unwrap();
            assert_eq!(info.available, available);
            assert!(asset.is_none());
        }
    }
}
