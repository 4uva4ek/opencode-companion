use crate::config::{home, msg, stamp, Result};
use rusqlite::{Connection, OpenFlags};
use serde_json::{json, Value};
use std::{
    collections::{BTreeMap, BTreeSet},
    env,
    path::{Path, PathBuf},
    time::Duration,
};

pub async fn cli(args: &[&str]) -> Result<String> {
    let mut candidates = Vec::new();
    if let Some(p) = env::var_os("OPENCODE_CLI") {
        candidates.push(PathBuf::from(p))
    } else {
        let names = if cfg!(windows) {
            ["opencode.exe", "opencode-cli.exe"]
        } else {
            ["opencode", "opencode-cli"]
        };
        candidates.extend(names.map(PathBuf::from));
        let root = home()?;
        let mut folders = [
            ".opencode/bin",
            ".local/bin",
            ".bun/bin",
            ".npm-global/bin",
            "scoop/shims",
            "Applications/OpenCode.app/Contents/Resources",
        ]
        .map(|s| root.join(s))
        .to_vec();
        folders.extend(
            [
                "/opt/homebrew/bin",
                "/usr/local/bin",
                "/Applications/OpenCode.app/Contents/Resources",
                "/opt/OpenCode/resources",
                "/usr/lib/opencode/resources",
            ]
            .map(PathBuf::from),
        );
        for key in ["PROGRAMFILES", "LOCALAPPDATA"] {
            if let Some(dir) = env::var_os(key) {
                let root = PathBuf::from(dir);
                let root = if key == "LOCALAPPDATA" {
                    root.join("Programs")
                } else {
                    root
                };
                for app in ["OpenCode", "@opencodedesktop"] {
                    folders.push(root.join(app).join("resources"))
                }
            }
        }
        for dir in folders {
            candidates.extend(
                names
                    .map(|n| dir.join(n))
                    .into_iter()
                    .filter(|p| p.is_file()),
            )
        }
    }
    for p in candidates {
        let mut cmd = tokio::process::Command::new(p);
        cmd.args(args).kill_on_drop(true);
        #[cfg(windows)]
        cmd.creation_flags(0x08000000);
        match tokio::time::timeout(Duration::from_secs(90), cmd.output())
            .await
            .map_err(msg)?
        {
            Ok(out) if out.status.success() => {
                return Ok(String::from_utf8_lossy(&out.stdout).into_owned())
            }
            Ok(out) => {
                let text = if out.stdout.starts_with(b"{") {
                    &out.stdout
                } else {
                    &out.stderr
                };
                return Err(String::from_utf8_lossy(text).into_owned());
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => continue,
            Err(e) => return Err(msg(e)),
        }
    }
    Err("OpenCode CLI unavailable".into())
}
async fn api(args: &[&str]) -> Result<Value> {
    let s = cli(args).await?;
    if s.trim().is_empty() {
        return Ok(Value::Null);
    }
    let v: Value = serde_json::from_str(&s).map_err(msg)?;
    if v.get("_tag").is_some() {
        return Err(v.to_string());
    }
    Ok(v)
}
fn database() -> Result<PathBuf> {
    let mut paths = Vec::new();
    if let Some(p) = env::var_os("OPENCODE_STORAGE") {
        paths.push(PathBuf::from(p).join("opencode.db"))
    }
    paths.push(
        env::var_os("XDG_DATA_HOME")
            .map(PathBuf::from)
            .unwrap_or(home()?.join(".local/share"))
            .join("opencode/opencode.db"),
    );
    paths.push(home()?.join("Library/Application Support/opencode/opencode.db"));
    for k in ["APPDATA", "LOCALAPPDATA"] {
        if let Some(p) = env::var_os(k) {
            paths.push(PathBuf::from(p).join("opencode/opencode.db"))
        }
    }
    paths
        .into_iter()
        .find(|p| p.is_file())
        .ok_or("OpenCode database unavailable".into())
}
fn columns(c: &Connection, table: &str) -> rusqlite::Result<BTreeSet<String>> {
    c.prepare(&format!("pragma table_info({table})"))?
        .query_map([], |r| r.get(1))?
        .collect()
}
fn row(id: &str, path: &str, tree: bool, archived: bool, active: i64) -> Value {
    json!({"id":id,"path":path,"tree":tree,"archived":archived,"active":active,"exists":Path::new(path).is_dir(),"sessions":0})
}
fn db_rows(c: &Connection) -> rusqlite::Result<Vec<Value>> {
    let cols = columns(c, "project")?;
    let times = ["time_active", "time_updated", "time_created", "0"]
        .into_iter()
        .filter(|s| *s == "0" || cols.contains(*s))
        .collect::<Vec<_>>();
    let active = if times.len() > 1 {
        format!("coalesce({})", times.join(","))
    } else {
        "0".into()
    };
    let archived = if cols.contains("time_archived") {
        "time_archived is not null"
    } else {
        "0"
    };
    let mut stmt = c.prepare(&format!(
        "select id,worktree,{archived},{active} from project"
    ))?;
    let mut rows: Vec<Value> = stmt
        .query_map([], |r| {
            Ok(row(
                &r.get::<_, String>(0)?,
                &r.get::<_, String>(1)?,
                false,
                r.get(2)?,
                r.get(3)?,
            ))
        })?
        .collect::<rusqlite::Result<_>>()?;
    let can_archive = cols.contains("time_archived") && cols.contains("time_updated");
    for r in &mut rows {
        r["can_remove"] = json!(can_archive)
    }
    let tree_cols = columns(c, "worktree")?;
    if tree_cols.contains("directory") && tree_cols.contains("project_id") {
        let active_by_id: BTreeMap<_, _> = rows
            .iter()
            .map(|r| {
                (
                    r["id"].as_str().unwrap_or_default().to_owned(),
                    r["active"].as_i64().unwrap_or_default(),
                )
            })
            .collect();
        let mut stmt = c.prepare("select project_id,directory from worktree")?;
        for r in stmt.query_map([], |r| {
            let id: String = r.get(0)?;
            Ok(row(
                &id,
                &r.get::<_, String>(1)?,
                true,
                false,
                active_by_id.get(&id).copied().unwrap_or_default(),
            ))
        })? {
            rows.push(r?);
        }
    }
    Ok(rows)
}
async fn service() -> Result<Vec<Value>> {
    let projects = api(&["api", "GET", "/api/project?archived=true"]).await?;
    let mut rows = Vec::new();
    for p in projects.as_array().ok_or("Invalid projects")? {
        let (Some(id), Some(path)) = (p["id"].as_str(), p["canonical"].as_str()) else {
            continue;
        };
        let active = p["time"]["active"].as_i64().unwrap_or(0);
        rows.push(row(
            id,
            path,
            false,
            !p["time"]["archived"].is_null(),
            active,
        ));
        let trees = api(&["api", "GET", &query("/api/worktree", "projectID", id)?]).await?;
        for tree in trees.as_array().ok_or("Invalid worktrees")? {
            if let Some(s) = tree["directory"].as_str().filter(|s| *s != path) {
                rows.push(row(id, s, true, false, active))
            }
        }
    }
    Ok(rows)
}
fn query(path: &str, key: &str, value: &str) -> Result<String> {
    let mut url = reqwest::Url::parse("http://localhost").map_err(msg)?;
    url.set_path(path);
    url.query_pairs_mut().append_pair(key, value);
    Ok(format!(
        "{}?{}",
        url.path(),
        url.query().unwrap_or_default()
    ))
}
fn path_key(path: &str) -> String {
    let key = path.replace('\\', "/");
    let key = key.trim_end_matches('/');
    if cfg!(windows) {
        key.to_lowercase()
    } else {
        key.to_owned()
    }
}

fn count_sessions(c: &Connection, rows: &mut [Value]) -> rusqlite::Result<()> {
    let cols = columns(c, "session_v2")?;
    if !cols.contains("directory") || !cols.contains("project_id") {
        return Ok(());
    }
    // Aggregate once, rather than scanning the entire session table for each project.
    let mut by_dir = BTreeMap::<String, i64>::new();
    let mut by_project = BTreeMap::<String, i64>::new();
    let mut stmt = c.prepare(
        "select project_id, directory, count(*) from session_v2 group by project_id, directory",
    )?;
    let mut groups = stmt.query([])?;
    while let Some(group) = groups.next()? {
        let count: i64 = group.get(2)?;
        if let Some(id) = group.get::<_, Option<String>>(0)? {
            *by_project.entry(id).or_default() += count;
        }
        if let Some(path) = group.get::<_, Option<String>>(1)? {
            *by_dir.entry(path_key(&path)).or_default() += count;
        }
    }
    for r in rows {
        let key = path_key(r["path"].as_str().unwrap_or_default());
        let count = by_dir.get(&key).or_else(|| {
            if r["tree"] == true {
                None
            } else {
                by_project.get(r["id"].as_str()?)
            }
        });
        r["sessions"] = json!(count.copied().unwrap_or_default());
    }
    Ok(())
}

fn workspace_list(live: Result<Vec<Value>>, db: Result<Connection>) -> Result<Vec<Value>> {
    let mut rows = match live {
        Ok(rows) => rows,
        Err(reason) => match &db {
            Ok(c) => db_rows(c).map_err(msg)?,
            Err(e) => return Err(format!("{reason} · {e}")),
        },
    };
    // A project takes precedence over a second listing of the same path as a tree.
    rows.sort_by_key(|r| r["tree"] == true);
    let mut seen = BTreeSet::new();
    rows.retain(|r| {
        r["path"]
            .as_str()
            .is_some_and(|s| !s.is_empty() && seen.insert(path_key(s)))
    });
    let can_archive = db
        .as_ref()
        .ok()
        .and_then(|c| columns(c, "project").ok())
        .is_some_and(|cols| {
            ["id", "worktree", "time_archived", "time_updated"]
                .iter()
                .all(|key| cols.contains(*key))
        });
    for r in &mut rows {
        if r["tree"] == false {
            r["can_remove"] = json!(can_archive);
        }
    }
    if let Ok(c) = &db {
        // Usage is optional: a locked database must not hide projects returned by the CLI.
        let _ = count_sessions(c, &mut rows);
    }
    rows.sort_by_key(|r| std::cmp::Reverse(r["active"].as_i64()));
    Ok(rows)
}

#[tauri::command]
pub async fn workspaces() -> Result<Vec<Value>> {
    let live = service().await;
    let db = database().and_then(|path| {
        Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY).map_err(msg)
    });
    workspace_list(live, db)
}
fn backed_up_database(table: &str, required: &[&str]) -> Result<Connection> {
    let db = database()?;
    let c = Connection::open_with_flags(&db, OpenFlags::SQLITE_OPEN_READ_WRITE).map_err(msg)?;
    let cols = columns(&c, table).map_err(msg)?;
    if !required.iter().all(|k| cols.contains(*k)) {
        return Err("Unsupported workspace database schema".into());
    }
    c.backup(
        rusqlite::DatabaseName::Main,
        db.with_file_name(format!("opencode.db.bak-model-sync-{}", stamp())),
        None,
    )
    .map_err(msg)?;
    Ok(c)
}
#[tauri::command]
pub async fn change_workspace(action: String, id: String, path: String, force: bool) -> Result<()> {
    match action.as_str() {
        "open" => {
            if !Path::new(&path).is_absolute() || !Path::new(&path).is_dir() {
                return Err("Folder unavailable".into());
            }
            let opener = if cfg!(target_os = "macos") {
                "open"
            } else if cfg!(windows) {
                "explorer.exe"
            } else {
                "xdg-open"
            };
            std::process::Command::new(opener)
                .arg(&path)
                .spawn()
                .map_err(msg)?;
        }
        "add" => {
            if !Path::new(&path).is_dir() {
                return Err("Folder unavailable".into());
            }
            api(&[
                "api",
                "GET",
                &query("/api/location", "location[directory]", &path)?,
            ])
            .await?;
        }
        "remove" => {
            let body = json!({"projectID":id,"directory":path,"force":force}).to_string();
            if let Err(err) = api(&["api", "DELETE", "/api/worktree", "--data", &body]).await {
                if err.contains("forceRequired")
                    || !matches!(std::fs::symlink_metadata(&path),Err(ref e) if e.kind()==std::io::ErrorKind::NotFound)
                {
                    return Err(err);
                }
                let c = backed_up_database("worktree", &["project_id", "directory"])?;
                if c.execute(
                    "delete from worktree where project_id=?1 and directory=?2",
                    rusqlite::params![id, path],
                )
                .map_err(msg)?
                    != 1
                {
                    return Err(err);
                }
            }
        }
        "archive" | "restore" => {
            let c = backed_up_database(
                "project",
                &["id", "worktree", "time_archived", "time_updated"],
            )?;
            let time = (stamp() / 1_000_000) as i64;
            let archived = (action == "archive").then_some(time);
            let count = c.execute(
                "update project set time_archived=?1,time_updated=?2 where id=?3 and worktree=?4 and (time_archived is null) = ?5",
                rusqlite::params![archived,time,id,path,action=="archive"],
            ).map_err(msg)?;
            if count != 1 {
                return Err("Project changed. Refresh the list.".into());
            }
        }
        _ => return Err("Unknown action".into()),
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn service_without_database_keeps_projects_but_blocks_archive() {
        let rows = workspace_list(
            Ok(vec![
                row("p", "/repo/", true, false, 0),
                row("p", "/repo", false, false, 3),
            ]),
            Err("unavailable".into()),
        )
        .unwrap();
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0]["tree"], false);
        assert_eq!(rows[0]["can_remove"], false);
        assert!(workspace_list(Err("no CLI".into()), Err("no database".into())).is_err());
    }
    #[test]
    fn database_fallback_counts_sessions_and_inherits_project_activity() {
        let c = Connection::open_in_memory().unwrap();
        c.execute_batch(
            "create table project(id text,worktree text,time_updated integer);
            insert into project values ('p','/repo',15),('q','/other',1);
            create table worktree(project_id text,directory text);
            insert into worktree values ('p','/tree'),('p','/unused');
            create table session_v2(project_id text,directory text);
            insert into session_v2 values ('p','/tree/'),('p','/tree'),('p',null),('q','/other');",
        )
        .unwrap();
        let rows = workspace_list(Err("offline".into()), Ok(c)).unwrap();
        assert_eq!(rows[0]["sessions"], 3);
        assert_eq!(rows[1]["active"], 15);
        assert_eq!(rows[1]["sessions"], 2);
        assert_eq!(rows[2]["sessions"], 0);
        assert_eq!(rows[3]["sessions"], 1);
    }
    #[test]
    fn legacy_and_current_database_rows() {
        let c = Connection::open_in_memory().unwrap();
        c.execute_batch("create table project(id text,worktree text);insert into project values ('project','/fixture');").unwrap();
        assert_eq!(db_rows(&c).unwrap()[0]["active"], 0);
        c.execute_batch("alter table project add time_updated integer;alter table project add time_archived integer;update project set time_updated=10,time_archived=11;create table worktree(project_id text,directory text);insert into worktree values ('project','/fixture-tree');").unwrap();
        let rows = db_rows(&c).unwrap();
        assert_eq!(rows.len(), 2);
        assert_eq!(rows[0]["archived"], true);
        assert_eq!(rows[1]["tree"], true);
    }
}
