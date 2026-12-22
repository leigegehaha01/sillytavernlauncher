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
    for p in &manifest.packs {
        for v in &p.variants {
            let src = root.join(&v.theme_file);
            let content = fs::read_to_string(&src)
                .map_err(|e| format!("读取主题文件失败 {}: {e}", v.theme_file))?;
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

    // 更新 settings.json 中当前主题
    let settings_path = user_dir.join("settings.json");
    let mut settings: serde_json::Value = if settings_path.exists() {
        let text = fs::read_to_string(&settings_path).map_err(|e| format!("读取 settings.json 失败: {e}"))?;
        serde_json::from_str(&text).unwrap_or_else(|_| serde_json::json!({}))
    } else {
        serde_json::json!({})
    };
    if !settings.is_object() {
        settings = serde_json::json!({});
    }
    let obj = settings.as_object_mut().unwrap();
    let power_user = obj
        .entry("power_user".to_string())
        .or_insert_with(|| serde_json::json!({}));
    if !power_user.is_object() {
        *power_user = serde_json::json!({});
    }
    power_user
        .as_object_mut()
        .unwrap()
        .insert("theme".to_string(), serde_json::Value::String(variant.theme_name.clone()));
    let settings_text = serde_json::to_string_pretty(&settings).map_err(|e| e.to_string())?;
    fs::write(&settings_path, settings_text).map_err(|e| format!("写入 settings.json 失败: {e}"))?;

    // 记录启动器选择
    let state = UiThemeState {
        variant_id: variant.id.clone(),
        pack_id: pack.id.clone(),
        theme_name: variant.theme_name.clone(),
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
        theme_name: variant.theme_name.clone(),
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
