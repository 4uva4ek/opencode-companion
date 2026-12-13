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
fn compatible(name: &str, platform: &str, arch: &str) -> bool {
    let ext = match platform {
        "macos" => ".dmg",
        "windows" => ".exe",
        "linux" => ".AppImage",
        _ => return false,
    };
    if name.contains(['/', '\\', ':']) || name.starts_with('.') {
        return false;
    }
    let Some(stem) = name.strip_suffix(ext) else {
        return false;
    };
    let stem = stem.to_ascii_lowercase().replace("x86_64", "x64");
    stem.split(|c: char| !c.is_ascii_alphanumeric()).any(|token| match arch {
        "aarch64" => matches!(token,"arm64"|"aarch64"),
        "x86_64" => matches!(token,"x64"|"amd64"),
        _ => token == arch,
    } || (platform == "macos" && token == "universal"))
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
    let selected = release["assets"].as_array().and_then(|assets| {
        assets.iter().find(|a| {
            let name = a["name"].as_str().unwrap_or("");
            compatible(name, std::env::consts::OS, std::env::consts::ARCH)
                && a["digest"]
                    .as_str()
                    .and_then(|s| s.strip_prefix("sha256:"))
                    .is_some_and(|s| s.len() == 64 && s.bytes().all(|b| b.is_ascii_hexdigit()))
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
    if !format!(
        "sha256:{}",
        hash.finalize()
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect::<String>()
    )
    .eq_ignore_ascii_case(asset["digest"].as_str().unwrap_or(""))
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
    fn package_selection_matches_platform_and_whole_architecture() {
        assert!(compatible("Companion_1.0.1_arm64.dmg", "macos", "aarch64"));
        assert!(compatible(
            "Companion_1.0.1_universal.dmg",
            "macos",
            "x86_64"
        ));
        assert!(compatible(
            "Companion_1.0.1_x64-setup.exe",
            "windows",
            "x86_64"
        ));
        assert!(compatible(
            "Companion_1.0.1_x86_64.AppImage",
            "linux",
            "x86_64"
        ));
        assert!(compatible(
            "Companion_1.0.1_amd64.AppImage",
            "linux",
            "x86_64"
        ));
        assert!(!compatible(
            "Companion_1.0.1_x86_64.AppImage",
            "linux",
            "x86"
        ));
        assert!(!compatible("Companion_notx64.exe", "windows", "x86_64"));
        assert!(!compatible("../Companion_x64.exe", "windows", "x86_64"));
        assert!(!compatible("Companion_arm64.dmg", "windows", "aarch64"));
    }
    #[test]
    fn only_a_new_stable_version_can_be_installed() {
        let current = Version::parse(env!("CARGO_PKG_VERSION")).unwrap();
        let next = format!("v{}.{}.{}", current.major, current.minor, current.patch + 1);
        let prerelease = format!("{next}-beta.1");
        for (tag, available) in [
            ("v0.8.1", false),
            (env!("CARGO_PKG_VERSION"), false),
            (prerelease.as_str(), false),
            (next.as_str(), true),
        ] {
            let release = json!({"tag_name":tag,"assets":[]});
            let (info, asset) = asset(&release).unwrap();
            assert_eq!(info.available, available);
            assert!(asset.is_none());
        }
    }
}
