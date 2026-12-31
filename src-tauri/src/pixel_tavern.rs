// ═════════════════════════════════════════════════════════════════════════════
// 像素酒馆（chat.xstavern.com）集成模块
//
//  1. 账户登录（同一账号同时登录像素酒馆网页端 + 酒馆专属大模型 deepseektavern）
//  2. 角色卡集市：列表 / 分类 / 标签 / 系列 / 详情 / 一键导入 SillyTavern
//     （角色卡 PNG + 世界书 + 正则 + 预设）
//  3. SillyTavern 集成：聊天 API / TTS / 图片生成 / 像素酒馆主题 / ST 代码补丁
//  4. 常用插件一键安装
//  5. 多 API 供应商管理（OpenAI Chat Completions / OpenAI Responses / Anthropic / Google）
//  6. 打开内置网页窗口（像素酒馆网页端 / SillyTavern Wiki 等）
// ═════════════════════════════════════════════════════════════════════════════

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, OnceLock};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tokio::sync::OnceCell as TokioOnceCell;
use serde_json::{json, Value};
use tauri::{AppHandle, Manager};

const CHAT_BASE: &str = "https://chat.xstavern.com";
const TAVERN_BASE: &str = "https://deepseektavern.com";
/// 下载 / 导入角色卡前要求像素酒馆账户余额必须大于该值（元 / balance_usd 单位）
pub const MIN_MARKET_BALANCE: f64 = 3.0;
const MARKET_BALANCE_LOW_PREFIX: &str = "BALANCE_LOW";

fn balance_low_error(balance: f64, required: f64) -> String {
    format!("{}|{:.2}|{:.2}", MARKET_BALANCE_LOW_PREFIX, balance, required)
}

fn save_session_file(app: &AppHandle, session: &PtSessionFile) {
    if let Ok(txt) = serde_json::to_string_pretty(session) {
        let _ = write_private_file(&session_path(app), &txt);
    }
}

/// 从服务端刷新当前登录会话与最新余额；cookie 失效时返回 Err。
async fn ensure_market_balance(app: &AppHandle) -> Result<f64, String> {
    let mut session = load_session(app)
        .filter(|s| !s.cookie.is_empty())
        .ok_or_else(|| "请先登录像素酒馆账号后再下载或导入角色卡（登录入口：API 连接 → 像素酒馆账户）".to_string())?;
    let client = build_client(app, 12)?;
    let resp = client
        .get(format!("{}/api/session", CHAT_BASE))
        .header("Cookie", &session.cookie)
        .header("Accept", "application/json")
        .send()
        .await
        .map_err(|e| format!("校验像素酒馆余额失败，请检查网络后重试: {}", e))?;
    let status = resp.status();
    let body: Value = resp.json().await.unwrap_or(Value::Null);
    if status == reqwest::StatusCode::UNAUTHORIZED
        || status == reqwest::StatusCode::FORBIDDEN
        || !body.get("success").and_then(|v| v.as_bool()).unwrap_or(false)
    {
        return Err("像素酒馆登录状态已失效，请重新登录像素酒馆账号后再下载或导入角色卡".to_string());
    }
    if let Some(bal) = body
        .get("user")
        .and_then(|u| u.get("balance_usd"))
        .and_then(|v| v.as_f64())
    {
        session.balance_usd = bal;
        save_session_file(app, &session);
    }
    let balance = session.balance_usd;
    if balance <= MIN_MARKET_BALANCE {
        return Err(balance_low_error(balance, MIN_MARKET_BALANCE));
    }
    Ok(balance)
}

// ─────────────────────────────────────────────────────────────────────────────
// 路径 & HTTP 基础
// ─────────────────────────────────────────────────────────────────────────────

fn config_dir(app: &AppHandle) -> PathBuf {
    crate::utils::get_config_path(app)
        .parent()
        .unwrap_or(&PathBuf::from("."))
        .to_path_buf()
}

fn session_path(app: &AppHandle) -> PathBuf {
    config_dir(app).join("pt_session.json")
}

fn providers_path(app: &AppHandle) -> PathBuf {
    config_dir(app).join("providers.json")
}

fn build_client(app: &AppHandle, timeout_secs: u64) -> Result<reqwest::Client, String> {
    let config = crate::config::read_app_config_from_disk(app);
    let mut builder = reqwest::Client::builder()
        .timeout(Duration::from_secs(timeout_secs))
        .user_agent("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) TavernDeepseekLauncher/2.0");
    if config.network_proxy.mode == crate::types::ProxyMode::Custom
        && !config.network_proxy.host.is_empty()
    {
        let proxy_url = format!(
            "http://{}:{}",
            config.network_proxy.host, config.network_proxy.port
        );
        if let Ok(proxy) = reqwest::Proxy::all(&proxy_url) {
            builder = builder.proxy(
                proxy.no_proxy(reqwest::NoProxy::from_string("localhost,127.0.0.1,::1")),
            );
        }
    }
    builder.build().map_err(|e| format!("创建 HTTP 客户端失败: {}", e))
}

fn write_private_file(path: &Path, content: &str) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("创建目录失败: {e}"))?;
    }
    crate::ui_themes::write_text_atomic(path, content)
        .map_err(|e| format!("写入 {:?} 失败: {e}", path))
}

// ─────────────────────────────────────────────────────────────────────────────
// 通用：打开内置网页窗口
// ─────────────────────────────────────────────────────────────────────────────

#[tauri::command]
pub async fn pt_open_web_window(
    app: AppHandle,
    url: String,
    title: Option<String>,
    label: Option<String>,
    width: Option<f64>,
    height: Option<f64>,
) -> Result<(), String> {
    use tauri::{WebviewUrl, WebviewWindowBuilder};

    let parsed: tauri::Url = url.parse().map_err(|e| format!("URL 解析失败: {}", e))?;
    if parsed.scheme() != "https" && parsed.scheme() != "http" {
        return Err("只允许打开 http/https 网址".to_string());
    }
    let label = label.unwrap_or_else(|| "pt-web".to_string());
    if let Some(existing) = app.get_webview_window(&label) {
        let _ = existing.navigate(parsed);
        let _ = existing.set_focus();
        return Ok(());
    }
    let window_title = title.unwrap_or_else(|| "像素酒馆".to_string());
    let w = width.unwrap_or(1280.0);
    let h = height.unwrap_or(860.0);
    WebviewWindowBuilder::new(&app, &label, WebviewUrl::External(parsed))
        .title(window_title)
        .inner_size(w, h)
        .min_inner_size(900.0, 600.0)
        .resizable(true)
        .focused(true)
        .center()
        .build()
        .map_err(|e| format!("创建窗口失败: {}", e))?;
    Ok(())
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. 账户登录（chat.xstavern.com + deepseektavern.com 同账号）
// ─────────────────────────────────────────────────────────────────────────────

#[derive(Debug, Serialize, Deserialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
struct PtSessionFile {
    cookie: String,
    #[serde(default = "default_true")]
    launcher_key_ready: bool,
    username: String,
    display_name: String,
    balance_usd: f64,
    expires_at: i64,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct PtAccountInfo {
    pub logged_in: bool,
    pub username: String,
    pub display_name: String,
    pub balance_usd: f64,
    pub expires_at: i64,
    pub has_api_key: bool,
    pub api_key_masked: String,
}

fn load_session(app: &AppHandle) -> Option<PtSessionFile> {
    let raw = fs::read_to_string(session_path(app)).ok()?;
    serde_json::from_str::<PtSessionFile>(&raw).ok()
}

fn mask_key(key: &str) -> String {
    if key.is_empty() {
        return String::new();
    }
    if key.len() <= 10 {
        return "****".to_string();
    }
    format!("{}****{}", &key[..4], &key[key.len() - 4..])
}

fn extract_cookies(resp: &reqwest::Response) -> String {
    resp.headers()
        .get_all(reqwest::header::SET_COOKIE)
        .iter()
        .filter_map(|v| v.to_str().ok())
        .filter_map(|s| s.split(';').next())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join("; ")
}

async fn build_account_info(app: &AppHandle, session: Option<PtSessionFile>) -> PtAccountInfo {
    let providers = load_providers(app).await.unwrap_or_default();
    let p = providers.providers.iter().find(|p| p.id == "deepseek_tavern")
        .filter(|_| session.as_ref().is_some_and(|s| s.launcher_key_ready));
    let key = p.map(|p| p.api_key.clone()).unwrap_or_default();
    match session {
        Some(s) if !s.cookie.is_empty() => PtAccountInfo {
            logged_in: true,
            username: s.username,
            display_name: s.display_name,
            balance_usd: s.balance_usd,
            expires_at: s.expires_at,
            has_api_key: !key.is_empty() && !key.contains('*'),
            api_key_masked: mask_key(&key),
        },
        _ => PtAccountInfo {
            logged_in: false,
            username: String::new(),
            display_name: String::new(),
            balance_usd: 0.0,
            expires_at: 0,
            has_api_key: !key.is_empty() && !key.contains('*'),
            api_key_masked: mask_key(&key),
        },
    }
}

/// 用同账号登录 deepseektavern.com New API，返回 (session_cookie, user_id, display_name)
async fn login_tavern_newapi(
    client: &reqwest::Client,
    username: &str,
    password: &str,
) -> Result<(String, String, String), String> {
    let resp = client
        .post(format!("{}/api/user/login", TAVERN_BASE))
        .json(&json!({ "username": username, "password": password }))
        .send()
        .await
        .map_err(|e| format!("酒馆专属大模型登录请求失败: {}", e))?;
    let cookie_header = extract_cookies(&resp);
    // 只要 session=... 部分
    let session_cookie = cookie_header
        .split(';')
        .map(|s| s.trim())
        .find_map(|s| s.strip_prefix("session="))
        .unwrap_or("")
        .to_string();
    let text = resp.text().await.unwrap_or_default();
    let body: Value = serde_json::from_str(&text).unwrap_or(Value::Null);
    if body.get("success").and_then(|v| v.as_bool()).unwrap_or(false) {
        let data = body.get("data").cloned().unwrap_or(Value::Null);
        let uid = data
            .get("id")
            .map(|v| v.as_u64().map(|n| n.to_string()).unwrap_or_else(|| v.to_string()))
            .unwrap_or_default();
        let name = data
            .get("display_name")
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty())
            .or_else(|| data.get("username").and_then(|v| v.as_str()))
            .unwrap_or(username)
            .to_string();
        Ok((session_cookie, uid, name))
    } else {
        let msg = body
            .get("message")
            .and_then(|m| m.as_str())
            .filter(|m| !m.is_empty())
            .unwrap_or("酒馆专属大模型登录失败");
        Err(msg.to_string())
    }
}

/// 通过 New API 管理接口获取完整 API Key。
/// 启动器固定使用名为 `launch-tavern-chat` 的令牌（与网页端注册时创建的 `open-tavern-chat` 区分）；
/// 不存在时自动创建，然后读取完整 Key。
async fn list_tavern_tokens(
    client: &reqwest::Client,
    session_cookie: &str,
    user_id: &str,
) -> Result<Vec<Value>, String> {
    let list_url = format!("{}/api/token/?p=1&size=100", TAVERN_BASE);
    let resp = client
        .get(&list_url)
        .header("Cookie", format!("session={}", session_cookie))
        .header("New-Api-User", user_id)
        .send()
        .await
        .map_err(|e| format!("获取令牌列表失败: {}", e))?;
    let body: Value = resp.json().await.unwrap_or(Value::Null);
    if !body.get("success").and_then(|v| v.as_bool()).unwrap_or(false) {
        return Err("获取令牌列表失败".to_string());
    }
    let items: Vec<Value> = body
        .get("data")
        .and_then(|d| d.get("items").or(Some(d)))
        .and_then(|d| d.as_array())
        .cloned()
        .unwrap_or_default();
    Ok(items)
}

async fn fetch_tavern_api_key(
    client: &reqwest::Client,
    session_cookie: &str,
    user_id: &str,
) -> Result<String, String> {
    if session_cookie.is_empty() || user_id.is_empty() {
        return Err("未取得酒馆大模型登录会话".to_string());
    }
    const TOKEN_NAME: &str = "launch-tavern-chat";

    let mut tokens = list_tavern_tokens(client, session_cookie, user_id).await?;
    let find_target = |list: &Vec<Value>| -> Option<u64> {
        list.iter()
            .find(|it| {
                it.get("name").and_then(|v| v.as_str()) == Some(TOKEN_NAME)
                    && it.get("status").and_then(|v| v.as_i64()).unwrap_or(1) == 1
            })
            .and_then(|it| it.get("id").and_then(|v| v.as_u64()))
    };
    let mut target_id = find_target(&tokens);

    if target_id.is_none() {
        // 不存在（或全部被禁用）→ 自动创建 launch-tavern-chat（与网页端 open-tavern-chat 区分）
        let create_body = json!({
            "name": TOKEN_NAME,
            "remain_quota": 0,
            "unlimited_quota": true,
            "expired_time": -1
        });
        let created = client
            .post(format!("{}/api/token/", TAVERN_BASE))
            .header("Cookie", format!("session={}", session_cookie))
            .header("New-Api-User", user_id)
            .header("Content-Type", "application/json")
            .json(&create_body)
            .send()
            .await
            .map_err(|e| format!("创建启动器令牌失败: {}", e))?;
        let cb: Value = created.json().await.unwrap_or(Value::Null);
        if !cb.get("success").and_then(|v| v.as_bool()).unwrap_or(false) {
            // 部分账号无权限创建无限额度令牌时，退回默认额度创建
            let fallback = client
                .post(format!("{}/api/token/", TAVERN_BASE))
                .header("Cookie", format!("session={}", session_cookie))
                .header("New-Api-User", user_id)
                .header("Content-Type", "application/json")
                .json(&json!({ "name": TOKEN_NAME, "remain_quota": 0, "expired_time": -1 }))
                .send()
                .await
                .map_err(|e| format!("创建启动器令牌失败: {}", e))?;
            let fb: Value = fallback.json().await.unwrap_or(Value::Null);
            if !fb.get("success").and_then(|v| v.as_bool()).unwrap_or(false) {
                let msg = fb.get("message").and_then(|m| m.as_str()).unwrap_or("创建启动器令牌失败");
                return Err(msg.to_string());
            }
        }
        tokens = list_tavern_tokens(client, session_cookie, user_id).await?;
        target_id = find_target(&tokens);
        if target_id.is_none() {
            return Err("无法在令牌列表中找到新建的 launch-tavern-chat".to_string());
        }
    }

    let id = target_id.unwrap();
    // 通过 New API 的 /api/token/{id}/key 获取完整 Key（列表里的 key 是掩码）
    let key_url = format!("{}/api/token/{}/key", TAVERN_BASE, id);
    if let Ok(r) = client
        .post(&key_url)
        .header("Cookie", format!("session={}", session_cookie))
        .header("New-Api-User", user_id)
        .header("Content-Type", "application/json")
        .send()
        .await
    {
        let jb: Value = r.json().await.unwrap_or(Value::Null);
        if jb.get("success").and_then(|v| v.as_bool()).unwrap_or(false) {
            if let Some(k) = jb.get("data").and_then(|d| d.get("key")).and_then(|v| v.as_str()) {
                if !k.is_empty() {
                    return Ok(normalize_sk_key(k));
                }
            }
        }
    }
    if let Some(it) = tokens.iter().find(|it| it.get("id").and_then(|v| v.as_u64()) == Some(id)) {
        if let Some(k) = it.get("key").and_then(|v| v.as_str()) {
            if !k.contains('*') && k.len() >= 16 {
                return Ok(normalize_sk_key(k));
            }
        }
    }
    Err("获取 launch-tavern-chat 完整密钥失败".to_string())
}

fn normalize_sk_key(key: &str) -> String {
    let k = key.trim();
    if k.starts_with("sk-") {
        k.to_string()
    } else {
        format!("sk-{}", k)
    }
}

#[tauri::command]
pub async fn pt_login(app: AppHandle, username: String, password: String) -> Result<PtAccountInfo, String> {
    let client = build_client(&app, 20)?;

    // ① 登录像素酒馆网页端（auth.php）
    let resp = client
        .post(format!("{}/api/auth.php?action=login", CHAT_BASE))
        .json(&json!({ "username": username, "password": password }))
        .send()
        .await
        .map_err(|e| format!("像素酒馆登录请求失败: {}", e))?;
    let cookie_header = extract_cookies(&resp);
    let text = resp.text().await.unwrap_or_default();
    let body: Value = serde_json::from_str(&text).unwrap_or(Value::Null);
    if !(body.get("success").and_then(|v| v.as_bool()).unwrap_or(false)) {
        let code = body.get("code").and_then(|v| v.as_str()).unwrap_or("");
        let err = body.get("error").and_then(|v| v.as_str()).unwrap_or("");
        let mapped = match if code.is_empty() { err } else { code } {
            "invalid_credentials" => "用户名或密码错误，或账号已被禁用",
            "device_limit" => "登录设备数量已达上限，请退出不再使用的设备后重试",
            "concurrent_update" => "登录请求冲突，请稍后重试",
            "rate_limited" => "操作过于频繁，请稍后再试",
            "account_rate_limited" => "登录请求过于频繁，请稍后再试",
            "account_upstream_unavailable" => "账户服务暂时不可用，请稍后再试",
            _ => "",
        };
        let msg = body
            .get("message")
            .and_then(|m| m.as_str())
            .filter(|m| !m.is_empty())
            .or(if mapped.is_empty() { None } else { Some(mapped) })
            .or_else(|| if err.is_empty() { None } else { Some(err) })
            .unwrap_or("像素酒馆账号或密码错误");
        return Err(msg.to_string());
    }
    let cookie = cookie_header
        .split(';')
        .map(|s| s.trim())
        .find(|s| s.starts_with("__Host-pt_session=") || s.starts_with("pt_session="))
        .or_else(|| cookie_header.split(';').next().map(|s| s.trim()))
        .unwrap_or("")
        .to_string();
    let user = body.get("user").cloned().unwrap_or(Value::Null);
    let display_name = user
        .get("display_name")
        .and_then(|v| v.as_str())
        .unwrap_or(&username)
        .to_string();
    let balance = user.get("balance_usd").and_then(|v| v.as_f64()).unwrap_or(0.0);
    let expires_at = body.get("expiresAt").and_then(|v| v.as_i64()).unwrap_or(0);

    if cookie.is_empty() { return Err("像素酒馆未返回有效登录会话".into()); }
    let mut session = PtSessionFile {
        cookie,
        launcher_key_ready: false,
        username: username.clone(),
        display_name: display_name.clone(),
        balance_usd: balance,
        expires_at,
    };


    // ② 用同一账号登录酒馆专属大模型（deepseektavern New API）并获取 API Key
    let mut api_key_note = String::new();
    match login_tavern_newapi(&client, &username, &password).await {
        Ok((ds_cookie, uid, _)) => match fetch_tavern_api_key(&client, &ds_cookie, &uid).await {
            Ok(key) if !key.is_empty() && !key.contains('*') => {
                match upsert_tavern_provider(&app, &key).await {
                    Ok(()) => session.launcher_key_ready = true,
                    Err(e) => api_key_note = format!("（保存 API Key 失败: {}）", e),
                }
            }
            Ok(_) => {
                api_key_note = "（未找到可用 API 令牌，请到酒馆专属大模型网站令牌管理创建）".to_string();
            }
            Err(e) => api_key_note = format!("（获取 API Key 失败: {}）", e),
        },
        Err(e) => api_key_note = format!("（{}）", e),
    }
    let session_str = serde_json::to_string_pretty(&session).map_err(|e| e.to_string())?;
    write_private_file(&session_path(&app), &session_str)?;
    if session.launcher_key_ready && crate::config::read_app_config_from_disk(&app).pixel_tavern.auto_apply_api {
        if let Err(e) = pt_apply_to_st(app.clone()).await {
            tracing::warn!("登录后自动配置失败，请在 API 页手动应用: {}", e);
        }
    }
    tracing::info!("像素酒馆登录成功 {}", api_key_note);

    Ok(build_account_info(&app, Some(session)).await)
}

#[tauri::command]
pub async fn pt_session_status(app: AppHandle) -> Result<PtAccountInfo, String> {
    // 有保存的会话时向服务器校验一次（cookie 失效则视为未登录）
    let saved = load_session(&app);
    if let Some(ref s) = saved {
        if !s.cookie.is_empty() {
            let client = build_client(&app, 8)?;
            match client
                .get(format!("{}/api/session", CHAT_BASE))
                .header("Cookie", &s.cookie)
                .send()
                .await
            {
                Ok(resp) if resp.status().is_success() => {
                    let body: Value = resp.json().await.unwrap_or(Value::Null);
                    if body.get("success").and_then(|v| v.as_bool()).unwrap_or(false) {
                        let mut refreshed = s.clone();
                        if let Some(bal) = body
                            .get("user")
                            .and_then(|u| u.get("balance_usd"))
                            .and_then(|v| v.as_f64())
                        {
                            refreshed.balance_usd = bal;
                            // A slow status check must not replace a more recent login or logout.
                            if load_session(&app).as_ref().is_some_and(|cur| cur.cookie == s.cookie) {
                                save_session_file(&app, &refreshed);
                            }
                        }
                        return Ok(build_account_info(&app, Some(refreshed)).await);
                    }
                }
                _ => {}
            }
            // 校验失败：保留本地会话但标记未登录（不删除文件，方便下次重试）
            return Ok(build_account_info(&app, None).await);
        }
    }
    Ok(build_account_info(&app, None).await)
}

#[tauri::command]
pub async fn pt_logout(app: AppHandle) -> Result<(), String> {
    let _ = fs::remove_file(session_path(&app));
    Ok(())
}

// ─────────────────────────────────────────────────────────────────────────────
// 2. 角色卡集市
// ─────────────────────────────────────────────────────────────────────────────

async fn pt_get_json(app: &AppHandle, url: &str, with_cookie: bool) -> Result<Value, String> {
    let client = build_client(app, 25)?;
    let mut req = client.get(url).header("Accept", "application/json");
    if with_cookie {
        if let Some(s) = load_session(app) {
            if !s.cookie.is_empty() {
                req = req.header("Cookie", s.cookie);
            }
        }
    }
    let resp = req.send().await.map_err(|e| format!("请求像素酒馆失败: {}", e))?;
    let status = resp.status();
    let text = resp.text().await.unwrap_or_default();
    let body: Value = serde_json::from_str(&text).unwrap_or(Value::Null);
    if !status.is_success() {
        let msg = body
            .get("message")
            .or_else(|| body.get("error"))
            .and_then(|m| m.as_str())
            .unwrap_or("请求失败");
        return Err(format!("像素酒馆返回错误 (HTTP {}): {}", status.as_u16(), msg));
    }
    if body.is_null() {
        return Err("像素酒馆返回了无法解析的内容".to_string());
    }
    Ok(body)
}

#[tauri::command]
pub async fn pt_market_list(
    app: AppHandle,
    page: Option<u32>,
    category: Option<String>,
    tag: Option<String>,
    series: Option<String>,
    sort: Option<String>,
    nsfw: Option<bool>,
    origin: Option<String>,
) -> Result<Value, String> {
    let mut params = vec![
        ("action", "list".to_string()),
        ("page", page.unwrap_or(1).max(1).to_string()),
        ("origin", origin.unwrap_or_else(|| "original".to_string())),
        ("sort", sort.unwrap_or_else(|| "popular".to_string())),
    ];
    if let Some(c) = category.filter(|s| !s.is_empty()) { params.push(("category", c)); }
    if let Some(t) = tag.filter(|s| !s.is_empty()) { params.push(("tag", t)); }
    if let Some(s) = series.filter(|s| !s.is_empty()) { params.push(("series", s)); }
    if nsfw.unwrap_or(false) { params.push(("nsfw", "1".to_string())); }
    let qs = params.iter().map(|(k, v)| format!("{}={}", k, url_encode(v))).collect::<Vec<_>>().join("&");
    let url = format!("{}/api/marketplace.php?{}", CHAT_BASE, qs);
    pt_get_json(&app, &url, false).await
}

#[tauri::command]
pub async fn pt_market_meta(
    app: AppHandle,
    kind: String,
    nsfw: Option<bool>,
    origin: Option<String>,
) -> Result<Value, String> {
    let origin = origin.unwrap_or_else(|| "original".to_string());
    let mut qs = format!("action={}&origin={}", url_encode(&kind), url_encode(&origin));
    if nsfw.unwrap_or(false) { qs.push_str("&nsfw=1"); }
    let url = format!("{}/api/marketplace.php?{}", CHAT_BASE, qs);
    pt_get_json(&app, &url, false).await
}

#[tauri::command]
pub async fn pt_market_detail(app: AppHandle, slug: String, nsfw: Option<bool>) -> Result<Value, String> {
    let mut url = format!(
        "{}/api/marketplace.php?action=detail&slug={}",
        CHAT_BASE,
        url_encode(&slug)
    );
    if nsfw.unwrap_or(false) { url.push_str("&nsfw=1"); }
    pt_get_json(&app, &url, false).await
}

fn url_encode(s: &str) -> String {
    let mut out = String::new();
    for b in s.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => out.push(b as char),
            _ => out.push_str(&format!("%{:02X}", b)),
        }
    }
    out
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PtImportOptions {
    #[serde(default = "default_true")]
    pub card: bool,
    #[serde(default = "default_true")]
    pub worldbook: bool,
    #[serde(default = "default_true")]
    pub regex: bool,
    #[serde(default = "default_true")]
    pub preset: bool,
}
fn default_true() -> bool { true }

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PtImportResult {
    pub card_path: String,
    pub card_name: String,
    pub world_name: String,
    pub regex_count: usize,
    pub preset_name: String,
    pub warnings: Vec<String>,
}

