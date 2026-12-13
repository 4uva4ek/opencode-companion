#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod config;
mod models;
mod updates;
mod workspaces;
use config::{msg, Result};
use serde_json::Value;
use tauri::{
    menu::MenuBuilder,
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    Manager,
};

#[tauri::command]
async fn connected_models() -> Result<Vec<String>> {
    Ok(workspaces::cli(&["models"])
        .await?
        .lines()
        .map(str::trim)
        .filter(|s| {
            !s.chars().any(char::is_whitespace)
                && s.split_once('/')
                    .is_some_and(|(p, m)| !p.is_empty() && !m.is_empty())
        })
        .map(str::to_owned)
        .collect())
}
#[tauri::command]
async fn catalog(source: String, query: String, cursor: String, token: String) -> Result<Value> {
    let c = models::client(20)?;
    let r = match source.as_str() {
        "registry" => c
            .get("https://registry.modelcontextprotocol.io/v0.1/servers")
            .query(&[
                ("version", "latest"),
                ("limit", "30"),
                ("search", &query),
                ("cursor", &cursor),
            ]),
        "glama" | "connectors" => {
            let token = if token.is_empty() {
                std::env::var("GLAMA_API_KEY").map_err(msg)?
            } else {
                token
            };
            let endpoint = if source == "glama" {
                "servers"
            } else {
                "connectors"
            };
            c.get(format!("https://glama.ai/api/mcp/v1/{endpoint}"))
                .bearer_auth(token)
                .query(&[("first", "30"), ("query", &query), ("after", &cursor)])
        }
        _ => return Err("Unknown catalog".into()),
    };
    models::fetch(r).await
}
fn show(app: &tauri::AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}
fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| show(app)))
        .setup(|app| {
            let menu = MenuBuilder::new(app)
                .text("open", "OpenCode Companion")
                .separator()
                .text("quit", "Quit")
                .build()?;
            TrayIconBuilder::new()
                .icon(tauri::image::Image::from_bytes(include_bytes!(
                    "../icons/icon.png"
                ))?)
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id().as_ref() {
                    "open" => show(app),
                    "quit" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if matches!(
                        event,
                        TrayIconEvent::Click {
                            button: MouseButton::Left,
                            button_state: MouseButtonState::Up,
                            ..
                        }
                    ) {
                        show(tray.app_handle())
                    }
                })
                .build(app)?;
            Ok(())
        })
        .on_window_event(|w, e| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = e {
                if w.hide().is_ok() {
                    api.prevent_close()
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            config::document,
            config::backups,
            config::backup,
            config::previous_language,
            config::save_document,
            models::discover,
            models::model_catalog,
            models::vision_response,
            connected_models,
            workspaces::workspaces,
            workspaces::change_workspace,
            catalog,
            updates::release,
            updates::install_update
        ])
        .run(tauri::generate_context!())
        .expect("launch OpenCode Companion");
}
