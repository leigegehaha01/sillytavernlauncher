//! UI 美化包：内置多套 SillyTavern UI 主题，默认加载「星夜漫游」。
//! 主题文件写入 `default-user/themes/`，并更新 `settings.json` 的 `power_user.theme`。

use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ThemeVariant {
    id: String,
    label: String,
    theme_name: String,
    theme_file: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ThemePack {
    id: String,
    name: String,
    preview: String,
    variants: Vec<ThemeVariant>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ThemeManifest {
    default_pack: String,
    default_variant: String,
    packs: Vec<ThemePack>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ThemeVariantOut {
    pub id: String,
    pub label: String,
    pub theme_name: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ThemePackOut {
    pub id: String,
    pub name: String,
    pub preview: String,
    pub variants: Vec<ThemeVariantOut>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ThemeListResult {
    pub default_pack: String,
    pub default_variant: String,
    pub active_variant: String,
    pub active_theme_name: String,
    pub packs: Vec<ThemePackOut>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ThemeApplyResult {
    pub ok: bool,
    pub active_variant: String,
    pub active_pack: String,
    pub theme_name: String,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct UiThemeState {
    variant_id: String,
    pack_id: String,
    theme_name: String,
}

fn themes_root(app: &AppHandle) -> PathBuf {
    #[cfg(not(debug_assertions))]
    {
        if let Ok(resource_dir) = app.path().resource_dir() {
            let p = resource_dir.join("ui-themes");
            if p.join("manifest.json").exists() {
                return p;
            }
        }
    }
    let mut cwd = std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."));
    if cwd.ends_with("src-tauri") {
        cwd.push("resources/ui-themes");
    } else {
        cwd.push("src-tauri/resources/ui-themes");
    }
    if cwd.join("manifest.json").exists() {
        return cwd;
    }
    // 发布模式下兜底：可执行文件同级 resources
    if let Ok(exe) = std::env::current_exe() {
        let mut base = exe;
        base.pop();
        for rel in ["ui-themes", "resources/ui-themes"] {
            let p = base.join(rel);
            if p.join("manifest.json").exists() {
                return p;
            }
        }
    }
    cwd
}

fn read_manifest(app: &AppHandle) -> Result<ThemeManifest, String> {
    let root = themes_root(app);
    let text = fs::read_to_string(root.join("manifest.json"))
        .map_err(|e| format!("读取 UI 美化包清单失败: {e}"))?;
    serde_json::from_str(&text).map_err(|e| format!("解析 UI 美化包清单失败: {e}"))
}

fn ui_state_path(app: &AppHandle) -> PathBuf {
    crate::utils::get_config_path(app)
        .parent()
        .unwrap_or_else(|| Path::new("."))
        .join("ui_theme.json")
}

fn read_ui_state(app: &AppHandle) -> Option<UiThemeState> {
    let text = fs::read_to_string(ui_state_path(app)).ok()?;
    serde_json::from_str(&text).ok()
}

fn find_variant<'a>(manifest: &'a ThemeManifest, variant_id: &str) -> Option<(&'a ThemePack, &'a ThemeVariant)> {
    for pack in &manifest.packs {
        if let Some(v) = pack.variants.iter().find(|v| v.id == variant_id) {
            return Some((pack, v));
        }
    }
    None
}

/// 将主题 JSON 的全部字段（除 name 外）合并进 settings.power_user，并设置 power_user.theme。
///
/// SillyTavern 1.19 页面加载时只从 settings.json 的 power_user 读取色值 / 字号 / custom_css 等
/// 主题字段，并不会根据 `power_user.theme` 去主题目录反查主题文件（只有用户在 ST 界面里
/// 手动切换主题时才会执行 applyTheme 写回这些字段）。因此启动器必须像 ST 的 applyTheme 一样，
/// 把主题的每个字段都写入 power_user，否则 ST 仍显示默认样式。
pub fn merge_theme_into_settings(settings: &mut serde_json::Value, theme: &serde_json::Value) {
    if !settings.is_object() {
        *settings = serde_json::json!({});
    }
    let obj = settings.as_object_mut().unwrap();
    let power_user = obj
        .entry("power_user".to_string())
        .or_insert_with(|| serde_json::json!({}));
    if !power_user.is_object() {
        *power_user = serde_json::json!({});
    }
    let pu = power_user.as_object_mut().unwrap();
    if let Some(theme_obj) = theme.as_object() {
        for (k, v) in theme_obj {
            if k == "name" {
                continue;
            }
            pu.insert(k.clone(), v.clone());
        }
        if let Some(name) = theme_obj.get("name").and_then(|v| v.as_str()) {
            if !name.is_empty() {
                pu.insert("theme".to_string(), serde_json::Value::String(name.to_string()));
            }
        }
    }
}

/// 定位当前 SillyTavern 的默认 settings.json 模板（首次启动且用户还没有 settings.json 时用作底稿）。
pub(crate) fn find_st_default_settings(app: &AppHandle) -> Option<serde_json::Value> {
    let config = crate::config::read_app_config_from_disk(app);
    let version = config.sillytavern.version;
    let mut candidates: Vec<PathBuf> = Vec::new();
    if !version.path.is_empty() {
        candidates.push(PathBuf::from(&version.path).join("default/content/settings.json"));
    }
    if let Some(base) = crate::utils::get_config_path(app).parent() {
        if !version.version.is_empty() {
            candidates.push(
                base.join("sillytavern")
                    .join(&version.version)
                    .join("default/content/settings.json"),
            );
            candidates.push(
                base.join(format!("sillytavern-{}", version.version))
                    .join("default/content/settings.json"),
            );
        }
    }
    if let Ok(res) = app.path().resource_dir() {
        if !version.version.is_empty() {
            candidates.push(
                res.join(format!("sillytavern-{}", version.version))
                    .join("default/content/settings.json"),
            );
        }
    }
    let mut cwd = std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."));
    if cwd.ends_with("src-tauri") {
        cwd.pop();
    }
    if !version.version.is_empty() {
        candidates.push(
            cwd.join("src-tauri/resources")
                .join(format!("sillytavern-{}", version.version))
                .join("default/content/settings.json"),
        );
    }
    // The setup hook also runs on fresh installs before a version has been saved.
    if let Ok(bundled) = crate::sillytavern::get_bundled_tavern_path(app.clone()) {
        candidates.push(PathBuf::from(bundled).join("default/content/settings.json"));
    }
    for path in candidates {
        if let Ok(text) = fs::read_to_string(&path) {
            if let Ok(v) = serde_json::from_str::<serde_json::Value>(&text) {
                if v.is_object() {
                    return Some(v);
                }
            }
        }
    }
    None
}

/// Before the first server start, a theme or provider can already have created a
/// partial file. Fill missing defaults only on those files, never reset existing values.
pub(crate) fn complete_initial_settings(settings: &mut serde_json::Value, template: &serde_json::Value) {
    fn fill(target: &mut serde_json::Value, source: &serde_json::Value) {
        if let (Some(dst), Some(src)) = (target.as_object_mut(), source.as_object()) {
            for (key, value) in src {
                if let Some(old) = dst.get_mut(key) {
                    fill(old, value);
                } else {
                    dst.insert(key.clone(), value.clone());
                }
            }
        }
    }
    fill(settings, template);
}

pub(crate) fn load_st_settings(app: &AppHandle, path: &Path) -> Result<serde_json::Value, String> {
    let mut settings: serde_json::Value = match fs::read_to_string(path) {
        Ok(text) => serde_json::from_str(&text).map_err(|e| format!("settings.json 解析失败，已保留原文件: {e}"))?,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => serde_json::json!({}),
        Err(e) => return Err(format!("读取 settings.json 失败: {e}")),
    };
    let obj = settings.as_object().ok_or("settings.json 结构异常，已保留原文件")?;
    if obj.keys().all(|k| matches!(k.as_str(), "power_user" | "oai_settings" | "main_api" | "accountStorage" | "extension_settings")) {
        if let Some(template) = find_st_default_settings(app) {
            complete_initial_settings(&mut settings, &template);
        }
    }
    Ok(settings)
}

pub(crate) fn write_text_atomic(path: &Path, text: &str) -> std::io::Result<()> {
    use std::io::Write;
    let tmp = path.with_extension(format!("{}.tmp", uuid::Uuid::new_v4()));
    let mut options = fs::OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let mut file = options.open(&tmp)?;
    let result = file.write_all(text.as_bytes()).and_then(|_| file.sync_all());
    drop(file);
    let result = result.and_then(|_| fs::rename(&tmp, path));
    // A locked destination on Windows must never cause us to delete the original.
    if result.is_err() { let _ = fs::remove_file(tmp); }
    result
}

fn b64(input: &[u8]) -> String {
    const T: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity((input.len() + 2) / 3 * 4);
    let mut i = 0;
    while i < input.len() {
        let b0 = input[i] as u32;
        let b1 = if i + 1 < input.len() { input[i + 1] as u32 } else { 0 };
        let b2 = if i + 2 < input.len() { input[i + 2] as u32 } else { 0 };
        let n = (b0 << 16) | (b1 << 8) | b2;
        out.push(T[((n >> 18) & 63) as usize] as char);
        out.push(T[((n >> 12) & 63) as usize] as char);
        out.push(if i + 1 < input.len() { T[((n >> 6) & 63) as usize] as char } else { '=' });
        out.push(if i + 2 < input.len() { T[(n & 63) as usize] as char } else { '=' });
        i += 3;
    }
    out
}

/// 将内置的全部美化主题安装到 SillyTavern 主题目录，并把选中的主题设为当前主题。
fn apply_variant_inner(app: &AppHandle, manifest: &ThemeManifest, variant_id: &str) -> Result<ThemeApplyResult, String> {
    let (pack, variant) = find_variant(manifest, variant_id)
        .ok_or_else(|| format!("未找到 UI 主题: {variant_id}"))?;
    let root = themes_root(app);
    let data_dir = crate::utils::get_st_data_dir(app);
    let user_dir = data_dir.join("default-user");
    let themes_dir = user_dir.join("themes");
    fs::create_dir_all(&themes_dir).map_err(|e| format!("创建主题目录失败: {e}"))?;

    // 安装全部内置主题（小文件，便于在 SillyTavern 主题列表里自由切换）
    let mut selected_theme: Option<serde_json::Value> = None;
    for p in &manifest.packs {
        for v in &p.variants {
            let src = root.join(&v.theme_file);
            let content = fs::read_to_string(&src)
                .map_err(|e| format!("读取主题文件失败 {}: {e}", v.theme_file))?;
            if v.id == variant_id {
                selected_theme = serde_json::from_str(&content).ok();
            }
            let file_name = if v.id == "pixel_tavern" {
                "像素酒馆.json".to_string()
            } else {
                format!("launcher_{}.json", v.id)
            };
            let dst = themes_dir.join(file_name);
            fs::write(&dst, content).map_err(|e| format!("写入主题失败 {}: {e}", dst.display()))?;
            if v.id == "pixel_tavern" {
                let _ = fs::remove_file(themes_dir.join("launcher_pixel_tavern.json"));
            }
        }
    }
    let theme_value = selected_theme.ok_or_else(|| format!("解析主题文件失败: {}", variant.theme_file))?;
    let selected_name = theme_value
        .get("name")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
        .unwrap_or_else(|| variant.theme_name.clone());

    // 更新 settings.json 中当前主题：同步写入主题的全部字段（色值 / custom_css / 布局等）
    let settings_path = user_dir.join("settings.json");
    let mut settings = load_st_settings(app, &settings_path)?;
    merge_theme_into_settings(&mut settings, &theme_value);
    let settings_text = serde_json::to_string_pretty(&settings).map_err(|e| e.to_string())?;
    write_text_atomic(&settings_path, &settings_text)
        .map_err(|e| format!("写入 settings.json 失败: {e}"))?;

    // 记录启动器选择
    let state = UiThemeState {
        variant_id: variant.id.clone(),
        pack_id: pack.id.clone(),
        theme_name: selected_name.clone(),
    };
    let state_path = ui_state_path(app);
    if let Some(parent) = state_path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    if let Ok(text) = serde_json::to_string_pretty(&state) {
        let _ = fs::write(&state_path, text);
    }

    Ok(ThemeApplyResult {
        ok: true,
        active_variant: variant.id.clone(),
        active_pack: pack.id.clone(),
        theme_name: selected_name,
        message: format!("已应用「{} · {}」，重启或刷新 SillyTavern 后生效", pack.name, variant.label),
    })
}

/// 首次启动默认加载「星夜漫游」；之后每次启动同步上次在启动器里选择的主题。
pub fn ensure_default_theme(app: &AppHandle) -> Result<ThemeApplyResult, String> {
    let manifest = read_manifest(app)?;
    let variant_id = match read_ui_state(app) {
        Some(state) if find_variant(&manifest, &state.variant_id).is_some() => state.variant_id,
        _ => manifest.default_variant.clone(),
    };
    apply_variant_inner(app, &manifest, &variant_id)
}

/// 读取内置主题 JSON（供像素酒馆登录时同步使用增强版像素酒馆主题）
pub fn bundled_theme_json(app: &AppHandle, variant_id: &str) -> Option<serde_json::Value> {
    let manifest = read_manifest(app).ok()?;
    let (_, variant) = find_variant(&manifest, variant_id)?;
    let root = themes_root(app);
    let text = fs::read_to_string(root.join(&variant.theme_file)).ok()?;
    serde_json::from_str(&text).ok()
}

#[tauri::command]
pub fn ui_themes_list(app: AppHandle) -> Result<ThemeListResult, String> {
    let manifest = read_manifest(&app)?;
    let root = themes_root(&app);
    let mut packs = Vec::with_capacity(manifest.packs.len());
    for p in &manifest.packs {
        let preview_path = root.join(&p.preview);
        let preview = match fs::read(&preview_path) {
            Ok(bytes) => format!("data:image/jpeg;base64,{}", b64(&bytes)),
            Err(_) => String::new(),
        };
        packs.push(ThemePackOut {
            id: p.id.clone(),
            name: p.name.clone(),
            preview,
            variants: p
                .variants
                .iter()
                .map(|v| ThemeVariantOut {
                    id: v.id.clone(),
                    label: v.label.clone(),
                    theme_name: v.theme_name.clone(),
                })
                .collect(),
        });
    }
    let state = read_ui_state(&app);
    let active_variant = state
        .as_ref()
        .map(|s| s.variant_id.clone())
        .filter(|id| find_variant(&manifest, id).is_some())
        .unwrap_or_else(|| manifest.default_variant.clone());
    let active_theme_name = find_variant(&manifest, &active_variant)
        .map(|(_, v)| v.theme_name.clone())
        .unwrap_or_default();
    Ok(ThemeListResult {
        default_pack: manifest.default_pack.clone(),
        default_variant: manifest.default_variant.clone(),
        active_variant,
        active_theme_name,
        packs,
    })
}

#[tauri::command]
pub fn ui_theme_apply(app: AppHandle, variant_id: String) -> Result<ThemeApplyResult, String> {
    let manifest = read_manifest(&app)?;
    apply_variant_inner(&app, &manifest, &variant_id)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn themes_dir() -> PathBuf {
        PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("resources/ui-themes")
    }

    #[test]
    fn merge_theme_writes_all_power_user_fields() {
        let theme: serde_json::Value = serde_json::from_str(
            &fs::read_to_string(themes_dir().join("themes/pixel_tavern.json")).unwrap(),
        )
        .unwrap();
        let mut settings = serde_json::json!({
            "firstRun": false,
            "power_user": { "auto_connect": true, "theme": "Default (Dark) 1.7.1" }
        });
        merge_theme_into_settings(&mut settings, &theme);
        assert_eq!(settings["firstRun"], serde_json::json!(false));
        let pu = settings["power_user"].as_object().unwrap();
        assert_eq!(pu.get("auto_connect"), Some(&serde_json::json!(true)));
        assert_eq!(pu.get("theme"), Some(&serde_json::json!("像素酒馆")));
        for (k, v) in theme.as_object().unwrap() {
            if k == "name" {
                continue;
            }
            assert_eq!(pu.get(k), Some(v), "theme field not merged: {k}");
        }
        assert!(!pu["custom_css"].as_str().unwrap().is_empty());
        assert!(!pu.contains_key("name"));
    }

    #[test]
    fn every_bundled_theme_has_matching_name() {
        let manifest: ThemeManifest =
            serde_json::from_str(&fs::read_to_string(themes_dir().join("manifest.json")).unwrap())
                .unwrap();
        for pack in &manifest.packs {
            for v in &pack.variants {
                let theme: serde_json::Value =
                    serde_json::from_str(&fs::read_to_string(themes_dir().join(&v.theme_file)).unwrap())
                        .unwrap();
                assert_eq!(
                    theme.get("name").and_then(|n| n.as_str()),
                    Some(v.theme_name.as_str()),
                    "theme name mismatch for {}",
                    v.id
                );
            }
        }
    }
}