async fn download_market_file(
    client: &reqwest::Client,
    cookie: &str,
    slug: &str,
    format: &str,
    nsfw: bool,
) -> Result<Vec<u8>, String> {
    let mut url = format!(
        "{}/api/marketplace.php?action=download&format={}&slug={}",
        CHAT_BASE, format, url_encode(slug)
    );
    if nsfw { url.push_str("&nsfw=1"); }
    let mut current = url;
    for _ in 0..5 {
        let resp = client
            .get(&current)
            .header("Cookie", cookie)
            .header("Referer", format!("{}/", CHAT_BASE))
            .header("Origin", CHAT_BASE)
            .send()
            .await
            .map_err(|e| format!("下载失败: {}", e))?;
        let status = resp.status();
        if status.is_redirection() {
            if let Some(loc) = resp.headers().get(reqwest::header::LOCATION).and_then(|v| v.to_str().ok()) {
                current = loc.to_string();
                continue;
            }
        }
        if !status.is_success() {
            let t = resp.text().await.unwrap_or_default();
            if let Ok(v) = serde_json::from_str::<Value>(&t) {
                let req = v.get("required_balance_usd").and_then(|x| x.as_f64());
                let bal = v.get("balance_usd").and_then(|x| x.as_f64());
                if req.is_some() || bal.is_some() {
                    return Err(balance_low_error(
                        bal.unwrap_or(0.0),
                        req.unwrap_or(MIN_MARKET_BALANCE),
                    ));
                }
            }
            if status == reqwest::StatusCode::UNAUTHORIZED || status == reqwest::StatusCode::FORBIDDEN {
                return Err("请先登录像素酒馆账号，或登录状态已失效".to_string());
            }
            return Err(format!("下载失败 (HTTP {}): {}", status.as_u16(), t.chars().take(200).collect::<String>()));
        }
        let bytes = resp.bytes().await.map_err(|e| format!("读取下载内容失败: {}", e))?;
        return Ok(bytes.to_vec());
    }
    Err("下载重定向次数过多".to_string())
}

fn sanitize_filename(name: &str) -> String {
    let mut out = String::new();
    for c in name.trim().chars() {
        if c.is_control() || matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|') {
            out.push('_');
        } else {
            out.push(c);
        }
    }
    let t = out.trim_matches(|c| c == '.' || c == ' ');
    if t.is_empty() { "character".to_string() } else { t.to_string() }
}

/// 把角色卡 V2 character_book（数组结构）转换为 SillyTavern 外部世界书格式
fn convert_character_book_to_st(book: &Value) -> Value {
    let mut entries_out = serde_json::Map::new();
    let list: Vec<Value> = book
        .get("entries")
        .and_then(|e| e.as_array().cloned())
        .unwrap_or_default();
    for (i, raw) in list.iter().enumerate() {
        let obj = match raw.as_object() {
            Some(o) => o,
            None => continue,
        };
        let ext = obj.get("extensions").and_then(|e| e.as_object());
        let keys: Vec<String> = obj
            .get("keys")
            .and_then(|k| k.as_array())
            .map(|a| a.iter().filter_map(|v| v.as_str().map(String::from)).collect())
            .unwrap_or_default();
        let secondary: Vec<String> = obj
            .get("secondary_keys")
            .and_then(|k| k.as_array())
            .map(|a| a.iter().filter_map(|v| v.as_str().map(String::from)).collect())
            .unwrap_or_default();
        let pos_str = obj
            .get("position")
            .and_then(|v| v.as_str())
            .or_else(|| ext.and_then(|e| e.get("position")).and_then(|v| v.as_str()))
            .unwrap_or("before_char");
        let position: i64 = match pos_str.to_lowercase().as_str() {
            "after_char" => 1,
            _ => 0,
        };
        let enabled = obj.get("enabled").and_then(|v| v.as_bool()).unwrap_or(true);
        let order = obj
            .get("insertion_order")
            .and_then(|v| v.as_i64())
            .unwrap_or(100);
        let depth = obj
            .get("depth")
            .and_then(|v| v.as_i64())
            .or_else(|| ext.and_then(|e| e.get("depth")).and_then(|v| v.as_i64()))
            .unwrap_or(4);
        let role = obj
            .get("role")
            .and_then(|v| v.as_i64())
            .or_else(|| ext.and_then(|e| e.get("role")).and_then(|v| v.as_i64()))
            .unwrap_or(0);
        let probability = obj
            .get("probability")
            .and_then(|v| v.as_i64())
            .or_else(|| ext.and_then(|e| e.get("probability")).and_then(|v| v.as_i64()))
            .unwrap_or(100);
        let entry = json!({
            "uid": i,
            "key": keys,
            "keysecondary": secondary,
            "comment": obj.get("comment").and_then(|v| v.as_str()).or_else(|| obj.get("name").and_then(|v| v.as_str())).unwrap_or("").to_string(),
            "content": obj.get("content").and_then(|v| v.as_str()).unwrap_or("").to_string(),
            "constant": obj.get("constant").and_then(|v| v.as_bool()).unwrap_or(false),
            "vectorized": false,
            "selective": obj.get("selective").and_then(|v| v.as_bool()).unwrap_or(!secondary.is_empty()),
            "selectiveLogic": 0,
            "addMemo": true,
            "order": order,
            "position": position,
            "disable": !enabled,
            "ignoreBudget": false,
            "excludeRecursion": false,
            "preventRecursion": false,
            "delayUntilRecursion": false,
            "probability": probability,
            "useProbability": true,
            "depth": depth,
            "group": "",
            "groupOverride": false,
            "groupWeight": 100,
            "scanDepth": null,
            "caseSensitive": null,
            "matchWholeWords": null,
            "useGroupScoring": null,
            "automationId": "",
            "role": role,
            "sticky": 0,
            "cooldown": 0,
            "delay": 0,
            "triggers": [],
            "displayIndex": i
        });
        entries_out.insert(i.to_string(), entry);
    }
    json!({ "entries": entries_out })
}

