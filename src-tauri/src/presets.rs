use std::fs;
use std::path::PathBuf;
use serde::{Deserialize, Serialize};
use crate::deep_tavern::validate_plain_name;
use tauri::AppHandle;

// ── 数据结构 ─────────────────────────────────────────────

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct PresetFile {
    pub file_name: String,
    pub category: String,
    pub size: u64,
    pub modified_ms: Option<u64>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct RegexFile {
    pub archived_only: bool,
    pub file_name: String,
    pub size: u64,
    pub modified_ms: Option<u64>,
}

// ── 预设目录 ─────────────────────────────────────────────
//
// SillyTavern 1.18+ 把预设按类型分散在 default-user/ 下的不同子目录里，
// 而不是统一放在 data/presets/ 下。映射如下（参见 sillytavern/src/constants.js
// 的 USER_DIRECTORY_TEMPLATE）：
//   openai    -> default-user/OpenAI Settings
//   novel     -> default-user/NovelAI Settings
//   kobold    -> default-user/KoboldAI Settings
//   textgen   -> default-user/TextGen Settings
//   instruct  -> default-user/instruct
//   context   -> default-user/context
//   sysprompt -> default-user/sysprompt
//   reasoning -> default-user/reasoning
fn get_user_root_dir(app: &AppHandle) -> PathBuf {
    let st_data = crate::utils::get_st_data_dir(app);
    st_data.join("default-user")
}

fn get_regex_dir(app: &AppHandle) -> PathBuf {
    get_user_root_dir(app).join("extensions").join("regex")
}

fn category_subdir(category: &str) -> Option<&'static str> {
    match category {
        "openai" => Some("OpenAI Settings"),
        "novel" => Some("NovelAI Settings"),
        "kobold" => Some("KoboldAI Settings"),
        "textgen" => Some("TextGen Settings"),
        "instruct" => Some("instruct"),
        "context" => Some("context"),
        "sysprompt" => Some("sysprompt"),
        "reasoning" => Some("reasoning"),
        _ => None,
    }
}

fn get_preset_category_dir(app: &AppHandle, category: &str) -> PathBuf {
    let sub = category_subdir(category).unwrap_or(category);
    get_user_root_dir(app).join(sub)
}

/// 预设子目录列表（这些是 SillyTavern 的内置预设类型）
const PRESET_CATEGORIES: &[&str] = &[
    "context",
    "instruct",
    "sysprompt",
    "kobold",
    "novel",
    "openai",
    "textgen",
    "reasoning",
];

// ── 辅助：扫描目录中的 .json 文件 ────────────────────────

fn scan_json_files(dir: &PathBuf) -> Result<Vec<PresetFile>, String> {
    if !dir.exists() {
        return Ok(Vec::new());
    }
    let mut result = Vec::new();
    let entries = fs::read_dir(dir).map_err(|e| e.to_string())?;
    for entry in entries {
        let entry = entry.map_err(|e| e.to_string())?;
        let path = entry.path();
        if path.is_file() {
            if let Some(ext) = path.extension() {
                if ext.eq_ignore_ascii_case("json") {
                    let meta = entry.metadata().ok();
                    result.push(PresetFile {
                        file_name: path.file_name()
                            .unwrap_or_default()
                            .to_string_lossy()
                            .to_string(),
                        size: meta.as_ref().map(|m| m.len()).unwrap_or(0),
                        modified_ms: meta.and_then(|m| m.modified().ok())
                            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                            .map(|d| d.as_millis() as u64),
                        category: String::new(), // filled by caller
                    });
                }
            }
        }
    }
    result.sort_by(|a, b| b.modified_ms.unwrap_or(0).cmp(&a.modified_ms.unwrap_or(0)));
    Ok(result)
}

// ── Tauri Commands: 预设 ─────────────────────────────────

