use std::fs;
use std::io::Write;
use std::path::PathBuf;

use chrono::Local;
use serde_json::Value;
use tauri::AppHandle;

use crate::deep_tavern::validate_plain_name;
use crate::types::{ChatFile, ChatGroup};

fn get_chats_dir(app: &AppHandle) -> PathBuf {
    let data_dir = crate::utils::get_st_data_dir(app);
    data_dir.join("default-user").join("chats")
}

/// 解析并校验 chats/<char_folder>/<file_name>，确保仍位于 chats 目录内
fn resolve_chat_path(app: &AppHandle, char_folder: &str, file_name: &str) -> Result<PathBuf, String> {
    validate_plain_name(char_folder)?;
    validate_plain_name(file_name)?;
    Ok(get_chats_dir(app).join(char_folder).join(file_name))
}

/// List all chats grouped by character.
/// SillyTavern format: chats/{charFolder}/file.jsonl
/// charFolder is usually "default_CharName"
#[tauri::command]
pub async fn dt_list_chats(app: AppHandle) -> Result<Vec<ChatGroup>, String> {
    let app_clone = app.clone();
    tokio::task::spawn_blocking(move || {
        let chats_dir = get_chats_dir(&app_clone);
        if !chats_dir.exists() {
            return Ok(Vec::new());
        }

        let mut groups: Vec<ChatGroup> = Vec::new();
        let char_entries = fs::read_dir(&chats_dir).map_err(|e| e.to_string())?;

        for char_entry in char_entries {
            let char_entry = char_entry.map_err(|e| e.to_string())?;
            if !char_entry.file_type().map(|t| t.is_dir()).unwrap_or(false) {
                continue;
            }

            let char_folder = char_entry.file_name().to_string_lossy().to_string();
            let char_name = char_folder.strip_prefix("default_").unwrap_or(&char_folder).to_string();
            let char_dir = chats_dir.join(&char_folder);

            let file_entries = match fs::read_dir(&char_dir) {
                Ok(entries) => entries,
                Err(_) => continue,
            };
            let mut files: Vec<ChatFile> = Vec::new();

            for file_entry in file_entries.flatten() {
                let fp = file_entry.path();
                let is_jsonl = fp.extension()
                    .and_then(|s| s.to_str())
                    .map(|s| s.eq_ignore_ascii_case("jsonl"))
                    .unwrap_or(false);
                if !is_jsonl { continue; }

                let meta = file_entry.metadata().ok();
                let file_name = fp.file_name().unwrap_or_default().to_string_lossy().to_string();
                files.push(ChatFile {
                    file_name,
                    char_folder: char_folder.clone(),
                    size: meta.as_ref().map(|m| m.len()).unwrap_or(0),
                    modified_ms: meta
                        .and_then(|m| m.modified().ok())
                        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                        .map(|d| d.as_millis() as i64),
                });
            }

            files.sort_by(|a, b| b.modified_ms.unwrap_or(0).cmp(&a.modified_ms.unwrap_or(0)));

            if !files.is_empty() {
                groups.push(ChatGroup {
                    char_name,
                    char_folder,
                    files,
                });
            }
        }

        Ok(groups)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Read a chat's messages from a JSONL file.
#[tauri::command]
pub async fn dt_read_chat(
    app: AppHandle,
    char_folder: String,
    file_name: String,
) -> Result<Vec<Value>, String> {
    let app_clone = app.clone();
    tokio::task::spawn_blocking(move || {
        let path = resolve_chat_path(&app_clone, &char_folder, &file_name)?;
        let content = fs::read_to_string(&path).map_err(|e| format!("读取失败: {}", e))?;

        let mut messages: Vec<Value> = Vec::new();
        for line in content.lines() {
            let line = line.trim();
            if line.is_empty() { continue; }
            if let Ok(msg) = serde_json::from_str::<Value>(line) {
                messages.push(msg);
            }
        }
        Ok(messages)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Create a new chat file and write the initial greeting/context messages.
#[tauri::command]
pub async fn dt_create_chat(
    app: AppHandle,
    char_name: String,
    greeting: Option<String>,
    _character_description: Option<String>,
) -> Result<Value, String> {
    let app_clone = app.clone();
    tokio::task::spawn_blocking(move || {
        let safe_name = crate::deep_tavern::sanitize_file_stem(&char_name);
        if safe_name.is_empty() {
            return Err("角色名称不合法".to_string());
        }
        let chats_dir = get_chats_dir(&app_clone);
        let char_folder = format!("default_{}", safe_name);
        let chat_dir = chats_dir.join(&char_folder);
        fs::create_dir_all(&chat_dir).map_err(|e| format!("创建目录失败: {}", e))?;

        let now = Local::now();
        let stem = format!(
            "{} - {} @{}h {}m",
            safe_name,
            now.format("%Y-%-m-%-d"),
            now.format("%H"),
            now.format("%M"),
        );

        // 同一分钟内多次新建时不覆盖已有聊天：存在同名则追加序号，并用 create_new 杜绝竞争
        let greeting_text = greeting.unwrap_or_else(|| format!("你好！我是{}。", char_name));
        let first_msg = serde_json::json!({
            "name": char_name,
            "is_user": false,
            "is_system": false,
            "mes": greeting_text,
            "send_date": now.format("%Y-%m-%d %H:%M:%S").to_string(),
        });
        let line = format!("{}\n", serde_json::to_string(&first_msg).unwrap());

        let mut file_name = String::new();
        let mut last_err: Option<std::io::Error> = None;
        for attempt in 1..=999u32 {
            let candidate = if attempt == 1 {
                format!("{}.jsonl", stem)
            } else {
                format!("{} ({}).jsonl", stem, attempt)
            };
            let path = chat_dir.join(&candidate);
            match fs::OpenOptions::new().write(true).create_new(true).open(&path) {
                Ok(mut file) => {
                    if let Err(e) = writeln!(file, "{}", line.trim_end()) {
                        let _ = fs::remove_file(&path);
                        return Err(format!("写入失败: {}", e));
                    }
                    file_name = candidate;
                    break;
                }
                Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {
                    last_err = Some(e);
                    continue;
                }
                Err(e) => return Err(format!("创建文件失败: {}", e)),
            }
        }
        if file_name.is_empty() {
            return Err(format!(
                "创建文件失败: {}",
                last_err.map(|e| e.to_string()).unwrap_or_else(|| "同名文件过多".to_string())
            ));
        }

        Ok(serde_json::json!({
            "charFolder": char_folder,
            "fileName": file_name,
            "charName": char_name,
        }))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Append a message to an existing chat JSONL file.
#[tauri::command]
pub async fn dt_append_message(
    app: AppHandle,
    char_folder: String,
    file_name: String,
    message: Value,
) -> Result<(), String> {
    let app_clone = app.clone();
    tokio::task::spawn_blocking(move || {
        let path = resolve_chat_path(&app_clone, &char_folder, &file_name)?;
        if !path.exists() {
            return Err(format!("聊天文件不存在: {}", file_name));
        }
        let mut file = fs::OpenOptions::new()
            .append(true)
            .open(&path)
            .map_err(|e| format!("打开文件失败: {}", e))?;
        writeln!(file, "{}", serde_json::to_string(&message).unwrap()).map_err(|e| e.to_string())?;
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Delete a specific chat file.
#[tauri::command]
pub async fn dt_delete_chat(
    app: AppHandle,
    char_folder: String,
    file_name: String,
) -> Result<(), String> {
    let app_clone = app.clone();
    tokio::task::spawn_blocking(move || {
        let path = resolve_chat_path(&app_clone, &char_folder, &file_name)?;
        if path.exists() {
            fs::remove_file(&path).map_err(|e| format!("删除失败: {}", e))?;
        }
        // If the char folder is now empty, remove it too
        let char_dir = path.parent().map(|p| p.to_path_buf()).unwrap_or_default();
        if !char_dir.as_os_str().is_empty() {
            if let Ok(entries) = fs::read_dir(&char_dir) {
                if entries.count() == 0 {
                    let _ = fs::remove_dir(&char_dir);
                }
            }
        }
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}