/// 把集市内嵌的像素酒馆预设转换为 SillyTavern OpenAI 预设 JSON
fn convert_pixel_preset_to_st(preset: &Value) -> Option<Value> {
    let obj = preset.as_object()?;
    let mut prompts: Vec<Value> = Vec::new();
    let mut order_entries: Vec<Value> = Vec::new();
    if let Some(arr) = obj.get("prompts").and_then(|v| v.as_array()) {
        for (i, p) in arr.iter().enumerate() {
            let po = match p.as_object() { Some(o) => o, None => continue };
            let ident = po.get("identifier").and_then(|v| v.as_str()).unwrap_or("custom").to_string();
            let ident = if ident.is_empty() { format!("custom-{}", i) } else { ident };
            let enabled = po.get("enabled").and_then(|v| v.as_bool()).unwrap_or(true);
            prompts.push(json!({
                "identifier": ident,
                "name": po.get("name").and_then(|v| v.as_str()).unwrap_or("提示词"),
                "role": po.get("role").and_then(|v| v.as_str()).unwrap_or("system"),
                "content": po.get("content").and_then(|v| v.as_str()).unwrap_or(""),
                "system_prompt": false,
                "injection_position": 0,
                "injection_depth": 4,
                "forbid_overrides": false,
                "enabled": enabled
            }));
            order_entries.push(json!({ "identifier": ident, "enabled": enabled }));
        }
    }
    let temp = obj.get("temperature").cloned().unwrap_or(json!(0.8));
    let top_p = obj.get("top_p").cloned().unwrap_or(json!(0.95));
    let top_k = obj.get("top_k").cloned().unwrap_or(json!(0));
    let freq = obj.get("frequency_penalty").cloned().unwrap_or(json!(0));
    let pres = obj.get("presence_penalty").cloned().unwrap_or(json!(0));
    // SillyTavern 1.19 Chat Completion 实际读取的是 *_openai 字段（temp_openai/top_p_openai/...）
    let mut out = json!({
        "temperature": temp,
        "top_p": top_p,
        "top_k": top_k,
        "frequency_penalty": freq,
        "presence_penalty": pres,
        "temp_openai": temp,
        "top_p_openai": top_p,
        "top_k_openai": top_k,
        "freq_pen_openai": freq,
        "pres_pen_openai": pres,
        // 内置 SillyTavern 统一预设上限：上下文 1M、最大回复 2w，避免思考过程吃掉正文
        "openai_max_tokens": 20000,
        "openai_max_context": 1000000,
        "max_context_unlocked": true,
        "stream_openai": true,
        "prompts": prompts,
        "prompt_order": [{ "character_id": 100001, "order": order_entries }],
    });
    if let Some(sp) = obj.get("system_prompt").and_then(|v| v.as_str()) {
        if let Some(map) = out.as_object_mut() {
            map.insert("pixel_tavern_system_prompt".to_string(), json!(sp));
        }
    }
    if let Some(phi) = obj.get("post_history_instructions").and_then(|v| v.as_str()) {
        if let Some(map) = out.as_object_mut() {
            map.insert("pixel_tavern_post_history".to_string(), json!(phi));
        }
    }
    Some(out)
}

fn st_data_dir(app: &AppHandle) -> PathBuf {
    crate::utils::get_st_data_dir(app)
}

fn st_settings_path(app: &AppHandle) -> PathBuf {
    st_data_dir(app).join("default-user").join("settings.json")
}

fn read_settings_json(app: &AppHandle) -> Result<Value, String> {
    crate::ui_themes::load_st_settings(app, &st_settings_path(app))
}

fn write_settings_json(app: &AppHandle, settings: &Value) -> Result<(), String> {
    let text = serde_json::to_string_pretty(settings).map_err(|e| e.to_string())?;
    write_private_file(&st_settings_path(app), &text)
}

fn patch_world_info_in_settings(settings: &mut Value, entries: &[Value], regex_scripts: &[Value]) -> usize {
    let mut added = 0usize;
    if entries.is_empty() && regex_scripts.is_empty() {
        return 0;
    }
    let es = settings
        .as_object_mut()
        .and_then(|o| {
            o.entry("extension_settings".to_string()).or_insert_with(|| json!({}));
            o.get_mut("extension_settings").and_then(|v| v.as_object_mut())
        });
    if let Some(es) = es {
        if !regex_scripts.is_empty() {
            let arr = es
                .entry("regex".to_string())
                .or_insert_with(|| json!([]));
            if let Some(list) = arr.as_array_mut() {
                for script in regex_scripts {
                    let id = script.get("id").and_then(|v| v.as_str()).unwrap_or("");
                    let name = script.get("scriptName").and_then(|v| v.as_str()).unwrap_or("");
                    let exists = list.iter().any(|item| {
                        item.get("id").and_then(|v| v.as_str()).unwrap_or("") == id
                            || (id.is_empty() && item.get("scriptName").and_then(|v| v.as_str()).unwrap_or("") == name)
                    });
                    if !exists {
                        list.push(script.clone());
                        added += 1;
                    }
                }
            }
        }
    }
    added
}

// ── 集市角色卡下载缓存（JSON+PNG 并发预取，供详情/导入/下载复用） ──
struct CachedMarketCard {
    json: Vec<u8>,
    png: Vec<u8>,
}
type MarketCacheSlot = Arc<TokioOnceCell<Arc<CachedMarketCard>>>;
static MARKET_CARD_CACHE: OnceLock<tokio::sync::Mutex<HashMap<String, MarketCacheSlot>>> = OnceLock::new();

async fn get_market_card_bytes(app: &AppHandle, slug: &str, nsfw: bool) -> Result<Arc<CachedMarketCard>, String> {
    let key = format!("{}|{}", slug, nsfw);
    let map = MARKET_CARD_CACHE.get_or_init(|| tokio::sync::Mutex::new(HashMap::new()));
    let slot: MarketCacheSlot = {
        let mut guard = map.lock().await;
        if guard.len() >= 30 && !guard.contains_key(&key) {
            guard.clear();
        }
        guard
            .entry(key)
            .or_insert_with(|| Arc::new(TokioOnceCell::new()))
            .clone()
    };
    let entry = slot
        .get_or_try_init(|| async {
            let session = load_session(app)
                .ok_or_else(|| "请先登录像素酒馆账号再导入集市角色卡".to_string())?;
            if session.cookie.is_empty() {
                return Err("请先登录像素酒馆账号再导入集市角色卡".to_string());
            }
            // 下载角色卡前刷新会话并校验余额必须大于 3 元
            ensure_market_balance(app).await?;
            // 复用同一个 HTTP 客户端，并行下载 JSON 与 PNG，显著缩短导入等待时间
            let client = build_client(app, 60)?;
            let (json_res, png_res) = tokio::join!(
                download_market_file(&client, &session.cookie, slug, "json", nsfw),
                download_market_file(&client, &session.cookie, slug, "png", nsfw),
            );
            let json = json_res?;
            let png = png_res?;
            Ok::<Arc<CachedMarketCard>, String>(Arc::new(CachedMarketCard { json, png }))
        })
        .await?;
    Ok(entry.clone())
}

/// 打开角色卡详情时后台预取 JSON+PNG，导入/下载/查看介绍时直接命中缓存
#[tauri::command]
pub async fn pt_market_prefetch(app: AppHandle, slug: String, nsfw: Option<bool>) -> Result<(), String> {
    get_market_card_bytes(&app, &slug, nsfw.unwrap_or(false)).await.map(|_| ())
}

/// 获取完整角色卡数据（用于「查看全部介绍」：完整描述 / 世界书 / 正则 / 预设）
#[tauri::command]
pub async fn pt_market_full_card(app: AppHandle, slug: String, nsfw: Option<bool>) -> Result<Value, String> {
    ensure_market_balance(&app).await?;
    let entry = get_market_card_bytes(&app, &slug, nsfw.unwrap_or(false)).await?;
    let card: Value = serde_json::from_slice(&entry.json).map_err(|e| format!("解析角色卡 JSON 失败: {}", e))?;
    Ok(card)
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PtMarketDownloadResult {
    pub name: String,
    pub png_path: String,
    pub json_path: String,
    pub dir: String,
}

/// 下载角色卡 PNG 图片与 JSON 到系统「下载/像素酒馆角色卡」目录
#[tauri::command]
pub async fn pt_market_download_card(app: AppHandle, slug: String, nsfw: Option<bool>) -> Result<PtMarketDownloadResult, String> {
    ensure_market_balance(&app).await?;
    let entry = get_market_card_bytes(&app, &slug, nsfw.unwrap_or(false)).await?;
    let card: Value = serde_json::from_slice(&entry.json).map_err(|e| format!("解析角色卡 JSON 失败: {}", e))?;
    let raw_name = card
        .get("data")
        .and_then(|d| d.get("name"))
        .or_else(|| card.get("name"))
        .and_then(|v| v.as_str())
        .filter(|s| !s.trim().is_empty())
        .unwrap_or(&slug)
        .to_string();
    let safe = sanitize_filename(&raw_name);
    let base_dir = dirs::download_dir()
        .or_else(dirs::home_dir)
        .ok_or_else(|| "无法定位系统下载目录".to_string())?
        .join("像素酒馆角色卡");
    fs::create_dir_all(&base_dir).map_err(|e| format!("创建下载目录失败: {}", e))?;
    let mut stem = safe.clone();
    let mut idx = 2;
    while base_dir.join(format!("{}.png", stem)).exists() || base_dir.join(format!("{}.json", stem)).exists() {
        stem = format!("{} ({})", safe, idx);
        idx += 1;
    }
    let png_path = base_dir.join(format!("{}.png", stem));
    let json_path = base_dir.join(format!("{}.json", stem));
    fs::write(&png_path, &entry.png).map_err(|e| format!("写入 PNG 失败: {}", e))?;
    fs::write(&json_path, &entry.json).map_err(|e| format!("写入 JSON 失败: {}", e))?;
    Ok(PtMarketDownloadResult {
        name: raw_name,
        png_path: png_path.to_string_lossy().to_string(),
        json_path: json_path.to_string_lossy().to_string(),
        dir: base_dir.to_string_lossy().to_string(),
    })
}

// ── 已导入角色卡记录（用于显示「已导入」与「取消导入」） ──
#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct MarketImportedRecord {
    pub slug: String,
    #[serde(default)]
    pub card_name: String,
    #[serde(default)]
    pub card_path: String,
    #[serde(default)]
    pub world_name: String,
    #[serde(default)]
    pub world_path: String,
    #[serde(default)]
    pub regex_keys: Vec<String>,
    #[serde(default)]
    pub preset_name: String,
    #[serde(default)]
    pub preset_path: String,
    #[serde(default)]
    pub imported_at: i64,
    #[serde(default)]
    pub nsfw: bool,
}

fn market_imported_path(app: &AppHandle) -> PathBuf {
    config_dir(app).join("market_imported.json")
}

fn load_market_imported(app: &AppHandle) -> HashMap<String, MarketImportedRecord> {
    fs::read_to_string(market_imported_path(app))
        .ok()
        .and_then(|s| serde_json::from_str::<HashMap<String, MarketImportedRecord>>(&s).ok())
        .unwrap_or_default()
}

fn save_market_imported(app: &AppHandle, map: &HashMap<String, MarketImportedRecord>) -> Result<(), String> {
    let txt = serde_json::to_string_pretty(map).map_err(|e| e.to_string())?;
    write_private_file(&market_imported_path(app), &txt)
}

fn regex_key_of(v: &Value) -> String {
    let id = v.get("id").and_then(|x| x.as_str()).unwrap_or("");
    if !id.is_empty() {
        id.to_string()
    } else {
        v.get("scriptName").and_then(|x| x.as_str()).unwrap_or("").to_string()
    }
}

fn collect_regex_keys(settings: &Value) -> Vec<String> {
    settings
        .get("extension_settings")
        .and_then(|e| e.get("regex"))
        .and_then(|r| r.as_array())
        .map(|a| a.iter().map(regex_key_of).filter(|k| !k.is_empty()).collect())
        .unwrap_or_default()
}

#[tauri::command]
pub async fn pt_market_imported_map(app: AppHandle) -> Result<HashMap<String, MarketImportedRecord>, String> {
    Ok(load_market_imported(&app))
}

/// 列出当前 SillyTavern 角色卡文件名（不含扩展名），用于识别历史上已导入的角色卡
#[tauri::command]
pub async fn pt_market_existing_characters(app: AppHandle) -> Result<Vec<String>, String> {
    let dir = st_data_dir(&app).join("default-user").join("characters");
    let mut names = Vec::new();
    if let Ok(rd) = fs::read_dir(&dir) {
        for entry in rd.flatten() {
            let p = entry.path();
            if p.extension().and_then(|e| e.to_str()).map(|e| e.eq_ignore_ascii_case("png")).unwrap_or(false) {
                if let Some(stem) = p.file_stem().and_then(|s| s.to_str()) {
                    names.push(stem.to_string());
                }
            }
        }
    }
    Ok(names)
}

/// 取消导入：删除已导入的角色卡 PNG、世界书、预设与正则，并移除导入记录
#[tauri::command]
pub async fn pt_market_unimport(app: AppHandle, slug: String, card_name: Option<String>) -> Result<Vec<String>, String> {
    let mut map = load_market_imported(&app);
    let mut removed: Vec<String> = Vec::new();

    if let Some(rec) = map.remove(&slug) {
        for (path_str, label) in [
            (&rec.card_path, "角色卡"),
            (&rec.world_path, "世界书"),
            (&rec.preset_path, "预设"),
        ] {
            if path_str.is_empty() {
                continue;
            }
            let path = PathBuf::from(path_str);
            if path.exists() {
                if let Err(e) = fs::remove_file(&path) {
                    return Err(format!("删除{}失败: {}", label, e));
                }
                let fname = path.file_name().and_then(|s| s.to_str()).unwrap_or(path_str);
                removed.push(format!("{}：{}", label, fname));
            }
        }
        if !rec.regex_keys.is_empty() {
            let mut settings = read_settings_json(&app)?;
            let mut removed_regex = 0usize;
            if let Some(arr) = settings
                .get_mut("extension_settings")
                .and_then(|e| e.get_mut("regex"))
                .and_then(|r| r.as_array_mut())
            {
                let before = arr.len();
                arr.retain(|item| {
                    let key = regex_key_of(item);
                    !rec.regex_keys.iter().any(|k| k == &key)
                });
                removed_regex = before - arr.len();
            }
            if removed_regex > 0 {
                write_settings_json(&app, &settings)?;
                removed.push(format!("正则脚本 {} 条", removed_regex));
            }
        }
        save_market_imported(&app, &map)?;
        return Ok(removed);
    }

    // 兼容旧版本导入（没有导入记录）：按角色名匹配角色卡文件并删除
    if let Some(name) = card_name.filter(|s| !s.trim().is_empty()) {
        let dir = st_data_dir(&app).join("default-user").join("characters");
        let safe = sanitize_filename(&name);
        if let Ok(rd) = fs::read_dir(&dir) {
            let mut matched: Vec<PathBuf> = rd
                .flatten()
                .map(|e| e.path())
                .filter(|p| {
                    if !p.extension().and_then(|e| e.to_str()).map(|e| e.eq_ignore_ascii_case("png")).unwrap_or(false) {
                        return false;
                    }
                    if let Some(stem) = p.file_stem().and_then(|s| s.to_str()) {
                        return stem == safe || (stem.starts_with(&format!("{} (", safe)) && stem.ends_with(')'));
                    }
                    false
                })
                .collect();
            matched.sort();
            if let Some(path) = matched.last() {
                fs::remove_file(path).map_err(|e| format!("删除角色卡失败: {}", e))?;
                let fname = path.file_name().and_then(|s| s.to_str()).unwrap_or("").to_string();
                removed.push(format!("角色卡：{}", fname));
                return Ok(removed);
            }
        }
    }
    Ok(removed)
}

