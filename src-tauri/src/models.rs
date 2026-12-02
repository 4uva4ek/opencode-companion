use crate::config::{msg, Result};
use reqwest::{Client, RequestBuilder};
use serde_json::{json, Value};
use std::time::Duration;

pub fn client(seconds: u64) -> Result<Client> {
    Client::builder()
        .user_agent("OpenCode-Companion")
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(seconds))
        .build()
        .map_err(msg)
}
pub fn resolve(s: &str) -> String {
    let mut result = String::new();
    let mut tail = s;
    while let Some((before, after)) = tail.split_once("{env:") {
        result.push_str(before);
        let Some((key, rest)) = after.split_once('}') else {
            result.push_str("{env:");
            result.push_str(after);
            return result;
        };
        result.push_str(&std::env::var(key.trim()).unwrap_or_default());
        tail = rest;
    }
    result.push_str(tail);
    result
}
pub async fn fetch(r: RequestBuilder) -> Result<Value> {
    r.send()
        .await
        .map_err(msg)?
        .error_for_status()
        .map_err(msg)?
        .json()
        .await
        .map_err(msg)
}
fn authorized(mut r: RequestBuilder, settings: &Value) -> RequestBuilder {
    let headers = settings["headers"].as_object();
    if !headers.is_some_and(|h| h.keys().any(|k| k.eq_ignore_ascii_case("authorization"))) {
        if let Some(key) = settings["apiKey"].as_str() {
            r = r.bearer_auth(resolve(key))
        }
    }
    if let Some(h) = headers {
        for (k, v) in h {
            if let Some(value) = v.as_str() {
                r = r.header(k, resolve(value))
            }
        }
    }
    r
}
fn contains(v: &Value, key: &str) -> bool {
    v.as_array().is_some_and(|a| a.iter().any(|i| i == key))
}
fn vision(v: &Value) -> Option<bool> {
    let mut evidence = Vec::new();
    for p in [
        "/vision",
        "/supports_vision",
        "/capabilities/vision",
        "/capabilities/supports_vision",
    ] {
        if let Some(b) = v.pointer(p).and_then(Value::as_bool) {
            evidence.push(b)
        }
    }
    for p in [
        "/input_modalities",
        "/modalities/input",
        "/capabilities/input",
        "/architecture/input_modalities",
    ] {
        if let Some(a) = v.pointer(p).and_then(Value::as_array) {
            if a.iter().any(|x| x == "image") {
                evidence.push(true)
            } else if !a.is_empty()
                && a.iter()
                    .all(|x| matches!(x.as_str(), Some("text" | "video" | "audio" | "pdf")))
            {
                evidence.push(false)
            }
        }
    }
    if contains(&v["capabilities"], "vision") {
        evidence.push(true)
    }
    evidence
        .first()
        .copied()
        .filter(|b| evidence.iter().all(|x| x == b))
}
fn model(
    id: &str,
    name: Option<&str>,
    context: Option<u64>,
    tools: Option<bool>,
    images: Option<bool>,
) -> Value {
    let mut entry = json!({});
    if let Some(n) = name {
        entry["name"] = json!(n)
    }
    if let Some(n) = context.filter(|x| *x > 0) {
        entry["limit"] = json!({"context":n,"output":32768.min(n/2)})
    }
    if let Some(b) = tools {
        entry["capabilities"]["tools"] = json!(b)
    }
    if let Some(b) = images {
        entry["capabilities"]["output"] = json!(["text"]);
        entry["capabilities"]["input"] = if b {
            json!(["text", "image"])
        } else {
            json!(["text"])
        }
    }
    json!({"id":id,"entry":entry})
}
#[tauri::command]
pub async fn discover(settings: Value) -> Result<Value> {
    let base = resolve(settings["baseURL"].as_str().ok_or("Missing baseURL")?);
    let base = base.trim_end_matches('/');
    let root = ["/api/v0", "/api/v1", "/v1", "/api"]
        .iter()
        .find_map(|s| base.strip_suffix(s))
        .unwrap_or(base);
    let c = client(6)?;
    let auth = |r| authorized(r, &settings);
    let mut models = Vec::new();
    if let Ok(v) = fetch(auth(c.get(format!("{root}/api/tags")))).await {
        if let Some(items) = v["models"].as_array() {
            for item in items {
                let Some(id) = item["model"].as_str().or(item["name"].as_str()) else {
                    continue;
                };
                let info =
                    fetch(auth(c.post(format!("{root}/api/show"))).json(&json!({"model":id})))
                        .await
                        .unwrap_or_default();
                let caps = &info["capabilities"];
                let known = caps.as_array().is_some_and(|a| !a.is_empty());
                if known && !contains(caps, "completion") {
                    continue;
                }
                let ctx = info["parameters"]
                    .as_str()
                    .and_then(|s| {
                        s.lines().find_map(|l| {
                            let mut p = l.split_whitespace();
                            (p.next() == Some("num_ctx"))
                                .then(|| p.next()?.parse().ok())
                                .flatten()
                        })
                    })
                    .or_else(|| {
                        info["model_info"]
                            .as_object()?
                            .iter()
                            .find(|(k, _)| k.ends_with(".context_length"))?
                            .1
                            .as_u64()
                    });
                models.push(model(
                    id,
                    None,
                    ctx,
                    known.then(|| contains(caps, "tools")),
                    known.then(|| contains(caps, "vision")),
                ));
            }
            return Ok(json!({"server":"Ollama","models":models}));
        }
    }
    if let Ok(v) = fetch(auth(c.get(format!("{root}/api/v0/models")))).await {
        if let Some(items) = v["data"].as_array() {
            for i in items {
                if matches!(i["type"].as_str(), Some("llm" | "vlm")) {
                    if let Some(id) = i["id"].as_str() {
                        models.push(model(
                            id,
                            None,
                            i["max_context_length"].as_u64(),
                            Some(contains(&i["capabilities"], "tool_use")),
                            Some(i["type"] == "vlm" || vision(i) == Some(true)),
                        ))
                    }
                }
            }
            return Ok(json!({"server":"LM Studio","models":models}));
        }
    }
    let v = fetch(auth(c.get(format!("{base}/models")))).await?;
    for i in v["data"].as_array().ok_or("Invalid model list")? {
        if let Some(id) = i["id"].as_str() {
            let lower = id.to_lowercase();
            if lower.starts_with("image")
                || lower.contains("/image")
                || lower.contains("-image")
                || [
                    "embed",
                    "rerank",
                    "whisper",
                    "tts",
                    "dall-e",
                    "moderation",
                    "transcribe",
                ]
                .iter()
                .any(|s| lower.contains(s))
            {
                continue;
            }
            models.push(model(
                id,
                i["display_name"].as_str().or(i["name"].as_str()),
                ["context_length", "max_model_len", "context_window"]
                    .iter()
                    .find_map(|p| i[p].as_u64()),
                None,
                vision(i),
            ))
        }
    }
    Ok(json!({"server":"OpenAI compatible","models":models}))
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn explicit_authorization_wins_over_api_key() {
        let req = authorized(
            Client::new().get("http://localhost"),
            &json!({"apiKey":"fallback","headers":{"authorization":"Custom fixture"}}),
        )
        .build()
        .unwrap();
        let values = req
            .headers()
            .get_all("authorization")
            .iter()
            .collect::<Vec<_>>();
        assert_eq!(values.len(), 1);
        assert_eq!(values[0], "Custom fixture");
    }
    #[test]
    fn uncertain_metadata() {
        assert_eq!(
            vision(&json!({"vision":false,"input_modalities":["image"]})),
            None
        );
        assert_eq!(vision(&json!({"id":"vision"})), None);
    }
}