#[tauri::command]
pub async fn list_presets(app: AppHandle) -> Result<Vec<PresetFile>, String> {
    let app_clone = app.clone();
    tokio::task::spawn_blocking(move || {
        let mut all = Vec::new();

        for cat in PRESET_CATEGORIES {
            let cat_dir = get_preset_category_dir(&app_clone, cat);
            if cat_dir.exists() {
                if let Ok(mut files) = scan_json_files(&cat_dir) {
                    for f in &mut files {
                        f.category = cat.to_string();
                    }
                    all.append(&mut files);
                }
            }
        }
        Ok(all)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn import_preset_file(
    app: AppHandle,
    source_path: String,
    category: String,
    file_name: Option<String>,
) -> Result<(), String> {
    if !PRESET_CATEGORIES.contains(&category.as_str()) {
        return Err(format!("不支持的预设类型: {}", category));
    }

    let app_clone = app.clone();
    tokio::task::spawn_blocking(move || {
        let src = PathBuf::from(&source_path);
        if !src.exists() {
            return Err("源文件不存在".to_string());
        }
        if src.extension().map(|e| e.to_ascii_lowercase()) != Some("json".into()) {
            return Err("只支持 .json 格式的预设文件".to_string());
        }

        let target_name = file_name.unwrap_or_else(|| {
            src.file_name()
                .unwrap_or_default()
                .to_string_lossy()
                .to_string()
        });
        validate_plain_name(&target_name)?;

        let cat_dir = get_preset_category_dir(&app_clone, &category);
        if !cat_dir.exists() {
            fs::create_dir_all(&cat_dir).map_err(|e| format!("创建目录失败: {}", e))?;
        }

        let dest = cat_dir.join(&target_name);
        if dest.exists() {
            return Err(format!("同名预设 {} 已存在", target_name));
        }

        fs::copy(&src, &dest).map_err(|e| format!("复制文件失败: {}", e))?;
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn read_preset_file(
    app: AppHandle,
    category: String,
    file_name: String,
) -> Result<String, String> {
    if !PRESET_CATEGORIES.contains(&category.as_str()) {
        return Err("不支持的预设类型".to_string());
    }
    validate_plain_name(&file_name)?;

    let app_clone = app.clone();
    tokio::task::spawn_blocking(move || {
        let path = get_preset_category_dir(&app_clone, &category).join(&file_name);
        if !path.exists() {
            return Err("文件不存在".to_string());
        }
        fs::read_to_string(&path).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn save_preset_file(
    app: AppHandle,
    category: String,
    file_name: String,
    content: String,
    overwrite: Option<bool>,
) -> Result<(), String> {
    if !PRESET_CATEGORIES.contains(&category.as_str()) {
        return Err(format!("不支持的预设类型: {}", category));
    }
    validate_plain_name(&file_name)?;
    let lower = file_name.to_ascii_lowercase();
    if !lower.ends_with(".json") {
        return Err("文件名必须以 .json 结尾".to_string());
    }

    // 校验 JSON 内容合法性
    if let Err(e) = serde_json::from_str::<serde_json::Value>(&content) {
        return Err(format!("JSON 解析失败: {}", e));
    }

    let allow_overwrite = overwrite.unwrap_or(false);
    let app_clone = app.clone();
    tokio::task::spawn_blocking(move || {
        let cat_dir = get_preset_category_dir(&app_clone, &category);
        if !cat_dir.exists() {
            fs::create_dir_all(&cat_dir).map_err(|e| format!("创建目录失败: {}", e))?;
        }
        let dest = cat_dir.join(&file_name);
        if dest.exists() && !allow_overwrite {
            return Err(format!("同名预设 {} 已存在", file_name));
        }
        fs::write(&dest, content.as_bytes()).map_err(|e| format!("写入文件失败: {}", e))?;
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn delete_presets(
    app: AppHandle,
    items: Vec<PresetFile>,
) -> Result<(), String> {
    if items.is_empty() {
        return Ok(());
    }

    let app_clone = app.clone();
    tokio::task::spawn_blocking(move || {
        let mut errors = Vec::new();
        for item in items {
            if !PRESET_CATEGORIES.contains(&item.category.as_str()) {
                errors.push(format!("跳过非法预设类型: {}", item.category));
                continue;
            }
            if validate_plain_name(&item.file_name).is_err() {
                errors.push(format!("跳过非法文件名: {}", item.file_name));
                continue;
            }
            let path = get_preset_category_dir(&app_clone, &item.category).join(&item.file_name);
            if path.exists() {
                if let Err(e) = fs::remove_file(&path) {
                    errors.push(format!("删除 {} 失败: {}", item.file_name, e));
                }
            }
        }
        if errors.is_empty() {
            Ok(())
        } else {
            Err(errors.join("; "))
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

// ── Tauri Commands: 正则 ─────────────────────────────────

#[tauri::command]
pub async fn list_regex_scripts(app: AppHandle) -> Result<Vec<RegexFile>, String> {
    let app_clone = app.clone();
    tokio::task::spawn_blocking(move || {
        let dir = get_regex_dir(&app_clone);
        if !dir.exists() {
            return Ok(Vec::new());
        }
        let mut result = Vec::new();
        let entries = fs::read_dir(&dir).map_err(|e| e.to_string())?;
        for entry in entries {
            let entry = entry.map_err(|e| e.to_string())?;
            let path = entry.path();
            if path.is_file() {
                if let Some(ext) = path.extension() {
                    if ext.eq_ignore_ascii_case("json") || ext.eq_ignore_ascii_case("js") {
                        let meta = entry.metadata().ok();
                        result.push(RegexFile {
                            archived_only: !ext.eq_ignore_ascii_case("json") || !regex_ids_path(&path).is_file(),
                            file_name: path.file_name()
                                .unwrap_or_default()
                                .to_string_lossy()
                                .to_string(),
                            size: meta.as_ref().map(|m| m.len()).unwrap_or(0),
                            modified_ms: meta.and_then(|m| m.modified().ok())
                                .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                                .map(|d| d.as_millis() as u64),
                        });
                    }
                }
            }
        }
        result.sort_by(|a, b| b.modified_ms.unwrap_or(0).cmp(&a.modified_ms.unwrap_or(0)));
        Ok(result)
    })
    .await
    .map_err(|e| e.to_string())?
}

fn regex_ids_path(path: &std::path::Path) -> PathBuf {
    path.with_extension("json.launcher-ids")
}

fn prepare_scripts(text: &str, settings: &mut serde_json::Value) -> Result<Vec<String>, String> {
    use serde_json::{json, Value};
    let raw = serde_json::from_str::<Value>(text.trim_start_matches('\u{feff}'))
        .map_err(|e| format!("正则 JSON 格式错误: {e}"))?;
    let scripts = match raw {
        Value::Array(values) => values,
        value => vec![value],
    };
    if scripts.is_empty() {
        return Err("正则列表为空".into());
    }
    let ext = settings
        .as_object_mut()
        .ok_or("settings.json 结构异常")?
        .entry("extension_settings")
        .or_insert_with(|| json!({}));
    let current = ext
        .as_object_mut()
        .ok_or("extension_settings 结构异常")?
        .entry("regex")
        .or_insert_with(|| json!([]))
        .as_array_mut()
        .ok_or("extension_settings.regex 结构异常")?;
    let mut ids = Vec::new();
    for mut script in scripts {
        let name = script["scriptName"]
            .as_str()
            .filter(|s| !s.trim().is_empty())
            .ok_or("正则缺少 scriptName")?;
        if !script["findRegex"].as_str().is_some_and(|s| !s.is_empty())
            || !script["placement"]
                .as_array()
                .is_some_and(|v| !v.is_empty() && v.iter().all(Value::is_u64))
            || !script["replaceString"].is_string()
            || script
                .get("trimStrings")
                .is_some_and(|v| !v.as_array().is_some_and(|a| a.iter().all(Value::is_string)))
        {
            return Err(format!("正则 {name} 的匹配、替换或应用范围无效"));
        }
        if current.iter().any(|old| old["scriptName"] == name) {
            return Err(format!("正则 {name} 已存在，已保留原脚本"));
        }
        // 与 ST 自带导入器一致，每条规则分配新 ID。导入不自动授权全局执行。
        let id = uuid::Uuid::new_v4().to_string();
        script["id"] = json!(id);
        script["disabled"] = json!(true);
        if script.get("trimStrings").is_none() {
            script["trimStrings"] = json!([]);
        }
        current.push(script);
        ids.push(id);
    }
    Ok(ids)
}

fn save_settings(path: &std::path::Path, settings: &serde_json::Value) -> Result<(), String> {
    let text = serde_json::to_string_pretty(settings).map_err(|e| e.to_string())?;
    crate::ui_themes::write_text_atomic(path, &text).map_err(|e| format!("保存正则设置失败: {e}"))
}

#[tauri::command]
pub async fn import_regex_script(
    app: AppHandle,
    state: tauri::State<'_, crate::types::ProcessState>,
    source_path: String,
    file_name: Option<String>,
) -> Result<(), String> {
    let dir = get_regex_dir(&app);
    let src = if source_path.is_empty() {
        // 用户在「正则」页主动补录旧版本仅复制的文件。
        let name = file_name.as_deref().ok_or("缺少文件名")?;
        validate_plain_name(name)?;
        dir.join(name)
    } else {
        PathBuf::from(source_path)
    };
    let name = file_name.unwrap_or_else(|| {
        src.file_name()
            .unwrap_or_default()
            .to_string_lossy()
            .to_string()
    });
    validate_plain_name(&name)?;
    let dest = dir.join(&name);
    let ext = src
        .extension()
        .map(|e| e.to_ascii_lowercase())
        .unwrap_or_default();
    if (ext != "json" && ext != "js")
        || !dest
            .extension()
            .is_some_and(|e| e.eq_ignore_ascii_case(&ext))
    {
        return Err("只支持 .json 或 .js 格式的正则脚本".into());
    }
    let guard = state.kill_tx.lock().await;
    if ext == "json" && guard.is_some() {
        return Err("请先停止酒馆，再导入正则，避免正在运行的页面覆盖设置".into());
    }
    tokio::task::spawn_blocking(move || {
        fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        let existing = dest.exists();
        let ids_path = regex_ids_path(&dest);
        if dest.is_symlink()
            || (existing
                && (ext == "js"
                    || ids_path.exists()
                    || fs::read(&src).map_err(|e| e.to_string())?
                        != fs::read(&dest).map_err(|e| e.to_string())?))
        {
            return Err(format!("同名正则脚本 {} 已存在", name));
        }
        if ext == "js" {
            // 保留原有 JS 归档功能，不在启动器或酒馆中执行任意脚本。
            fs::copy(&src, &dest).map_err(|e| e.to_string())?;
            return Ok(());
        }
        let text = fs::read_to_string(&src).map_err(|e| e.to_string())?;
        let path = get_user_root_dir(&app).join("settings.json");
        let mut settings = crate::ui_themes::load_st_settings(&app, &path)?;
        let ids = prepare_scripts(&text, &mut settings)?;
        // 保留导入原件，单独记录新 ID，删除时不影响同名手工规则。
        let mapping = serde_json::to_string(&ids).map_err(|e| e.to_string())?;
        if !existing {
            crate::ui_themes::write_text_atomic(&dest, &text).map_err(|e| e.to_string())?;
        }
        let result = crate::ui_themes::write_text_atomic(&ids_path, &mapping)
            .map_err(|e| e.to_string())
            .and_then(|_| save_settings(&path, &settings));
        if result.is_err() {
            let _ = fs::remove_file(ids_path);
            if !existing {
                let _ = fs::remove_file(dest);
            }
        }
        result
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn delete_regex_scripts(
    app: AppHandle,
    state: tauri::State<'_, crate::types::ProcessState>,
    file_names: Vec<String>,
) -> Result<(), String> {
    let guard = state.kill_tx.lock().await;
    let running = guard.is_some();
    tokio::task::spawn_blocking(move || {
        let dir = get_regex_dir(&app);
        let path = get_user_root_dir(&app).join("settings.json");
        for name in file_names {
            validate_plain_name(&name)?;
            let target = dir.join(&name);
            let ids = regex_ids_path(&target);
            if name.to_ascii_lowercase().ends_with(".json") && ids.is_file() {
                if running {
                    return Err("请先停止酒馆，再删除正则".into());
                }
                let keys: Vec<String> =
                    serde_json::from_slice(&fs::read(&ids).map_err(|e| e.to_string())?)
                        .map_err(|e| e.to_string())?;
                let mut settings = crate::ui_themes::load_st_settings(&app, &path)?;
                if let Some(rules) = settings
                    .pointer_mut("/extension_settings/regex")
                    .and_then(|v| v.as_array_mut())
                {
                    let before = rules.len();
                    rules.retain(|rule| !keys.iter().any(|id| rule["id"] == *id));
                    if before != rules.len() {
                        save_settings(&path, &settings)?;
                    }
                }
                fs::remove_file(ids).map_err(|e| e.to_string())?;
            }
            if target.exists() {
                fs::remove_file(target).map_err(|e| e.to_string())?;
            }
        }
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}

// ── 在线预设导入（从 bytes）─────────────────────────────────

#[tauri::command]
pub async fn save_preset_from_bytes(
    app: AppHandle,
    bytes: Vec<u8>,
    category: String,
    file_name: String,
) -> Result<(), String> {
    // 安全检查
    validate_plain_name(&file_name)?;
    if !file_name.to_lowercase().ends_with(".json") {
        return Err("文件名必须以 .json 结尾".to_string());
    }
    if !PRESET_CATEGORIES.contains(&category.as_str()) {
        return Err(format!("不支持的预设类型: {}", category));
    }
    // 校验 JSON 内容合法性，避免把 HTML 错误页等损坏内容写入预设目录
    if let Err(e) = serde_json::from_slice::<serde_json::Value>(&bytes) {
        return Err(format!("预设内容不是合法 JSON: {}", e));
    }

    let actual_category = category.clone();

    let app_clone = app.clone();
    tokio::task::spawn_blocking(move || {
        let cat_dir = get_preset_category_dir(&app_clone, &actual_category);
        if !cat_dir.exists() {
            fs::create_dir_all(&cat_dir).map_err(|e| format!("创建目录失败: {}", e))?;
        }

        let dest = cat_dir.join(&file_name);
        if dest.exists() {
            return Err(format!("同名预设已存在：{}", file_name));
        }

        fs::write(&dest, &bytes).map_err(|e| format!("写入文件失败: {}", e))?;
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod regex_tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn import_is_disabled_keeps_user_rules_and_rejects_repeated_names() {
        let mut settings = json!({"extension_settings":{"regex":[{"id":"mine","scriptName":"old"}]}});
        let scripts = json!([
            {"scriptName":"new","id":"mine","findRegex":"a","replaceString":"b","placement":[2]},
            {"scriptName":"second","disabled":true,"findRegex":"a","replaceString":"b","placement":[1]}
        ]);
        let ids = prepare_scripts(&scripts.to_string(), &mut settings).unwrap();
        let rules = &settings["extension_settings"]["regex"];
        assert_eq!(ids.len(), 2);
        assert_eq!(rules[0]["id"], "mine");
        assert_ne!(ids[0], "mine");
        assert_eq!(rules[1]["disabled"], true);
        assert_eq!(rules[2]["disabled"], true);
        let before = settings.clone();
        assert!(prepare_scripts(&scripts.to_string(), &mut settings).is_err());
        assert!(prepare_scripts("{}", &mut settings).is_err());
        assert_eq!(settings, before);
    }
}