#[tauri::command]
pub async fn pt_market_import(
    app: AppHandle,
    slug: String,
    options: Option<PtImportOptions>,
    nsfw: Option<bool>,
) -> Result<PtImportResult, String> {
    let opts = options.unwrap_or(PtImportOptions { card: true, worldbook: true, regex: true, preset: true });
    let is_nsfw = nsfw.unwrap_or(false);

    // 已导入过的角色卡不再重复导入
    let mut imported_map = load_market_imported(&app);
    if imported_map.contains_key(&slug) {
        return Err("该角色卡已导入 SillyTavern；如需重新导入请先点击「取消导入」".to_string());
    }

    // 下载 / 导入角色卡前必须确认已登录像素酒馆账号且账户余额大于 3 元
    ensure_market_balance(&app).await?;

    // 下载原卡 JSON 与 PNG（命中预取缓存，未缓存时并发下载）
    let cached = get_market_card_bytes(&app, &slug, is_nsfw).await?;
    let json_bytes = &cached.json;
    let png_bytes = cached.png.clone();
    let mut card: Value = serde_json::from_slice(json_bytes).map_err(|e| format!("解析角色卡 JSON 失败: {}", e))?;
    if !card.get("data").is_some() && !card.get("name").is_some() {
        return Err("集市返回的数据不是有效的角色卡".to_string());
    }

    let st_data = st_data_dir(&app);
    let user_dir = st_data.join("default-user");
    let characters_dir = user_dir.join("characters");
    let worlds_dir = user_dir.join("worlds");
    let openai_settings_dir = user_dir.join("OpenAI Settings");
    fs::create_dir_all(&characters_dir).map_err(|e| e.to_string())?;

    let card_name = card
        .get("data")
        .and_then(|d| d.get("name"))
        .or_else(|| card.get("name"))
        .and_then(|v| v.as_str())
        .unwrap_or(&slug)
        .to_string();
    let safe_name = sanitize_filename(&card_name);

    let mut warnings: Vec<String> = Vec::new();
    let mut world_name = String::new();
    let mut world_path = String::new();
    let mut regex_count = 0usize;
    let mut regex_keys_added: Vec<String> = Vec::new();
    let mut preset_name = String::new();
    let mut preset_path = String::new();
    let mut card_modified = false;

    // ── 世界书：写入 worlds/<name>.json，并把角色卡 extensions.world 指向它 ──
    let character_book = card
        .get("data")
        .and_then(|d| d.get("character_book"))
        .cloned()
        .unwrap_or(Value::Null);
    let has_book = character_book.is_object()
        && character_book
            .get("entries")
            .map(|e| e.as_array().map(|a| !a.is_empty()).unwrap_or(false))
            .unwrap_or(false);
    if opts.worldbook && has_book {
        let converted = convert_character_book_to_st(&character_book);
        let entry_count = converted
            .get("entries")
            .and_then(|e| e.as_object())
            .map(|m| m.len())
            .unwrap_or(0);
        if entry_count > 0 {
            let wname = format!("{} - character_book", card_name);
            if let Err(e) = fs::create_dir_all(&worlds_dir) {
                warnings.push(format!("创建世界书目录失败: {}", e));
            } else {
                let wfile = worlds_dir.join(format!("{}.json", sanitize_filename(&wname)));
                match serde_json::to_string_pretty(&converted) {
                    Ok(txt) => match fs::write(&wfile, txt) {
                        Ok(_) => {
                            world_name = wname.clone();
                            world_path = wfile.to_string_lossy().to_string();
                            // 给角色卡 data.extensions.world 赋值，让 ST 自动关联
                            if let Some(data_obj) = card.get_mut("data").and_then(|d| d.as_object_mut()) {
                                data_obj
                                    .entry("extensions".to_string())
                                    .or_insert_with(|| json!({}));
                                if let Some(ext) = data_obj.get_mut("extensions").and_then(|e| e.as_object_mut()) {
                                    ext.insert("world".to_string(), json!(wname));
                                }
                            }
                            card_modified = true;
                        }
                        Err(e) => warnings.push(format!("写入世界书失败: {}", e)),
                    },
                    Err(e) => warnings.push(format!("序列化世界书失败: {}", e)),
                }
            }
        }
    }

    // ── 正则脚本：写入 ST settings.json 的 extension_settings.regex ──
    let regex_scripts: Vec<Value> = if opts.regex {
        card.get("data")
            .and_then(|d| d.get("extensions"))
            .and_then(|e| e.get("regex_scripts"))
            .and_then(|r| r.as_array())
            .cloned()
            .unwrap_or_default()
    } else {
        Vec::new()
    };

    // ── 预设：写入 OpenAI Settings/<name>.json ──
    let pixel_presets: Vec<Value> = card
        .get("data")
        .and_then(|d| d.get("extensions"))
        .and_then(|e| e.get("pixel_tavern_presets"))
        .and_then(|r| r.as_array())
        .cloned()
        .unwrap_or_default();

    // 读取 ST settings（正则 + 激活导入的预设）
    let mut st_settings = read_settings_json(&app)?;
    let mut settings_dirty = false;

    // 写 settings.json（正则）；同时移除角色卡内嵌 regex_scripts，
    // 避免 ST 打开角色时再次弹窗「此角色含有内置正则」导致同一批正则被应用两次
    if !regex_scripts.is_empty() {
        let before_keys = collect_regex_keys(&st_settings);
        let script_keys: Vec<String> = regex_scripts.iter().map(regex_key_of).filter(|k| !k.is_empty()).collect();
        regex_count = patch_world_info_in_settings(&mut st_settings, &[], &regex_scripts);
        if regex_count > 0 {
            settings_dirty = true;
            regex_keys_added = script_keys.into_iter().filter(|k| !before_keys.contains(k)).collect();
            let removed = card
                .get_mut("data")
                .and_then(|d| d.get_mut("extensions"))
                .and_then(|e| e.as_object_mut())
                .map(|ext| ext.remove("regex_scripts").is_some())
                .unwrap_or(false);
            if removed {
                card_modified = true;
            }
        }
    }

    if opts.preset && !pixel_presets.is_empty() {
        if let Some(converted) = convert_pixel_preset_to_st(&pixel_presets[0]) {
            let raw_name = pixel_presets[0]
                .get("name")
                .and_then(|v| v.as_str())
                .unwrap_or("像素酒馆预设")
                .to_string();
            let pname = sanitize_filename(&raw_name);
            if fs::create_dir_all(&openai_settings_dir).is_ok() {
                let pfile = openai_settings_dir.join(format!("{}.json", pname));
                match serde_json::to_string_pretty(&converted) {
                    Ok(txt) => match fs::write(&pfile, txt) {
                        Ok(_) => {
                            preset_name = raw_name;
                            preset_path = pfile.to_string_lossy().to_string();
                            // 把预设设为 ST 当前激活预设，并把参数合并进 oai_settings 使其立即生效
                            st_settings
                                .as_object_mut()
                                .and_then(|o| {
                                    o.entry("oai_settings".to_string()).or_insert_with(|| json!({}));
                                    o.get_mut("oai_settings").and_then(|v| v.as_object_mut())
                                })
                                .map(|oai| {
                                    if let Some(map) = converted.as_object() {
                                        for (k, v) in map {
                                            oai.insert(k.clone(), v.clone());
                                        }
                                    }
                                    oai.insert("preset_settings_openai".into(), json!(pname));
                                });
                            settings_dirty = true;
                        }
                        Err(e) => warnings.push(format!("写入预设失败: {}", e)),
                    },
                    Err(e) => warnings.push(format!("序列化预设失败: {}", e)),
                }
            }
        }
    }

    if settings_dirty {
        if let Err(e) = write_settings_json(&app, &st_settings) {
            warnings.push(format!("写入 settings.json 失败: {}", e));
        }
    }

    // ── 角色卡 PNG：如有世界书关联/内嵌正则已剥离则重写 tEXt 数据 ──
    let final_png: Vec<u8> = if !card_modified {
        png_bytes
    } else {
        // 直接把 card JSON 写进 PNG 的 chara/ccv3 块
        match crate::deep_tavern::character_reader::rewrite_png_character_data(&png_bytes, &card) {
            Ok(p) => p,
            Err(e) => {
                warnings.push(format!("重写 PNG 角色数据失败（世界书需手动关联）: {}", e));
                png_bytes
            }
        }
    };

    // 避免覆盖同名角色卡
    let mut dest = characters_dir.join(format!("{}.png", safe_name));
    let mut idx = 2;
    while dest.exists() {
        dest = characters_dir.join(format!("{} ({}).png", safe_name, idx));
        idx += 1;
    }
    fs::write(&dest, &final_png).map_err(|e| format!("写入角色卡失败: {}", e))?;
    let card_path = dest.to_string_lossy().to_string();

    // 记录已导入状态（用于集市显示「已导入」与「取消导入」）
    imported_map.insert(
        slug.clone(),
        MarketImportedRecord {
            slug: slug.clone(),
            card_name: card_name.clone(),
            card_path: card_path.clone(),
            world_name: world_name.clone(),
            world_path,
            regex_keys: regex_keys_added,
            preset_name: preset_name.clone(),
            preset_path,
            imported_at: chrono::Utc::now().timestamp(),
            nsfw: is_nsfw,
        },
    );
    if let Err(e) = save_market_imported(&app, &imported_map) {
        warnings.push(format!("保存导入状态失败: {}", e));
    }
    enforce_preset_context_limits(&app);

    Ok(PtImportResult {
        card_path,
        card_name,
        world_name,
        regex_count,
        preset_name,
        warnings,
    })
}

// ─────────────────────────────────────────────────────────────────────────────
// 3. SillyTavern 集成：API / TTS / 图片生成 / 主题 / 代码补丁
// ─────────────────────────────────────────────────────────────────────────────

fn st_root_dir(app: &AppHandle) -> Option<PathBuf> {
    let config = crate::config::read_app_config_from_disk(app);
    let item = config.sillytavern.version;
    if !item.path.is_empty() {
        return Some(PathBuf::from(item.path));
    }
    if !item.version.is_empty() {
        return Some(config_dir(app).join("sillytavern").join(item.version));
    }
    None
}

fn ensure_secret(secrets: &mut serde_json::Map<String, Value>, key: &str, value: &str) {
    // ST 1.19 supports more than one key. Keep user-owned slots and reuse the id
    // of an unchanged key so switching providers does not erase the user's list.
    let mut slots = Vec::new();
    let mut selected = None;
    if let Some(old) = secrets.get(key).and_then(Value::as_array) {
        for mut item in old.iter().filter(|v| v.is_object()).cloned() {
            if !value.is_empty() && item["value"] == value && selected.is_none() {
                selected = Some(item);
            } else if item["label"] != "像素酒馆启动器" && item["label"] != "酒馆启动器移动版" {
                item["active"] = json!(false);
                slots.push(item);
            }
        }
    }
    if !value.is_empty() {
        let mut item = selected.unwrap_or_else(|| json!({
            "id": uuid::Uuid::new_v4().to_string(), "value": value, "label": "像素酒馆启动器",
        }));
        item["active"] = json!(true);
        slots.push(item);
    }
    if slots.is_empty() { secrets.remove(key); } else { secrets.insert(key.into(), Value::Array(slots)); }
}

fn read_secrets_map(app: &AppHandle) -> Result<serde_json::Map<String, Value>, String> {
    let path = st_data_dir(app).join("default-user").join("secrets.json");
    match fs::read_to_string(path) {
        Ok(text) => serde_json::from_str(&text).map_err(|e| format!("secrets.json 解析失败，已保留原文件: {e}")),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Default::default()),
        Err(e) => Err(format!("读取 secrets.json 失败: {e}")),
    }
}

fn write_secrets_map(app: &AppHandle, secrets: &serde_json::Map<String, Value>) -> Result<(), String> {
    let path = st_data_dir(app).join("default-user").join("secrets.json");
    let txt = serde_json::to_string_pretty(secrets).map_err(|e| e.to_string())?;
    write_private_file(&path, &txt)
}

fn host_of(url: &str) -> String {
    url.split("://")
        .nth(1)
        .unwrap_or(url)
        .split('/')
        .next()
        .unwrap_or("")
        .to_lowercase()
}

fn validate_chat_provider(provider: &ApiProvider) -> Result<(), String> {
    if !provider.enabled { return Err("该供应商已停用，请先启用".into()); }
    if provider.model.trim().is_empty() { return Err("请先填写聊天模型".into()); }
    let url = reqwest::Url::parse(provider.base_url.trim()).map_err(|_| "请填写有效的 API 地址")?;
    if !matches!(url.scheme(), "http" | "https") || !url.has_host() {
        return Err("请填写有效的 API 地址".into());
    }
    let key = provider.api_key.trim();
    if key.contains('*') { return Err("密钥不完整，请重新登录或填写完整密钥".into()); }
    if provider.id == "deepseek_tavern" && key.is_empty() {
        return Err("未取得聊天密钥，请重新登录像素酒馆".into());
    }
    Ok(())
}

fn apply_provider_chat_settings(
    settings: &mut Value,
    secrets: &mut serde_json::Map<String, Value>,
    provider: &ApiProvider,
) -> Result<String, String> {
    validate_chat_provider(provider)?;
    let root = settings.as_object_mut().ok_or("settings.json 结构异常")?;
    // ST routes generation using main_api even when the OpenAI status light is green.
    root.insert("main_api".into(), json!("openai"));
    root.entry("power_user").or_insert_with(|| json!({})).as_object_mut()
        .ok_or("power_user 结构异常")?.insert("auto_connect".into(), json!(true));
    root.entry("accountStorage").or_insert_with(|| json!({})).as_object_mut()
        .ok_or("accountStorage 结构异常")?.insert("tavernLauncherChatRevision".into(), json!(uuid::Uuid::new_v4().to_string()));
    let base = format_base(provider);
    let account = root.get_mut("accountStorage").and_then(Value::as_object_mut).ok_or("accountStorage 结构异常")?;
    if provider.format == "responses" {
        account.insert("tavernLauncherResponsesEndpoint".into(), json!(base));
    } else {
        account.remove("tavernLauncherResponsesEndpoint");
    }
    let oai = root.entry("oai_settings").or_insert_with(|| json!({})).as_object_mut()
        .ok_or("oai_settings 结构异常")?;
    let key = provider.api_key.trim().to_string();
    let model = provider.model.trim().to_string();

    let note = match provider.format.as_str() {
        "anthropic" => {
            oai.insert("chat_completion_source".into(), json!("claude"));
            oai.insert("claude_model".into(), json!(model));
            ensure_secret(secrets, "api_key_claude", &key);
            if !base.is_empty() && host_of(&base) != "api.anthropic.com" {
                oai.insert("reverse_proxy".into(), json!(base));
                oai.insert("proxy_password".into(), json!(key));
            } else {
                oai.insert("reverse_proxy".into(), json!(""));
                oai.insert("proxy_password".into(), json!(""));
            }
            format!("Anthropic ({})", provider.name)
        }
        "google" => {
            oai.insert("chat_completion_source".into(), json!("makersuite"));
            oai.insert("google_model".into(), json!(model));
            ensure_secret(secrets, "api_key_makersuite", &key);
            if !base.is_empty() && host_of(&base) != "generativelanguage.googleapis.com" {
                oai.insert("reverse_proxy".into(), json!(base));
                oai.insert("proxy_password".into(), json!(key));
            } else {
                oai.insert("reverse_proxy".into(), json!(""));
                oai.insert("proxy_password".into(), json!(""));
            }
            format!("Google Gemini ({})", provider.name)
        }
        // openai / responses：ST 使用 custom (OpenAI 兼容 chat/completions) 源
        _ => {
            oai.insert("chat_completion_source".into(), json!("custom"));
            if oai.get("custom_url").and_then(Value::as_str) != Some(base.as_str()) {
                for k in ["custom_include_headers", "custom_include_body", "custom_exclude_body"] { oai.remove(k); }
            }
            oai.insert("custom_url".into(), json!(base));
            oai.insert("custom_model".into(), json!(model));
            oai.insert("reverse_proxy".into(), json!(""));
            oai.insert("proxy_password".into(), json!(""));
            ensure_secret(secrets, "api_key_custom", &key);
            let protocol = if provider.format == "responses" { "OpenAI Responses" } else { "OpenAI 兼容" };
            format!("{protocol} ({})", provider.name)
        }
    };
    Ok(note)
}

