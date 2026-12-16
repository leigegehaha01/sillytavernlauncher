/// SillyTavern API 代理模块
///
/// DeepTavern 前端无法直接请求 SillyTavern HTTP API（CORS/CSRF 限制），
/// 通过 Tauri 后端代理转发请求。
use reqwest::Client;
use serde_json::Value;
use std::time::Duration;
use tauri::AppHandle;

/// 读取 SillyTavern 实际生效的端口/协议，构造服务基础 URL
///
/// 优先读取当前 ST 数据目录下的 config.yaml（与启动器启动 SillyTavern 时使用的是同一份），
/// 读取失败时回退到默认值 http://localhost:8000。
fn get_st_base_url(app: &AppHandle) -> String {
    let st_data = crate::utils::get_st_data_dir(app);
    let config_path = st_data.join("config.yaml");

    let mut port: u16 = 8000;
    let mut protocol = "http".to_string();
    let mut listen_address = String::new();

    if let Ok(content) = std::fs::read_to_string(&config_path) {
        if let Ok(yaml) = serde_yaml::from_str::<serde_yaml::Value>(&content) {
            if let Some(p) = yaml.get("port").and_then(|v| v.as_u64()) {
                if p > 0 && p <= 65535 {
                    port = p as u16;
                }
            }
            if let Some(p) = yaml.get("protocol").and_then(|v| v.as_str()) {
                if p.eq_ignore_ascii_case("https") {
                    protocol = "https".to_string();
                }
            }
            if let Some(a) = yaml.get("listenAddress").and_then(|v| v.as_str()) {
                listen_address = a.trim().to_string();
            }
        }
    }

    let host = match listen_address.as_str() {
        "" | "0.0.0.0" | "::" | "[::]" => "localhost".to_string(),
        other => other.to_string(),
    };

    format!("{}://{}:{}", protocol, host, port)
}

/// 获取 SillyTavern 的 CSRF token 以及对应会话 Cookie。
///
/// SillyTavern 的 CSRF 采用「session 记忆」模式（csrf-sync），
/// GET /csrf-token 会下发会话 Cookie，POST 时必须同时带上该 Cookie 与 x-csrf-token 请求头。
async fn get_csrf_token(client: &Client, base_url: &str) -> Result<(String, Option<String>), String> {
    let url = format!("{}/csrf-token", base_url);
    let resp = client
        .get(&url)
        .timeout(Duration::from_secs(5))
        .send()
        .await
        .map_err(|e| format!("获取 CSRF token 失败: {}", e))?;

    if !resp.status().is_success() {
        return Err(format!("CSRF 请求失败: HTTP {}", resp.status()));
    }

    // 收集 set-cookie 中的 name=value
    let cookies: Vec<String> = resp
        .headers()
        .get_all(reqwest::header::SET_COOKIE)
        .iter()
        .filter_map(|v| v.to_str().ok())
        .filter_map(|s| s.split(';').next())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect();
    let cookie_header = if cookies.is_empty() { None } else { Some(cookies.join("; ")) };

    let body: Value = resp
        .json()
        .await
        .map_err(|e| format!("解析 CSRF 响应失败: {}", e))?;

    let token = body
        .get("token")
        .and_then(|t| t.as_str())
        .map(String::from)
        .ok_or_else(|| "CSRF 响应中缺少 token 字段".to_string())?;

    Ok((token, cookie_header))
}

/// 代理 SillyTavern API 请求
///
/// 前端调用时传入 path 和 body，后端负责：
/// 1. 获取 CSRF token 与会话 Cookie
/// 2. 构造完整 URL（只允许站内路径）
/// 3. 添加必要的请求头（x-csrf-token / Cookie）
/// 4. 转发请求并返回响应
#[tauri::command]
pub async fn dt_proxy_st_api(
    app: AppHandle,
    path: String,
    body: Value,
) -> Result<Value, String> {
    // 只允许以 / 开头的站内路径，拒绝会改变 URL 主机/协议的内容
    if !path.starts_with('/')
        || path.contains("://")
        || path.contains('@')
        || path.contains('\\')
        || path.chars().any(|c| c.is_whitespace() || c.is_control())
    {
        return Err(format!("非法的 API 路径: {}", path));
    }

    let base_url = get_st_base_url(&app);
    let client = Client::new();

    // 先获取 CSRF token 与对应会话 Cookie
    let (csrf_token, cookie_header) = get_csrf_token(&client, &base_url).await?;

    let url = format!("{}{}", base_url, path);

    tracing::info!("DeepTavern ST proxy: POST {}", url);

    let mut req = client
        .post(&url)
        .header("Content-Type", "application/json")
        .header("x-csrf-token", &csrf_token)
        .json(&body)
        .timeout(Duration::from_secs(30));
    if let Some(cookie) = cookie_header {
        req = req.header(reqwest::header::COOKIE, cookie);
    }

    let resp = req
        .send()
        .await
        .map_err(|e| format!("SillyTavern API 请求失败: {}", e))?;

    let status = resp.status();
    if !status.is_success() {
        let err_body = resp.text().await.unwrap_or_default();
        let preview: String = err_body.chars().take(200).collect();
        return Err(format!("SillyTavern API 错误: HTTP {} — {}", status.as_u16(), preview));
    }

    let result: Value = resp
        .json()
        .await
        .map_err(|e| format!("解析 SillyTavern 响应失败: {}", e))?;

    Ok(result)
}

/// 检测 SillyTavern 服务是否可用
#[tauri::command]
pub async fn dt_check_st_available(app: AppHandle) -> Result<bool, String> {
    let base_url = get_st_base_url(&app);
    let client = Client::new();

    let url = format!("{}/csrf-token", base_url);
    match client
        .get(&url)
        .timeout(Duration::from_secs(3))
        .send()
        .await
    {
        Ok(resp) if resp.status().is_success() => Ok(true),
        Ok(resp) => {
            tracing::warn!("SillyTavern 服务返回非 200: HTTP {}", resp.status());
            Ok(false)
        }
        Err(_) => Ok(false),
    }
}