#[tauri::command]
pub async fn vision_response(settings: Value, model: String, image: String) -> Result<String> {
    if !image.starts_with("data:image/png;base64,") || image.len() > 512000 {
        return Err("Invalid test image".into());
    }
    let base = resolve(settings["baseURL"].as_str().ok_or("Missing baseURL")?);
    let r = authorized(
        client(60)?.post(format!("{}/chat/completions", base.trim_end_matches('/'))),
        &settings,
    );
    let body = json!({"model":model,"stream":false,"temperature":0,"max_tokens":192,"messages":[{"role":"user","content":[{"type":"text","text":"Read the four shapes in the image. Return only a JSON array of four strings 'color shape' in top-left, top-right, bottom-left, bottom-right order. Colors: red, green, blue, yellow, magenta, cyan. Shapes: square, circle, triangle."},{"type":"image_url","image_url":{"url":image}}]}]});
    let v = fetch(r.json(&body)).await?;
    v["choices"][0]["message"]["content"]
        .as_str()
        .map(str::to_owned)
        .ok_or("Image support undetermined".into())
}

#[tauri::command]
pub async fn model_catalog() -> Result<Value> {
    use std::{fs, io::Write};
    let directory = dirs::cache_dir()
        .ok_or("Missing cache directory")?
        .join("opencode-model-sync");
    let path = directory.join("models.json");
    let cached = fs::read(&path)
        .ok()
        .and_then(|b| serde_json::from_slice::<Value>(&b).ok())
        .filter(Value::is_object);
    let age = fs::metadata(&path)
        .ok()
        .and_then(|m| m.modified().ok())
        .and_then(|t| t.elapsed().ok());
    if let Some(data) = cached
        .as_ref()
        .filter(|_| age.is_some_and(|a| a < Duration::from_secs(86400)))
    {
        return Ok(data.clone());
    }
    let data = match fetch(client(30)?.get("https://models.dev/api.json")).await {
        Ok(v) if v.is_object() => v,
        _ => return cached.ok_or("Model catalog unavailable".into()),
    };
    fs::create_dir_all(&directory).map_err(msg)?;
    let mut tmp = tempfile::NamedTempFile::new_in(&directory).map_err(msg)?;
    serde_json::to_writer(&mut tmp, &data).map_err(msg)?;
    tmp.flush().map_err(msg)?;
    tmp.persist(path).map_err(msg)?;
    Ok(data)
}