/// 像素酒馆主题（与 chat.xstavern.com 视觉风格一致）
fn pixel_tavern_theme_json() -> Value {
    let css = r#"
/* 像素酒馆 Pixel Tavern 主题（由启动器生成） */
:root {
  --pt-bg: #0d100f;
  --pt-bg-deep: #080a09;
  --pt-panel: #1b201c;
  --pt-panel-2: #121714;
  --pt-panel-3: #242a23;
  --pt-gold: #e5b65b;
  --pt-gold-bright: #ffd986;
  --pt-line: #4d5045;
  --pt-text: #eee7d5;
  --pt-text-dim: #aaa994;
  --pt-green: #74a66d;
  --pt-red: #c15849;
  --pt-blue: #6594bd;
  --pt-shadow: rgba(5,7,6,.92);
}
html, body {
  background: var(--pt-bg) !important;
  color: var(--pt-text) !important;
  font-family: "Noto Sans SC", "Source Han Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif !important;
}
body {
  background-image: radial-gradient(ellipse at 50% 0%, rgba(229,182,91,.06), transparent 55%), linear-gradient(180deg, #0d100f, #080a09) !important;
}
#top-settings-holder, #top-bar, .drawer, .drawer-content, .panel, .popup, dialog, .options-content, .menu, .context-menu {
  background: var(--pt-panel) !important;
  border: 2px solid var(--pt-line) !important;
  border-radius: 2px !important;
  box-shadow: 3px 3px 0 var(--pt-shadow) !important;
  color: var(--pt-text) !important;
}
#chat {
  background: transparent !important;
}
.mes {
  background: rgba(27,32,28,.88) !important;
  border: 2px solid #3a4038 !important;
  border-left: 4px solid var(--pt-gold) !important;
  border-radius: 2px !important;
  box-shadow: 3px 3px 0 var(--pt-shadow) !important;
  color: var(--pt-text) !important;
  margin-bottom: 10px !important;
}
.mes[is_user="true"] {
  background: rgba(33,56,72,.82) !important;
  border-left-color: var(--pt-blue) !important;
}
.mes .mes_block .ch_name, .mes .name_text, .character_name_block .name_text {
  color: var(--pt-gold) !important;
  font-weight: 700 !important;
}
.mes_text, .mes_text q, .mes .mes_text {
  color: var(--pt-text) !important;
}
.mes_text em, .mes_text i { color: var(--pt-text-dim) !important; }
.mes_text q, blockquote { color: var(--pt-gold) !important; }
textarea, input[type="text"], input[type="password"], input[type="number"], input[type="search"], select, .text_pole {
  background: var(--pt-panel-2) !important;
  border: 2px solid var(--pt-line) !important;
  border-radius: 2px !important;
  color: var(--pt-text) !important;
  box-shadow: none !important;
}
textarea:focus, input:focus, select:focus, .text_pole:focus {
  border-color: var(--pt-gold) !important;
  box-shadow: 0 0 12px rgba(229,182,91,.18) !important;
}
.menu_button, .button, button, .btn {
  background: var(--pt-panel-3) !important;
  border: 2px solid var(--pt-gold) !important;
  border-radius: 2px !important;
  color: var(--pt-text) !important;
  box-shadow: 2px 2px 0 var(--pt-shadow) !important;
  text-shadow: none !important;
}
.menu_button:hover, .button:hover, button:hover {
  background: #3a4136 !important;
  color: var(--pt-gold-bright) !important;
}
.menu_button.release, .button.release, .menu_button.primary, .button.primary {
  background: linear-gradient(180deg, #e5b65b, #c2973c) !important;
  color: #14110b !important;
  font-weight: 700 !important;
}
#send_but, #rightSendForm .menu_button {
  background: linear-gradient(180deg, #e5b65b, #c2973c) !important;
  color: #14110b !important;
  border: 2px solid var(--pt-gold-bright) !important;
}
#send_textarea {
  background: var(--pt-panel-2) !important;
  border: 2px solid var(--pt-gold) !important;
  border-radius: 2px !important;
  color: var(--pt-text) !important;
}
#form_sheld, #send_form {
  background: rgba(8,10,9,.92) !important;
  border-top: 2px solid var(--pt-gold) !important;
}
#sheld { background: transparent !important; }
.avatar, .avatar img, .mesAvatar { border-radius: 2px !important; border: 2px solid var(--pt-gold) !important; }
.fa-solid, .fa-regular { color: inherit; }
::selection { background: rgba(229,182,91,.35); }
::-webkit-scrollbar { width: 10px; height: 10px; }
::-webkit-scrollbar-track { background: var(--pt-bg-deep); }
::-webkit-scrollbar-thumb { background: var(--pt-line); border: 2px solid var(--pt-bg-deep); border-radius: 2px; }
::-webkit-scrollbar-thumb:hover { background: var(--pt-gold); }
select option { background: var(--pt-panel-2); color: var(--pt-text); }
"#;
    json!({
        "name": "像素酒馆",
        "blur_strength": 8,
        "main_text_color": "rgba(238, 231, 213, 1)",
        "italics_text_color": "rgba(170, 169, 148, 1)",
        "underline_text_color": "rgba(229, 182, 91, 1)",
        "quote_text_color": "rgba(229, 182, 91, 1)",
        "blur_tint_color": "rgba(13, 16, 15, 1)",
        "chat_tint_color": "rgba(13, 16, 15, 0.85)",
        "user_mes_blur_tint_color": "rgba(33, 56, 72, 0.82)",
        "bot_mes_blur_tint_color": "rgba(27, 32, 28, 0.88)",
        "shadow_color": "rgba(5, 7, 6, 0.92)",
        "shadow_width": 3,
        "border_color": "rgba(77, 80, 69, 1)",
        "font_scale": 1,
        "fast_ui_mode": false,
        "waifuMode": false,
        "avatar_style": 0,
        "chat_display": 0,
        "noShadows": false,
        "chat_width": 50,
        "timer_enabled": false,
        "timestamps_enabled": true,
        "timestamp_model_icon": false,
        "mesIDDisplay_enabled": false,
        "hideChatAvatars_enabled": false,
        "message_token_count_enabled": false,
        "expand_message_actions": false,
        "enableZenSliders": "",
        "enableLabMode": "",
        "hotswap_enabled": true,
        "custom_css": css,
        "bogus_folders": true,
        "reduced_motion": false,
        "compact_input_area": true
    })
}

fn install_theme(app: &AppHandle) -> Result<Value, String> {
    let themes_dir = st_data_dir(app).join("default-user").join("themes");
    fs::create_dir_all(&themes_dir).map_err(|e| e.to_string())?;
    let theme = crate::ui_themes::bundled_theme_json(app, "pixel_tavern")
        .unwrap_or_else(pixel_tavern_theme_json);
    let path = themes_dir.join("像素酒馆.json");
    fs::write(&path, serde_json::to_string_pretty(&theme).map_err(|e| e.to_string())?)
        .map_err(|e| format!("写入主题失败: {}", e))?;
    let _ = fs::remove_file(themes_dir.join("launcher_pixel_tavern.json"));
    Ok(theme)
}

fn ensure_st_patches(st_root: &Path) -> Vec<String> {
    let mut notes = Vec::new();
    // ── 0. 国内网络：为 SillyTavern transformers.js 默认启用 hf-mirror（ASR / 向量 / 分类模型下载） ──
    let transformers_js = st_root.join("src").join("transformers.js");
    if let Ok(content) = fs::read_to_string(&transformers_js) {
        if !content.contains("TAVERN_HF_ENDPOINT") {
            let old = "function configureTransformers() {\n    // Limit the number of threads to 1 to avoid issues on Android\n    env.backends.onnx.wasm.numThreads = 1;";
            let new = "function configureTransformers() {\n    // Limit the number of threads to 1 to avoid issues on Android\n    env.backends.onnx.wasm.numThreads = 1;\n    // Tavern Launcher: 国内默认使用 HuggingFace 镜像（可用 TAVERN_HF_ENDPOINT 覆盖）\n    const hfEndpoint = process.env.TAVERN_HF_ENDPOINT || 'https://hf-mirror.com/';\n    if (hfEndpoint) env.remoteHost = hfEndpoint.endsWith('/') ? hfEndpoint : hfEndpoint + '/';";
            if content.contains(&old) {
                let patched = content.replacen(&old, &new, 1);
                if fs::write(&transformers_js, patched).is_ok() {
                    notes.push("已为 SillyTavern 模型下载启用 HuggingFace 镜像".into());
                }
            }
        }
    }
    // ── 0b. 语音插件：/api/speech/tavern-transcribe 服务端代理酒馆专属大模型 tavern-asr（服务端注入密钥） ──
    let speech_js = st_root.join("src").join("endpoints").join("speech.js");
    if let Ok(content) = fs::read_to_string(&speech_js) {
        if !content.contains("TAVERN_ASR_PROXY") {
            let route = r##"
/* TAVERN_ASR_PROXY start — 酒馆专属大模型 tavern-asr 本地代理（密钥由服务端读取，不暴露给前端） */
router.post('/tavern-transcribe', async (req, res) => {
    try {
        const body = req.body || {};
        if (!body.audio) return res.status(400).json({ error: '缺少音频数据' });
        const dirs = req.user.directories;
        const key = readSecret(dirs, 'api_key_tavern_launcher');
        if (!key) return res.status(400).json({ error: '未找到酒馆专属大模型 API Key，请先在启动器登录像素酒馆账号' });
        const b64 = String(body.audio).includes(',') ? String(body.audio).split(',')[1] : String(body.audio);
        const buf = Buffer.from(b64, 'base64');
        const fd = new FormData();
        fd.append('file', buf, { filename: 'voice.wav', contentType: 'audio/wav' });
        fd.append('model', body.model || 'tavern-asr');
        const lang = body.lang && body.lang !== 'auto' ? (body.lang === 'zh' ? 'zh' : body.lang) : '';
        if (lang) fd.append('language', lang);
        fd.append('response_format', 'json');
        const upstream = await fetch('https://deepseektavern.com/v1/audio/transcriptions', {
            method: 'POST',
            headers: { Authorization: 'Bearer ' + key, ...fd.getHeaders() },
            body: fd,
        });
        const txt = await upstream.text();
        if (!upstream.ok) return res.status(upstream.status).json({ error: txt.slice(0, 300) });
        let data; try { data = JSON.parse(txt); } catch (_) { data = { text: txt }; }
        return res.json({ text: String((data && data.text) || '').trim() });
    } catch (e) {
        console.error('[tavern-transcribe]', e);
        return res.status(500).json({ error: (e && e.message) || String(e) });
    }
});
/* TAVERN_ASR_PROXY end */
"##;
            let mut out = content;
            if !out.ends_with('\n') { out.push('\n'); }
            out.push_str(route);
            if fs::write(&speech_js, out).is_ok() {
                notes.push("已添加酒馆专属大模型 ASR（tavern-asr）本地代理接口".into());
            }
        }
    }
    // ── 0c. 语音插件：/api/speech/tavern-breeze-session 代理创建 Breeze 实时语音会话（服务端注入密钥） ──
    if let Ok(content) = fs::read_to_string(&speech_js) {
        if !content.contains("TAVERN_BREEZE_SESSION") {
            let route = r##"
/* TAVERN_BREEZE_SESSION start — 酒馆专属大模型 Breeze 实时语音会话创建代理（服务端注入密钥） */
router.post('/tavern-breeze-session', async (req, res) => {
    try {
        const b = req.body || {};
        const dirs = req.user.directories;
        const key = readSecret(dirs, 'api_key_tavern_launcher');
        if (!key) return res.status(400).json({ error: '未找到酒馆专属大模型 API Key，请先在启动器登录像素酒馆账号' });
        const voice = String(b.voice || 'voc_BfHgYrij_zV1E98djBzbzgpx').trim();
        const url = 'https://deepseektavern.com/v1/tts-breeze/text-to-speech/' + encodeURIComponent(voice) + '/realtime-sessions';
        const payload = {
            output_format: 'pcm',
            language_code: b.language || 'zh',
            voice_settings: { speed: Number(b.speed) || 1, volume: Number(b.volume) || 1 },
        };
        const wantedModel = String(b.model || '').trim();
        if (/^breeze-tts-/i.test(wantedModel)) payload.model_id = wantedModel;
        if (b.inactivity_timeout_seconds) payload.inactivity_timeout_seconds = Math.max(1, Math.min(180, Number(b.inactivity_timeout_seconds) || 30));
        if (b.instructions) payload.instructions = String(b.instructions).slice(0, 500);
        const up = await fetch(url, {
            method: 'POST',
            headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
        });
        const txt = await up.text();
        if (!up.ok) return res.status(up.status).json({ error: txt.slice(0, 300) });
        let data;
        try { data = JSON.parse(txt); } catch (_) { return res.status(500).json({ error: '实时会话返回异常' }); }
        const wsUrl = String(data.websocket_url || data.direct_websocket_url || '');
        if (!wsUrl.startsWith('wss://deepseektavern.com/')) return res.status(500).json({ error: '实时会话地址异常' });
        return res.json({
            websocket_url: wsUrl,
            expires_at: data.expires_at || '',
            audio_format: data.audio_format || { codec: 'pcm_s16le', sample_rate: 24000, channels: 1, sample_width_bits: 16 },
        });
    } catch (e) {
        console.error('[tavern-breeze-session]', e);
        return res.status(500).json({ error: (e && e.message) || String(e) });
    }
});
"##;
            let mut out = content;
            if !out.ends_with('\n') { out.push('\n'); }
            out.push_str(route);
            if fs::write(&speech_js, out).is_ok() {
                notes.push("已添加 Breeze 实时语音会话创建代理接口".into());
            }
        }
    }
    // ── 1. 后端生图端点补丁：支持自定义 OpenAI 兼容生图端点（像素酒馆） ──
    let openai_js = st_root.join("src").join("endpoints").join("openai.js");
    if let Ok(content) = fs::read_to_string(&openai_js) {
        if !content.contains("PIXEL_TAVERN_API_BASE") {
            if let Some(start) = content.find("router.post('/generate-image'") {
                let rest = &content[start..];
                let end_rel = rest.find("\n});").map(|i| i + 4).unwrap_or(rest.len());
                let block = &rest[..end_rel];
                let mut new_block = block.to_string();
                new_block = new_block.replace(
                    "const key = readSecret(request.user.directories, SECRET_KEYS.OPENAI);",
                    "const key = process.env.PIXEL_TAVERN_API_KEY || readSecret(request.user.directories, SECRET_KEYS.OPENAI);",
                );
                let fetch_old = "const result = await fetch('https://api.openai.com/v1/images/generations', {";
                let fetch_new = r#"const ptBase = process.env.PIXEL_TAVERN_API_BASE || 'https://api.openai.com/v1';
        const ptBody = { ...request.body };
        if (/^(nano-banana|minimax-h3-image|gpt-image-2\.6|gpt-image-2\.5)/.test(String(ptBody.model || ''))) {
            delete ptBody.n; delete ptBody.quality; delete ptBody.style; delete ptBody.response_format; delete ptBody.moderation;
            const ptParts = String(ptBody.size || '1024x1024').split('x').map(Number);
            if (ptParts[0] && ptParts[1]) {
                const r = ptParts[0] / ptParts[1];
                ptBody.aspect_ratio = Math.abs(r - 1) < 0.05 ? '1:1' : r > 1.5 ? '16:9' : r > 1.1 ? '4:3' : r < 0.67 ? '9:16' : r < 0.9 ? '3:4' : '1:1';
            }
            delete ptBody.size;
            ptBody.image_size = '2K';
        }
        const result = await fetch(`${ptBase.replace(/\/$/, '')}/images/generations`, {"#;
                new_block = new_block.replace(fetch_old, fetch_new);
                new_block = new_block.replace("body: JSON.stringify(request.body),", "body: JSON.stringify(ptBody),");
                let json_old = "const data = await result.json();\n        return response.json(data);";
                let json_new = r#"const data = await result.json();
        if (data && Array.isArray(data.data) && data.data[0] && !data.data[0].b64_json && data.data[0].url) {
            try {
                const img = await fetch(data.data[0].url);
                const buf = Buffer.from(await img.arrayBuffer());
                data.data[0].b64_json = buf.toString('base64');
            } catch (e) {
                console.warn('pixel-tavern image url fetch failed', e);
            }
        }
        return response.json(data);"#;
                new_block = new_block.replace(json_old, json_new);
                if new_block != block {
                    let mut out = String::with_capacity(content.len() + new_block.len());
                    out.push_str(&content[..start]);
                    out.push_str(&new_block);
                    out.push_str(&content[start + end_rel..]);
                    match fs::write(&openai_js, out) {
                        Ok(_) => notes.push("已为 SillyTavern 生图接口应用像素酒馆补丁".into()),
                        Err(e) => tracing::warn!("写入 ST 补丁失败: {}", e),
                    }
                } else {
                    notes.push("SillyTavern 生图接口未匹配到可补丁的代码（版本差异），已跳过".into());
                }
            }
        }
    } else {
        notes.push("未找到 SillyTavern openai.js（生图补丁跳过）".into());
    }

    // ── 1.5 前端界面语言默认简体中文（SillyTavern 自带 zh-cn 语言包，无需汉化插件） ──
    let i18n_js = st_root.join("public").join("scripts").join("i18n.js");
    if let Ok(content) = fs::read_to_string(&i18n_js) {
        if !content.contains("pixel-tavern: default zh-cn") {
            let old_line = "const localeFile = String(overrideLanguage || navigator.language || navigator.userLanguage || 'en').toLowerCase();";
            if content.contains(old_line) {
                let new_line = "const localeFile = String(overrideLanguage || 'zh-cn').toLowerCase(); // pixel-tavern: default zh-cn";
                let updated = content.replace(old_line, new_line);
                match fs::write(&i18n_js, updated) {
                    Ok(_) => notes.push("SillyTavern 默认界面语言已设为简体中文（内置 zh-cn 语言包）".into()),
                    Err(e) => tracing::warn!("写入 ST 语言补丁失败: {}", e),
                }
            }
        }
    }

    // ── 2. 前端生图模型列表补丁：增加像素酒馆图片模型 ──
    let sd_js = st_root
        .join("public")
        .join("scripts")
        .join("extensions")
        .join("stable-diffusion")
        .join("index.js");
    if let Ok(content) = fs::read_to_string(&sd_js) {
        if !content.contains("nano-banana-3") {
            let marker = "async function loadOpenAiModels() {";
            if let Some(idx) = content.find(marker) {
                let after = &content[idx + marker.len()..];
                if let Some(rel) = after.find("return [") {
                    let insert_at = idx + marker.len() + rel + "return [".len();
                    let extra = "\n        { value: 'nano-banana-3', text: 'nano-banana-3 (像素酒馆)' },\n        { value: 'nano-banana-2.1', text: 'nano-banana-2.1 (像素酒馆)' },\n        { value: 'gpt-image-2.6-sunburst', text: 'gpt-image-2.6-sunburst (像素酒馆)' },\n        { value: 'gpt-image-2.6-flare', text: 'gpt-image-2.6-flare (像素酒馆)' },\n        { value: 'gpt-image-2.5', text: 'gpt-image-2.5 (像素酒馆)' },\n        { value: 'minimax-h3-image', text: 'minimax-h3-image (像素酒馆)' },";
                    let mut out = String::with_capacity(content.len() + extra.len());
                    out.push_str(&content[..insert_at]);
                    out.push_str(extra);
                    out.push_str(&content[insert_at..]);
                    match fs::write(&sd_js, out) {
                        Ok(_) => notes.push("已为 SillyTavern 生图模型列表添加像素酒馆模型".into()),
                        Err(e) => tracing::warn!("写入 ST 前端补丁失败: {}", e),
                    }
                }
            }
        }
    }
    notes
}

fn account_key_ready(app: &AppHandle) -> bool {
    load_session(app).is_none_or(|s| s.launcher_key_ready)
}

fn official_provider(providers: &ApiProviderStore) -> Option<&ApiProvider> {
    providers.providers.iter().find(|p| p.id == "deepseek_tavern" && p.enabled
        && p.base_url.trim_end_matches('/') == format!("{TAVERN_BASE}/v1")
        && !p.api_key.trim().is_empty() && !p.api_key.contains('*'))
}

fn apply_provider_internal(app: &AppHandle, provider: Option<&ApiProvider>, with_media: bool) -> Result<Vec<String>, String> {
    static APPLY: std::sync::Mutex<()> = std::sync::Mutex::new(());
    let _lock = APPLY.lock().map_err(|_| "酒馆配置写入失败，请重启启动器")?;
    let mut notes: Vec<String> = Vec::new();
    let mut settings = read_settings_json(app)?;
    let old_secrets = read_secrets_map(app)?;
    let mut secrets = old_secrets.clone();

    if let Some(p) = provider {
        if p.id == "deepseek_tavern" && !account_key_ready(app) {
            return Err("未取得本次登录的聊天密钥，请重新登录像素酒馆".into());
        }
        let chat_note = apply_provider_chat_settings(&mut settings, &mut secrets, p)?;
        notes.push(format!("聊天 API → {}，模型 {}。已打开的酒馆页面请先刷新。", chat_note, p.model));
    }

    if with_media {
        let cfg = crate::config::read_app_config_from_disk(app).pixel_tavern;
        let providers = load_providers_sync(app)?;
        let tavern_provider = official_provider(&providers).filter(|_| account_key_ready(app));
        let media_key = tavern_provider.map(|p| p.api_key.clone()).unwrap_or_default();
        let media_base = tavern_provider
            .map(|p| p.base_url.trim_end_matches('/').to_string())
            .unwrap_or_else(|| format!("{}/v1", TAVERN_BASE));

        ensure_secret(&mut secrets, "api_key_tavern_launcher", &media_key);
        if cfg.auto_apply_tts && !media_key.is_empty() && !media_key.contains('*') {
            ensure_secret(&mut secrets, "api_key_custom_openai_tts", &media_key);
            if let Some(es) = settings.get_mut("extension_settings").and_then(|v| v.as_object_mut()) {
                es.entry("tts".to_string()).or_insert_with(|| json!({}));
                if let Some(tts) = es.get_mut("tts").and_then(|v| v.as_object_mut()) {
                    tts.insert("currentProvider".into(), json!("OpenAI Compatible"));
                    tts.insert("ttsEnabled".into(), json!(true));
                    tts.insert("auto_generation".into(), json!(true));
                    let voices = vec![cfg.tts_voice.clone(), "male-qn-jingying".to_string(), "female-shaonv".to_string()];
                    tts.insert(
                        "OpenAI Compatible".to_string(),
                        json!({
                            "provider_endpoint": format!("{}/audio/speech", media_base),
                            "model": cfg.tts_model,
                            "speed": 1,
                            "available_voices": voices,
                            "voiceMap": {}
                        }),
                    );
                }
            }
            notes.push(format!("TTS → {} @ {} (OpenAI Compatible)", cfg.tts_model, media_base));
        }

        if cfg.auto_apply_image && !media_key.is_empty() && !media_key.contains('*') {
            ensure_secret(&mut secrets, "api_key_openai", &media_key);
            if let Some(es) = settings.get_mut("extension_settings").and_then(|v| v.as_object_mut()) {
                es.entry("sd".to_string()).or_insert_with(|| json!({}));
                if let Some(sd) = es.get_mut("sd").and_then(|v| v.as_object_mut()) {
                    sd.insert("source".into(), json!("openai"));
                    sd.insert("model".into(), json!(cfg.image_model));
                    sd.insert("width".into(), json!(1024));
                    sd.insert("height".into(), json!(1024));
                }
            }
            notes.push(format!("图片生成 → {} (OpenAI 源 / 像素酒馆端点)", cfg.image_model));
        }

        if cfg.apply_theme {
            let theme = install_theme(app)?;
            // ST 1.19 页面加载时只认 power_user 里的主题字段，需把主题 JSON 全量合并进 settings
            crate::ui_themes::merge_theme_into_settings(&mut settings, &theme);
            notes.push("主题 → 像素酒馆 (Pixel Tavern)".into());
        }

        if let Some(st_root) = st_root_dir(app) {
            notes.extend(ensure_st_patches(&st_root));
        }
    }

    if secrets != old_secrets { write_secrets_map(app, &secrets)?; }
    if let Err(err) = write_settings_json(app, &settings) {
        if secrets != old_secrets { write_secrets_map(app, &old_secrets)?; }
        return Err(err);
    }
    if !with_media {
        // 仅应用 API 时也确保内置语言/生图补丁已就绪（幂等）
        if let Some(st_root) = st_root_dir(app) {
            let _ = ensure_st_patches(&st_root);
        }
    }
    // 确保内置 SillyTavern 预设统一为上下文 1M / 最大回复 2w
    enforce_preset_context_limits(app);
    Ok(notes)
}

#[tauri::command]
pub async fn pt_apply_to_st(app: AppHandle) -> Result<Vec<String>, String> {
    let providers = load_providers(&app).await?;
    let provider = providers
        .providers
        .iter()
        .find(|p| p.id == providers.active_id)
        .or_else(|| providers.providers.iter().find(|p| p.enabled))
        .cloned()
        .ok_or_else(|| "还没有配置任何 API 供应商".to_string())?;
    apply_provider_internal(&app, Some(&provider), true)
}

/// 内置 SillyTavern 预设统一上限：上下文长度 1M、最大回复长度 2w（避免思考过长吃掉正文）
pub fn enforce_preset_context_limits(app: &AppHandle) {
    const MAX_CONTEXT: i64 = 1_000_000;
    const MAX_TOKENS: i64 = 20_000;

    // 1) 当前激活的 oai_settings
    let Ok(mut settings) = read_settings_json(app) else { return };
    let mut settings_dirty = false;
    if let Some(oai) = settings.as_object_mut().and_then(|o| {
        o.entry("oai_settings".to_string()).or_insert_with(|| json!({}));
        o.get_mut("oai_settings").and_then(|v| v.as_object_mut())
    }) {
        if oai.get("openai_max_context").and_then(|v| v.as_i64()) != Some(MAX_CONTEXT) {
            oai.insert("openai_max_context".into(), json!(MAX_CONTEXT));
            settings_dirty = true;
        }
        if oai.get("openai_max_tokens").and_then(|v| v.as_i64()) != Some(MAX_TOKENS) {
            oai.insert("openai_max_tokens".into(), json!(MAX_TOKENS));
            settings_dirty = true;
        }
        if oai.get("max_context_unlocked").and_then(|v| v.as_bool()) != Some(true) {
            oai.insert("max_context_unlocked".into(), json!(true));
            settings_dirty = true;
        }
    }
    if settings_dirty {
        if let Err(e) = write_settings_json(app, &settings) {
            tracing::warn!("更新 SillyTavern 上下文/回复长度设置失败: {}", e);
        }
    }

    // 2) 所有已保存的 OpenAI 预设文件
    let preset_dir = st_data_dir(app).join("default-user").join("OpenAI Settings");
    if let Ok(entries) = fs::read_dir(&preset_dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if !path.extension().and_then(|e| e.to_str()).map(|e| e.eq_ignore_ascii_case("json")).unwrap_or(false) {
                continue;
            }
            let Ok(text) = fs::read_to_string(&path) else { continue };
            let Ok(mut val) = serde_json::from_str::<Value>(&text) else { continue };
            let Some(obj) = val.as_object_mut() else { continue };
            let mut dirty = false;
            if obj.get("openai_max_context").and_then(|v| v.as_i64()) != Some(MAX_CONTEXT) {
                obj.insert("openai_max_context".into(), json!(MAX_CONTEXT));
                dirty = true;
            }
            if obj.get("openai_max_tokens").and_then(|v| v.as_i64()) != Some(MAX_TOKENS) {
                obj.insert("openai_max_tokens".into(), json!(MAX_TOKENS));
                dirty = true;
            }
            if obj.get("max_context_unlocked").and_then(|v| v.as_bool()) != Some(true) {
                obj.insert("max_context_unlocked".into(), json!(true));
                dirty = true;
            }
            if dirty {
                if let Ok(out) = serde_json::to_string_pretty(&val) {
                    let _ = fs::write(&path, out);
                }
            }
        }
    }
}

/// 启动酒馆前调用：根据配置自动应用 API / TTS / 图片生成 / 主题
pub async fn apply_on_st_start(app: &AppHandle) {
    // 每次启动内置 SillyTavern 前，确保所有预设的上下文/最大回复长度符合内置要求
    enforce_preset_context_limits(app);
    let cfg = crate::config::read_app_config_from_disk(app).pixel_tavern;
    if !(cfg.auto_apply_api || cfg.auto_apply_tts || cfg.auto_apply_image || cfg.apply_theme) {
        return;
    }
    let providers = match load_providers(app).await {
        Ok(p) => p,
        Err(e) => {
            tracing::debug!("像素酒馆自动应用跳过: {}", e);
            return;
        }
    };
    // Do not overwrite a manually configured ST connection with an empty starter
    // provider, a disabled provider, or when only media/theme integration is on.
    let provider = providers.providers.iter().find(|p| p.id == providers.active_id)
        .filter(|p| cfg.auto_apply_api && validate_chat_provider(p).is_ok())
        .filter(|p| p.id != "deepseek_tavern" || account_key_ready(app));
    match apply_provider_internal(app, provider, true) {
        Ok(list) => tracing::info!("像素酒馆集成已自动应用: {:?}", list),
        Err(e) => tracing::warn!("像素酒馆自动应用跳过: {}", e),
    }
}

/// 读取当前默认的酒馆专属大模型 key/base（供启动酒馆时设置环境变量）
pub fn get_tavern_env(app: &AppHandle) -> Option<(String, String)> {
    let providers = load_providers_sync(app).ok()?;
    if !account_key_ready(app) { return None; }
    let p = official_provider(&providers)?;
    Some((
        p.base_url.trim_end_matches('/').to_string(),
        p.api_key.clone(),
    ))
}

// ─────────────────────────────────────────────────────────────────────────────
// 2.5 集市内资源：预设 / 世界书 / 正则
// ─────────────────────────────────────────────────────────────────────────────

/// 获取集市资源列表：resource_type = preset | worldbook | regex（None/空 = 全部）
#[tauri::command]
pub async fn pt_resources_list(
    app: AppHandle,
    resource_type: Option<String>,
    page: Option<u32>,
    nsfw: Option<bool>,
) -> Result<Value, String> {
    let mut params: Vec<(String, String)> = vec![("page".into(), page.unwrap_or(1).max(1).to_string())];
    if let Some(t) = resource_type.filter(|s| !s.is_empty() && s != "all") {
        params.push(("type".into(), t));
    }
    if nsfw.unwrap_or(false) {
        params.push(("nsfw".into(), "1".into()));
    }
    let qs = params
        .iter()
        .map(|(k, v)| format!("{}={}", k, url_encode(v)))
        .collect::<Vec<_>>()
        .join("&");
    let url = format!("{}/api/resources?{}", CHAT_BASE, qs);
    pt_get_json(&app, &url, false).await
}

async fn download_resource_bytes(app: &AppHandle, resource_id: &str, nsfw: bool) -> Result<Vec<u8>, String> {
    let session = load_session(app).ok_or_else(|| "请先登录像素酒馆账号再导入集市资源".to_string())?;
    if session.cookie.is_empty() {
        return Err("请先登录像素酒馆账号再导入集市资源".to_string());
    }
    let client = build_client(app, 60)?;
    let mut current = format!(
        "{}/api/resources/{}/download{}",
        CHAT_BASE,
        url_encode(resource_id),
        if nsfw { "?nsfw=1" } else { "" }
    );
    for _ in 0..5 {
        let resp = client
            .get(&current)
            .header("Cookie", &session.cookie)
            .header("Referer", format!("{}/", CHAT_BASE))
            .header("Origin", CHAT_BASE)
            .send()
            .await
            .map_err(|e| format!("下载失败: {}", e))?;
        let status = resp.status();
        if status.is_redirection() {
            if let Some(loc) = resp.headers().get(reqwest::header::LOCATION).and_then(|v| v.to_str().ok()) {
                current = loc.to_string();
                continue;
            }
        }
        if status == reqwest::StatusCode::UNAUTHORIZED || status == reqwest::StatusCode::FORBIDDEN {
            return Err("像素酒馆登录状态已失效，请重新登录".to_string());
        }
        if !status.is_success() {
            let t = resp.text().await.unwrap_or_default();
            return Err(format!("下载失败 (HTTP {}): {}", status.as_u16(), t.chars().take(200).collect::<String>()));
        }
        let bytes = resp.bytes().await.map_err(|e| format!("读取下载内容失败: {}", e))?;
        return Ok(bytes.to_vec());
    }
    Err("下载重定向次数过多".to_string())
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PtResourceImportResult {
    pub resource_type: String,
    pub file_name: String,
    pub path: String,
    pub message: String,
}

#[tauri::command]
pub async fn pt_import_resource(
    app: AppHandle,
    id: String,
    resource_type: String,
    file_name: String,
    nsfw: Option<bool>,
) -> Result<PtResourceImportResult, String> {
    let bytes = download_resource_bytes(&app, &id, nsfw.unwrap_or(false)).await?;
    let json: Value = serde_json::from_slice(&bytes)
        .map_err(|e| format!("资源文件不是有效的 JSON: {}", e))?;

    let safe_name = sanitize_filename(&file_name);
    let safe_name = if safe_name.to_lowercase().ends_with(".json") {
        safe_name
    } else {
        format!("{}.json", safe_name)
    };
    let user_dir = st_data_dir(&app).join("default-user");
    let mut path_buf = PathBuf::new();
    let mut message = String::new();

    match resource_type.as_str() {
        "worldbook" => {
            // 世界书：直接写入 worlds/<file_name>
            if !json.is_object() {
                return Err("世界书 JSON 格式不正确".to_string());
            }
            let dir = user_dir.join("worlds");
            fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
            path_buf = dir.join(&safe_name);
            let txt = serde_json::to_string_pretty(&json).map_err(|e| e.to_string())?;
            fs::write(&path_buf, txt).map_err(|e| format!("写入世界书失败: {}", e))?;
            message = format!("世界书已导入: {}", safe_name);
        }
        "preset" => {
            // 预设：写入 OpenAI Settings/<file_name>（原文件即 ST 预设格式）
            if !json.is_object() {
                return Err("预设 JSON 格式不正确".to_string());
            }
            let dir = user_dir.join("OpenAI Settings");
            fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
            path_buf = dir.join(&safe_name);
            let txt = serde_json::to_string_pretty(&json).map_err(|e| e.to_string())?;
            fs::write(&path_buf, txt).map_err(|e| format!("写入预设失败: {}", e))?;
            message = format!("预设已导入: {}", safe_name);
        }
        "regex" => {
            // 正则：单个脚本对象或数组，追加到 settings.json 的 extension_settings.regex
            let scripts: Vec<Value> = if let Some(arr) = json.as_array() {
                arr.clone()
            } else {
                vec![json.clone()]
            };
            if scripts.is_empty() {
                return Err("正则文件为空".to_string());
            }
            let mut settings = read_settings_json(&app)?;
            let added = patch_world_info_in_settings(&mut settings, &[], &scripts);
            write_settings_json(&app, &settings)?;
            path_buf = st_settings_path(&app);
            message = if added > 0 {
                format!("正则已导入并启用（{} 条）", added)
            } else {
                "正则已存在，未重复导入".to_string()
            };
        }
        other => return Err(format!("不支持导入的资源类型: {}", other)),
    }

    Ok(PtResourceImportResult {
        resource_type,
        file_name: safe_name,
        path: path_buf.to_string_lossy().to_string(),
        message,
    })
}

// ─────────────────────────────────────────────────────────────────────────────
// 4. 常用插件（10 个热门第三方扩展）
// ─────────────────────────────────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FeaturedPlugin {
    pub id: String,
    pub name: String,
    pub repo: String,
    pub branch: String,
    pub description: String,
    pub category: String,
    pub stars: u32,
    pub installed: bool,
    pub folder: String,
}

fn featured_plugins() -> Vec<FeaturedPlugin> {
    vec![
        ("tavern-helper", "酒馆助手", "N0VI028/JS-Slash-Runner", "酒馆助手（TavernHelper）：前端界面渲染、脚本、变量与 ST API 增强（随启动器内置、默认安装）", "功能增强", 1558),
        ("echo-chamber", "EchoChamber", "mattjaybe/SillyTavern-EchoChamber", "观众反应：为剧情生成 AI 观众弹幕式反应，增加沉浸感", "玩法扩展", 109),
        ("horae", "Horae 时光记忆", "SenriYuki/SillyTavern-Horae", "记忆增强插件：长对话记忆检索与时间线管理", "记忆增强", 215),
        ("summaryception", "Summaryception", "Lodactio/Extension-Summaryception", "自动摘要记忆：分层总结长对话，节省上下文", "记忆增强", 201),
        ("character-creator", "Character Creator", "bmen25124/SillyTavern-Character-Creator", "用 LLM 辅助创建角色卡（人设/世界书/开场白）", "角色创作", 190),
        ("character-library", "Character Library", "Sillyanonymous/SillyTavern-CharacterLibrary", "角色库管理：发现、整理、管理与切换角色卡", "角色管理", 182),
        ("stepped-thinking", "Stepped Thinking", "cierru/st-stepped-thinking", "让角色分步思考后再回复，提升回复质量", "对话增强", 174),
        ("worldinfo-recommender", "World Info Recommender", "bmen25124/SillyTavern-WorldInfo-Recommender", "根据对话上下文智能推荐世界书条目", "世界书", 139),
        ("pathweaver", "Pathweaver", "mattjaybe/SillyTavern-Pathweaver", "把剧情变成冒险：路线选择与分支探索玩法", "玩法扩展", 130),
        ("image-auto-gen", "Image Auto Generation", "wickedcode01/st-image-auto-generation", "自动根据对话内容生成配图", "图像生成", 126),
        ("top-info-bar", "Chat Top Bar", "SillyTavern/Extension-TopInfoBar", "官方扩展：聊天窗口顶部快捷操作栏", "界面美化", 103),
    ]
    .into_iter()
    .map(|(id, name, repo, desc, cat, stars)| FeaturedPlugin {
        id: id.to_string(),
        name: name.to_string(),
        repo: repo.to_string(),
        branch: "main".to_string(),
        description: desc.to_string(),
        category: cat.to_string(),
        stars,
        installed: false,
        folder: repo.split('/').last().unwrap_or(repo).to_string(),
    })
    .collect()
}

fn user_extensions_dir(app: &AppHandle) -> PathBuf {
    st_data_dir(app).join("default-user").join("extensions")
}

/// 随应用打包的内置扩展目录（与内置酒馆同级：资源目录/builtin-extensions）
fn builtin_extensions_dir(app: &AppHandle) -> Option<PathBuf> {
    let bundled = crate::sillytavern::get_bundled_tavern_path(app.clone()).ok()?;
    let parent = PathBuf::from(bundled).parent()?.to_path_buf();
    for cand in [
        parent.join("builtin-extensions"),
        parent.join("resources").join("builtin-extensions"),
    ] {
        if cand.is_dir() {
            return Some(cand);
        }
    }
    None
}

fn copy_dir_recursive(src: &Path, dst: &Path) -> std::io::Result<()> {
    fs::create_dir_all(dst)?;
    for entry in fs::read_dir(src)? {
        let entry = entry?;
        let to = dst.join(entry.file_name());
        if entry.file_type()?.is_dir() {
            copy_dir_recursive(&entry.path(), &to)?;
        } else {
            fs::copy(entry.path(), &to)?;
        }
    }
    Ok(())
}

// Only the bundled voice-call files from 3.2.4 and 3.2.5–3.2.12 qualify.
// Preserve Git checkouts, disabled extensions, custom edits and newer versions.
fn upgrade_bundled_voice_call(src: &Path, dst: &Path) -> std::io::Result<()> {
    use sha2::{Digest, Sha256};
    if dst.is_symlink() || dst.join(".git").exists() || dst.join("manifest.json.disable").exists() {
        return Ok(());
    }
    let file = dst.join("manifest.json");
    let meta = fs::symlink_metadata(&file)?;
    if !meta.is_file() || meta.len() > 8192 {
        return Ok(());
    }
    let manifest: Value = serde_json::from_slice(&fs::read(&file)?)?;
    let stock: Value = serde_json::from_str(include_str!(
        "../../mobile/android/app/src/main/assets/voice-call-stock.json"
    ))?;
    let Some(hashes) = manifest["version"].as_str().and_then(|v| stock.get(v)) else {
        return Ok(());
    };

    // Validate the entire set before writing. A previous interrupted upgrade
    // may already have copied some files. Write the manifest last for retries.
    let mut changes = Vec::new();
    for name in ["LICENSE", "README.md", "lib.js", "style.css", "index.js", "manifest.json"] {
        let path = dst.join(name);
        let new = fs::read_to_string(src.join(name))?;
        let expected = hashes.get(name).and_then(Value::as_str);
        match fs::symlink_metadata(&path) {
            Ok(m) if m.is_file() && m.len() <= 512 * 1024 => {
                let content = fs::read(&path)?;
                if content == new.as_bytes() { continue; }
                let digest = format!("{:x}", Sha256::digest(&content));
                if Some(digest.as_str()) != expected { return Ok(()); }
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound && expected.is_none() => {}
            _ => return Ok(()),
        }
        changes.push((path, new));
    }
    for (path, new) in changes {
        crate::ui_themes::write_text_atomic(&path, &new)?;
    }
    tracing::info!("已升级内置语音通话插件");
    Ok(())
}

/// 默认安装内置扩展，保留已有的自定义文件与禁用状态。
pub fn ensure_builtin_extensions(app: &AppHandle) {
    let Some(src_root) = builtin_extensions_dir(app) else { return };
    let Ok(entries) = fs::read_dir(&src_root) else { return };
    let dst_root = user_extensions_dir(app);
    for entry in entries.flatten() {
        let src = entry.path();
        if !src.is_dir() { continue; }
        let Some(name) = src.file_name() else { continue };
        if !src.join("manifest.json").exists() { continue; }
        let dst = dst_root.join(name);
        if dst.join("manifest.json").exists() {
            if name == "tavern-realtime-voice-chat" {
                if let Err(e) = upgrade_bundled_voice_call(&src, &dst) {
                    tracing::warn!("升级语音通话插件失败: {}", e);
                }
                continue;
            }
            // Previous releases shipped a ZIP without .git. Only migrate the
            // identical shipped manifest; leave Git installs/customizations alone.
            if name == "JS-Slash-Runner" && !dst.join(".git").exists() {
                let read = |dir: &Path| fs::read_to_string(dir.join("manifest.json")).ok()
                    .and_then(|text| serde_json::from_str::<Value>(&text).ok());
                if let (Some(mut old), Some(new)) = (read(&dst), read(&src)) {
                    if old["auto_update"] == true && new["auto_update"] == false {
                        old["auto_update"] = json!(false);
                        if old == new {
                            let _ = write_private_file(&dst.join("manifest.json"), &new.to_string());
                        }
                    }
                }
            }
            continue;
        }
        // Disabled plugins use manifest.json.disable. Never replace such a directory
        // or a user's partial install when seeding defaults.
        if dst.exists() { continue; }
        let _ = fs::create_dir_all(&dst_root);
        let staging = dst_root.join(format!(".installing-{}", name.to_string_lossy()));
        let _ = fs::remove_dir_all(&staging);
        if copy_dir_recursive(&src, &staging).is_ok() && staging.join("manifest.json").exists() {
            match fs::rename(&staging, &dst) {
                Ok(_) => tracing::info!("已默认安装内置扩展: {} -> {:?}", name.to_string_lossy(), dst),
                Err(e) => {
                    tracing::warn!("默认安装内置扩展失败: {} {}", name.to_string_lossy(), e);
                    let _ = fs::remove_dir_all(&staging);
                }
            }
        } else {
            let _ = fs::remove_dir_all(&staging);
        }
    }
}

#[tauri::command]
pub async fn pt_list_featured_plugins(app: AppHandle) -> Result<Vec<FeaturedPlugin>, String> {
    let ext_dir = user_extensions_dir(&app);
    let mut list = featured_plugins();
    for p in &mut list {
        let dir = ext_dir.join(&p.folder);
        p.installed = dir.join("manifest.json").exists();
        // 读取 manifest 版本/显示名
        if let Ok(txt) = fs::read_to_string(dir.join("manifest.json")) {
            if let Ok(v) = serde_json::from_str::<Value>(&txt) {
                if let Some(n) = v.get("display_name").and_then(|x| x.as_str()) {
                    if !n.is_empty() { p.name = n.to_string(); }
                }
            }
        }
    }
    Ok(list)
}

fn github_zip_candidates(app: &AppHandle, repo: &str, branch: &str) -> Vec<String> {
    let config = crate::config::read_app_config_from_disk(app);
    let mut urls = Vec::new();
    if config.github_proxy.enable && !config.github_proxy.url.is_empty() {
        let prefix = config.github_proxy.url.trim_end_matches('/');
        urls.push(format!("{}/https://github.com/{}/archive/refs/heads/{}.zip", prefix, repo, branch));
    }
    urls.push(format!("https://github.com/{}/archive/refs/heads/{}.zip", repo, branch));
    urls.push(format!("https://codeload.github.com/{}/zip/refs/heads/{}", repo, branch));
    urls
}

#[tauri::command]
pub async fn pt_install_featured_plugin(app: AppHandle, id: String, global: Option<bool>) -> Result<String, String> {
    let plugin = featured_plugins()
        .into_iter()
        .find(|p| p.id == id)
        .ok_or_else(|| "未知的插件".to_string())?;

    let target_root = if global.unwrap_or(false) {
        st_root_dir(&app)
            .ok_or_else(|| "尚未选择酒馆版本，无法安装全局扩展".to_string())?
            .join("public")
            .join("scripts")
            .join("extensions")
            .join("third-party")
    } else {
        user_extensions_dir(&app)
    };
    let dest = target_root.join(&plugin.folder);
    if dest.join("manifest.json").exists() {
        return Err(format!("插件「{}」已经安装", plugin.name));
    }

    let client = build_client(&app, 120)?;
    let mut bytes: Option<Vec<u8>> = None;
    let mut last_err = String::from("下载插件失败");
    for url in github_zip_candidates(&app, &plugin.repo, &plugin.branch) {
        match client.get(&url).send().await {
            Ok(resp) if resp.status().is_success() => {
                match resp.bytes().await {
                    Ok(b) if b.len() > 100 => {
                        bytes = Some(b.to_vec());
                        break;
                    }
                    Ok(_) => last_err = format!("下载内容异常: {}", url),
                    Err(e) => last_err = format!("读取下载内容失败: {}", e),
                }
            }
            Ok(resp) => last_err = format!("HTTP {} ({})", resp.status().as_u16(), url),
            Err(e) => last_err = format!("请求失败: {} ({})", e, url),
        }
    }
    let bytes = bytes.ok_or(last_err)?;

    // 解压（去掉顶层目录）
    let cursor = std::io::Cursor::new(bytes);
    let mut archive = zip::ZipArchive::new(cursor).map_err(|e| format!("插件压缩包解析失败: {}", e))?;
    let staging = target_root.join(format!(".installing-{}", plugin.folder));
    let _ = fs::remove_dir_all(&staging);
    fs::create_dir_all(&staging).map_err(|e| format!("创建目录失败: {}", e))?;
    for i in 0..archive.len() {
        let mut file = match archive.by_index(i) {
            Ok(f) => f,
            Err(_) => continue,
        };
        let enclosed = match file.enclosed_name() {
            Some(p) => p.to_path_buf(),
            None => continue,
        };
        let mut comps = enclosed.components();
        comps.next(); // 去掉 repo-branch 顶层目录
        let rel: PathBuf = comps.collect();
        if rel.as_os_str().is_empty() {
            continue;
        }
        // 跳过 .git 等
        if rel.to_string_lossy().starts_with(".git") {
            continue;
        }
        let out_path = staging.join(&rel);
        if file.name().ends_with('/') {
            let _ = fs::create_dir_all(&out_path);
        } else if let Some(parent) = out_path.parent() {
            let _ = fs::create_dir_all(parent);
            if let Ok(mut out) = fs::File::create(&out_path) {
                let _ = std::io::copy(&mut file, &mut out);
            }
        }
    }
    if !staging.join("manifest.json").exists() {
        let _ = fs::remove_dir_all(&staging);
        return Err("插件包中没有 manifest.json，不是有效的 SillyTavern 扩展".to_string());
    }
    if dest.exists() {
        let _ = fs::remove_dir_all(&dest);
    }
    fs::rename(&staging, &dest).map_err(|e| format!("安装插件失败: {}", e))?;
    Ok(dest.to_string_lossy().to_string())
}

// ─────────────────────────────────────────────────────────────────────────────
// 5. 多 API 供应商管理
// ─────────────────────────────────────────────────────────────────────────────

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ApiProvider {
    pub id: String,
    pub name: String,
    /// openai | responses | anthropic | google
    pub format: String,
    pub base_url: String,
    pub api_key: String,
    pub model: String,
    #[serde(default = "default_true")]
    pub enabled: bool,
    #[serde(default)]
    pub is_default: bool,
}

#[derive(Debug, Serialize, Deserialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
pub struct ApiProviderStore {
    pub providers: Vec<ApiProvider>,
    pub active_id: String,
}

pub fn load_providers_sync(app: &AppHandle) -> Result<ApiProviderStore, String> {
    let path = providers_path(app);
    if let Ok(text) = fs::read_to_string(&path) {
        if let Ok(store) = serde_json::from_str::<ApiProviderStore>(&text) {
            return Ok(store);
        }
    }
    // 迁移旧 secrets.json
    let secrets = read_secrets_map(app)?;
    let mut providers: Vec<ApiProvider> = Vec::new();
    let dt = secrets.get("deepseek_tavern");
    let dt_key = dt.and_then(|v| v.get("apiKey")).and_then(|v| v.as_str()).unwrap_or("").to_string();
    let dt_model = dt.and_then(|v| v.get("model")).and_then(|v| v.as_str()).unwrap_or("").to_string();
    providers.push(ApiProvider {
        id: "deepseek_tavern".into(),
        name: "酒馆专属大模型".into(),
        format: "openai".into(),
        base_url: "https://deepseektavern.com/v1".into(),
        api_key: dt_key,
        model: if dt_model.is_empty() { "deepseek-tavern-v2-pro-ooc".into() } else { dt_model },
        enabled: true,
        is_default: true,
    });
    if let Some(oa) = secrets.get("openai") {
        let k = oa.get("apiKey").and_then(|v| v.as_str()).unwrap_or("");
        if !k.is_empty() {
            providers.push(ApiProvider {
                id: "openai".into(),
                name: "OpenAI".into(),
                format: "openai".into(),
                base_url: oa.get("endpoint").and_then(|v| v.as_str()).unwrap_or("https://api.openai.com/v1").into(),
                api_key: k.to_string(),
                model: oa.get("model").and_then(|v| v.as_str()).unwrap_or("gpt-4o").into(),
                enabled: true,
                is_default: false,
            });
        }
    }
    Ok(ApiProviderStore {
        providers,
        active_id: "deepseek_tavern".into(),
    })
}

async fn load_providers(app: &AppHandle) -> Result<ApiProviderStore, String> {
    load_providers_sync(app)
}

#[tauri::command]
pub async fn pt_list_providers(app: AppHandle) -> Result<ApiProviderStore, String> {
    let store = load_providers_sync(&app)?;
    Ok(store)
}

fn persist_providers(app: &AppHandle, store: &ApiProviderStore) -> Result<(), String> {
    let txt = serde_json::to_string_pretty(store).map_err(|e| e.to_string())?;
    write_private_file(&providers_path(app), &txt)?;
    // 同步旧 positions：把酒馆专属/OpenAI 兼容供应商写回 secrets.json（供旧逻辑 & DT 读取）
    let mut legacy = serde_json::Map::new();
    if let Some(p) = store.providers.iter().find(|p| p.id == "deepseek_tavern") {
        legacy.insert("deepseek_tavern".into(), json!({
            "apiKey": p.api_key,
            "model": p.model,
            "endpoint": p.base_url,
            "enabled": p.enabled
        }));
    }
    if let Some(p) = store.providers.iter().find(|p| p.id == "openai") {
        legacy.insert("openai".into(), json!({
            "apiKey": p.api_key,
            "model": p.model,
            "endpoint": p.base_url,
            "enabled": p.enabled
        }));
    }
    if !legacy.is_empty() {
        let st_data = st_data_dir(app);
        let path = st_data.join("default-user").join("secrets.json");
        if let Ok(text) = fs::read_to_string(&path) {
            if let Ok(mut map) = serde_json::from_str::<serde_json::Map<String, Value>>(&text) {
                for (k, v) in legacy {
                    map.insert(k, v);
                }
                if let Ok(txt) = serde_json::to_string_pretty(&map) {
                    write_private_file(&path, &txt)?;
                }
            }
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn pt_save_providers(app: AppHandle, store: ApiProviderStore) -> Result<(), String> {
    persist_providers(&app, &store)?;
    Ok(())
}

async fn upsert_tavern_provider(app: &AppHandle, api_key: &str) -> Result<(), String> {
    let mut store = load_providers_sync(app)?;
    let cfg = crate::config::read_app_config_from_disk(app).pixel_tavern;
    if let Some(p) = store.providers.iter_mut().find(|p| p.id == "deepseek_tavern") {
        p.api_key = api_key.to_string();
        p.base_url = "https://deepseektavern.com/v1".to_string();
        p.format = "openai".into();
        if p.model.is_empty() { p.model = cfg.preferred_model.clone(); }
        p.enabled = true;
        p.is_default = true;
    } else {
        store.providers.insert(0, ApiProvider {
            id: "deepseek_tavern".into(),
            name: "酒馆专属大模型".into(),
            format: "openai".into(),
            base_url: "https://deepseektavern.com/v1".into(),
            api_key: api_key.to_string(),
            model: cfg.preferred_model.clone(),
            enabled: true,
            is_default: true,
        });
    }
    if store.active_id.is_empty() {
        store.active_id = "deepseek_tavern".into();
    }
    persist_providers(app, &store)
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderTestResult {
    pub ok: bool,
    pub msg: String,
    pub models: Vec<String>,
}

fn format_base(provider: &ApiProvider) -> String {
    let base = provider.base_url.trim().trim_end_matches('/');
    if matches!(provider.format.as_str(), "openai" | "responses") {
        let suffix = if provider.format == "responses" { "/responses" } else { "/chat/completions" };
        return base.strip_suffix(suffix).unwrap_or(base).trim_end_matches('/').to_string();
    }
    base.to_string()
}

/// 获取供应商模型列表（兼容四种格式）
async fn fetch_models_for(app: &AppHandle, provider: &ApiProvider) -> Result<Vec<String>, String> {
    let client = build_client(app, 20)?;
    let base = format_base(provider);
    let key = provider.api_key.trim();
    match provider.format.as_str() {
        "google" => {
            let root = base.trim_end_matches("/v1beta").trim_end_matches("/v1");
            let url = format!("{}/v1beta/models?key={}", root, url_encode(key));
            let resp = client.get(&url).send().await.map_err(|e| format!("请求失败: {}", e))?;
            let status = resp.status();
            let body: Value = resp.json().await.unwrap_or(Value::Null);
            if !status.is_success() {
                return Err(format!("Google API 错误 (HTTP {}): {}", status.as_u16(), body.get("error").and_then(|e| e.get("message")).and_then(|m| m.as_str()).unwrap_or("")));
            }
            let mut models = Vec::new();
            if let Some(arr) = body.get("models").and_then(|m| m.as_array()) {
                for m in arr {
                    if let Some(name) = m.get("name").and_then(|n| n.as_str()) {
                        let methods = m.get("supportedGenerationMethods").and_then(|v| v.as_array());
                        let ok = methods
                            .map(|ms| ms.iter().any(|x| x.as_str() == Some("generateContent")))
                            .unwrap_or(true);
                        if ok {
                            models.push(name.trim_start_matches("models/").to_string());
                        }
                    }
                }
            }
            Ok(models)
        }
        "anthropic" => {
            let url = format!("{}/models", base);
            let resp = client
                .get(&url)
                .header("x-api-key", key)
                .header("anthropic-version", "2023-06-01")
                .send()
                .await
                .map_err(|e| format!("请求失败: {}", e))?;
            let status = resp.status();
            let body: Value = resp.json().await.unwrap_or(Value::Null);
            if !status.is_success() {
                return Err(format!("Anthropic API 错误 (HTTP {}): {}", status.as_u16(), body.get("error").and_then(|e| e.get("message")).and_then(|m| m.as_str()).unwrap_or("")));
            }
            let models = body
                .get("data")
                .and_then(|d| d.as_array())
                .map(|a| a.iter().filter_map(|m| m.get("id").and_then(|v| v.as_str()).map(String::from)).collect())
                .unwrap_or_default();
            Ok(models)
        }
        _ => {
            let url = format!("{}/models", base);
            let resp = client
                .get(&url)
                .header("Authorization", format!("Bearer {}", key))
                .send()
                .await
                .map_err(|e| format!("请求失败: {}", e))?;
            let status = resp.status();
            let body: Value = resp.json().await.unwrap_or(Value::Null);
            if !status.is_success() {
                let msg = body
                    .get("error")
                    .and_then(|e| e.get("message"))
                    .and_then(|m| m.as_str())
                    .unwrap_or("");
                return Err(format!("API 错误 (HTTP {}): {}", status.as_u16(), msg));
            }
            let models = body
                .get("data")
                .and_then(|d| d.as_array())
                .map(|a| a.iter().filter_map(|m| m.get("id").and_then(|v| v.as_str()).map(String::from)).collect())
                .unwrap_or_default();
            Ok(models)
        }
    }
}

#[tauri::command]
pub async fn pt_fetch_provider_models(app: AppHandle, provider: ApiProvider) -> Result<Vec<String>, String> {
    fetch_models_for(&app, &provider).await
}

#[tauri::command]
pub async fn pt_test_provider(app: AppHandle, provider: ApiProvider) -> Result<ProviderTestResult, String> {
    match fetch_models_for(&app, &provider).await {
        Ok(models) => Ok(ProviderTestResult {
            ok: !models.is_empty(),
            msg: if models.is_empty() { "未获取到模型，请检查地址或手动输入模型名".into() }
                else { format!("已获取 {} 个模型，请在酒馆中发送消息验证回复", models.len()) },
            models,
        }),
        Err(e) => Ok(ProviderTestResult {
            ok: false,
            msg: e,
            models: Vec::new(),
        }),
    }
}

#[tauri::command]
pub async fn pt_apply_provider_to_st(app: AppHandle, id: String) -> Result<Vec<String>, String> {
    let providers = load_providers_sync(&app)?;
    let provider = providers
        .providers
        .iter()
        .find(|p| p.id == id)
        .cloned()
        .ok_or_else(|| "未找到该 API 供应商".to_string())?;
    apply_provider_internal(&app, Some(&provider), false)
}

#[tauri::command]
pub async fn pt_get_pixel_tavern_config(app: AppHandle) -> Result<crate::types::PixelTavernConfig, String> {
    Ok(crate::config::read_app_config_from_disk(&app).pixel_tavern)
}

#[tauri::command]
pub async fn pt_save_pixel_tavern_config(
    app: AppHandle,
    config: crate::types::PixelTavernConfig,
) -> Result<(), String> {
    let mut app_cfg = crate::config::read_app_config_from_disk(&app);
    app_cfg.pixel_tavern = config;
    crate::config::write_app_config_to_disk(&app, &app_cfg)
}

// ─────────────────────────────────────────────────────────────────────────────
// 客户端信息（介绍页展示）
// ─────────────────────────────────────────────────────────────────────────────

#[tauri::command]
pub async fn pt_site_info(app: AppHandle) -> Result<Value, String> {
    let client = build_client(&app, 10)?;
    let stats: Value = match client
        .get(format!("{}/api/client-downloads/stats", CHAT_BASE))
        .send()
        .await
    {
        Ok(r) => r.json::<Value>().await.unwrap_or(Value::Null),
        Err(_) => Value::Null,
    };
    Ok(json!({
        "siteUrl": CHAT_BASE,
        "tavernUrl": TAVERN_BASE,
        "wikiUrl": "https://sillytaverncn.com/",
        "downloadPage": format!("{}/download", CHAT_BASE),
        "clientStats": stats,
    }))
}

#[tauri::command]
pub async fn pt_fetch_image(app: AppHandle, url: String) -> Result<String, String> {
    // 只允许像素酒馆相关域名，避免成为任意 SSRF 代理
    let parsed: tauri::Url = url.parse().map_err(|_| "图片地址不合法".to_string())?;
    if parsed.scheme() != "https" {
        return Err("只支持 https 图片".to_string());
    }
    let host = parsed.host_str().unwrap_or("").to_lowercase();
    if !(host.ends_with("xstavern.com") || host.ends_with("deepseektavern.com")) {
        return Err("不支持的图片域名".to_string());
    }
    let client = build_client(&app, 20)?;
    let resp = client
        .get(&url)
        .header("Referer", format!("{}/", CHAT_BASE))
        .header("Origin", CHAT_BASE)
        .send()
        .await
        .map_err(|e| format!("图片加载失败: {}", e))?;
    let status = resp.status();
    if !status.is_success() {
        return Err(format!("图片加载失败: HTTP {}", status.as_u16()));
    }
    let content_type = resp
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("image/webp")
        .split(';')
        .next()
        .unwrap_or("image/webp")
        .to_string();
    let bytes = resp.bytes().await.map_err(|e| format!("读取图片失败: {}", e))?;
    if bytes.len() > 8 * 1024 * 1024 {
        return Err("图片过大".to_string());
    }
    let b64 = crate::deep_tavern::character_reader::simple_base64_encode(&bytes);
    Ok(format!("data:{};base64,{}", content_type, b64))
}

#[cfg(test)]
mod launcher_chat_tests {
    use super::*;

    fn provider() -> ApiProvider {
        ApiProvider {
            id: "local".into(),
            name: "test".into(),
            base_url: "http://127.0.0.1:8080/v1/chat/completions/".into(),
            api_key: "test-slot".into(),
            format: "openai".into(),
            model: "test-model".into(),
            enabled: true,
            is_default: false,
        }
    }

    #[test]
    fn applying_a_chat_model_selects_the_st_dispatcher_and_preserves_user_fields() {
        let mut settings = json!({
            "main_api": "koboldhorde", "accountStorage": { "another": "42" },
            "power_user": { "theme": "my theme" },
            "oai_settings": { "custom_url": "https://previous.invalid", "custom_include_headers": "old" }
        });
        let mut secrets = serde_json::Map::new();
        apply_provider_chat_settings(&mut settings, &mut secrets, &provider()).unwrap();
        assert_eq!(settings["main_api"], "openai");
        assert_eq!(settings["oai_settings"]["custom_url"], "http://127.0.0.1:8080/v1");
        assert_eq!(settings["oai_settings"]["custom_model"], "test-model");
        assert!(settings["oai_settings"]["custom_include_headers"].is_null());
        assert_eq!(settings["power_user"]["auto_connect"], true);
        assert_eq!(settings["power_user"]["theme"], "my theme");
        assert_eq!(settings["accountStorage"]["another"], "42");
        let revision = settings["accountStorage"]["tavernLauncherChatRevision"].clone();
        let slot_id = secrets["api_key_custom"][0]["id"].clone();
        apply_provider_chat_settings(&mut settings, &mut secrets, &provider()).unwrap();
        assert_ne!(settings["accountStorage"]["tavernLauncherChatRevision"], revision);
        assert_eq!(secrets["api_key_custom"][0]["id"], slot_id);
    }

    #[test]
    fn api_keys_are_switched_without_deleting_manual_slots() {
        let mut secrets = serde_json::Map::new();
        secrets.insert("api_key_custom".into(), json!([{
            "id": "manual", "active": true, "label": "custom", "value": "original"
        }]));
        ensure_secret(&mut secrets, "api_key_custom", "replacement");
        assert_eq!(secrets["api_key_custom"][0]["active"], false);
        assert_eq!(secrets["api_key_custom"][1]["active"], true);
        ensure_secret(&mut secrets, "api_key_custom", "");
        assert_eq!(secrets["api_key_custom"].as_array().unwrap().len(), 1);
        assert_eq!(secrets["api_key_custom"][0]["id"], "manual");
        assert_eq!(secrets["api_key_custom"][0]["active"], false);
        ensure_secret(&mut secrets, "api_key_custom", "original");
        assert_eq!(secrets["api_key_custom"][0]["id"], "manual");
        assert_eq!(secrets["api_key_custom"][0]["active"], true);
    }

    #[test]
    fn invalid_or_placeholder_providers_cannot_overwrite_a_working_connection() {
        let mut settings = json!({"main_api":"textgenerationwebui"});
        let mut secrets = serde_json::Map::new();
        for bad in [
            ApiProvider { enabled: false, ..provider() },
            ApiProvider { base_url: "file:///tmp".into(), ..provider() },
            ApiProvider { model: "".into(), ..provider() },
            ApiProvider { api_key: "abc****".into(), ..provider() },
            ApiProvider { id: "deepseek_tavern".into(), api_key: "".into(), ..provider() },
        ] {
            assert!(apply_provider_chat_settings(&mut settings, &mut secrets, &bad).is_err());
            assert_eq!(settings, json!({"main_api":"textgenerationwebui"}));
            assert!(secrets.is_empty());
        }
    }

    #[test]
    fn other_chat_sources_also_require_openai_as_main_api() {
        for (format, source, field) in [("google", "makersuite", "google_model"), ("anthropic", "claude", "claude_model")] {
            let mut s = json!({});
            let mut keys = serde_json::Map::new();
            let p = ApiProvider { format: format.into(), ..provider() };
            apply_provider_chat_settings(&mut s, &mut keys, &p).unwrap();
            assert_eq!(s["main_api"], "openai");
            assert_eq!(s["oai_settings"]["chat_completion_source"], source);
            assert_eq!(s["oai_settings"][field], "test-model");
            assert_eq!(s["power_user"]["auto_connect"], true);
        }
    }

    #[test]
    fn first_launch_after_early_login_merges_nested_defaults() {
        let mut s = json!({"main_api":"openai","power_user":{"theme":"custom"},"oai_settings":{"custom_model":"my-model"}});
        crate::ui_themes::complete_initial_settings(&mut s, &json!({
            "firstRun":true, "main_api":"koboldhorde", "power_user":{"theme":"default","tokenizer":1},
            "oai_settings":{"custom_model":"","stream_openai":true},"extension_settings":{"tts":{"currentProvider":"System"}}
        }));
        assert_eq!(s["firstRun"], true);
        assert_eq!(s["power_user"]["tokenizer"], 1);
        assert_eq!(s["power_user"]["theme"], "custom");
        assert_eq!(s["oai_settings"]["custom_model"], "my-model");
        assert_eq!(s["oai_settings"]["stream_openai"], true);
        assert_eq!(s["main_api"], "openai");
        assert_eq!(s["extension_settings"]["tts"]["currentProvider"], "System");
    }
}
