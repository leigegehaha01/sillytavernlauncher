use serde_json::Value;
use tauri::AppHandle;

#[derive(serde::Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct BalanceInfo {
    /// 是否成功获取
    pub success: bool,
    /// 可用余额（元）
    pub balance: f64,
    /// 是否余额不足（< 5 元）
    pub low_balance: bool,
    /// 错误信息（获取失败时）
    pub error: String,
}

/// Query account balance from deepseektavern.com API.
/// Tries common OpenAI-compatible balance endpoints.
#[tauri::command]
pub async fn dt_get_balance(
    _app: AppHandle,
    endpoint: String,
    api_key: String,
) -> Result<BalanceInfo, String> {
    if api_key.is_empty() || api_key.contains('*') {
        return Ok(BalanceInfo {
            success: false,
            balance: 0.0,
            low_balance: true,
            error: "API Key 未配置".to_string(),
        });
    }

    let client = reqwest::Client::new();

    let ep = endpoint.trim_end_matches('/');
    // New API 的管理接口在根路径下（不带 /v1），而 chat 端点是 .../v1
    let origin = ep.strip_suffix("/v1").unwrap_or(ep).trim_end_matches('/');

    // Try multiple common balance endpoints used by OpenAI-compatible providers
    // 1) New API 的 /api/usage/token/ 支持直接用 sk- 令牌查询额度（deepseektavern.com 实测可用）
    // 2) 其余为 OpenAI 兼容格式的常见余额端点
    let balance_urls = [
        format!("{}/api/usage/token/", origin),
        format!("{}/api/user/self", origin),
        format!("{}/dashboard/billing/credit_grants", ep),
        format!("{}/dashboard/billing/subscription", ep),
        format!("{}/dashboard/billing/usage", ep),
        format!("{}/user/info", ep),
    ];

    for url in &balance_urls {
        let resp = client
            .get(url)
            .header("Authorization", format!("Bearer {}", api_key))
            .timeout(std::time::Duration::from_secs(10))
            .send()
            .await;

        match resp {
            Ok(r) => {
                let status = r.status();
                if !status.is_success() {
                    continue;
                }
                let body: Value = match r.json().await {
                    Ok(b) => b,
                    Err(_) => continue,
                };

                // 无限额度令牌：余额不可计算，返回「余额未知」而不是查询失败
                let unlimited = body
                    .get("data")
                    .and_then(|d| d.get("unlimited_quota"))
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false);
                if unlimited {
                    return Ok(BalanceInfo {
                        success: true,
                        balance: -1.0,
                        low_balance: false,
                        error: String::new(),
                    });
                }

                // Try extracting balance from various response formats
                if let Some(bal) = extract_balance(&body) {
                    return Ok(BalanceInfo {
                        success: true,
                        balance: bal,
                        low_balance: bal >= 0.0 && bal < 5.0,
                        error: String::new(),
                    });
                }
            }
            Err(_) => continue,
        }
    }

    // All endpoints failed — return unknown but not error
    Ok(BalanceInfo {
        success: false,
        balance: -1.0,
        low_balance: false,
        error: "无法获取余额信息".to_string(),
    })
}

/// Try to extract balance from various API response formats
fn extract_balance(body: &Value) -> Option<f64> {
    // Format 1: { "total_available": number }
    if let Some(v) = body.get("total_available").and_then(|v| v.as_f64()) {
        return Some(v);
    }

    // Format 2: { "credit_grants": [{ "remaining_amount": number }] }
    if let Some(grants) = body.get("credit_grants").and_then(|v| v.as_array()) {
        let total: f64 = grants
            .iter()
            .filter_map(|g| g.get("remaining_amount").and_then(|v| v.as_f64()))
            .sum();
        if total > 0.0 {
            return Some(total);
        }
    }

    // Format 3: { "data": { "balance": number } }
    if let Some(v) = body.get("data").and_then(|d| d.get("balance")).and_then(|v| v.as_f64()) {
        return Some(v);
    }

    // Format 4: { "data": { "credit": number } }
    if let Some(v) = body.get("data").and_then(|d| d.get("credit")).and_then(|v| v.as_f64()) {
        return Some(v);
    }

    // Format 5: { "balance": number }
    if let Some(v) = body.get("balance").and_then(|v| v.as_f64()) {
        return Some(v);
    }

    // Format 6: { "remaining": number }
    if let Some(v) = body.get("remaining").and_then(|v| v.as_f64()) {
        return Some(v);
    }

    // Format 7: { "data": { "total_available": number } }
    if let Some(v) = body.get("data").and_then(|d| d.get("total_available")).and_then(|v| v.as_f64()) {
        return Some(v);
    }

    // Format 8: New API / One API format: { "data": { "quota": number } } — quota is usually in cents
    if let Some(v) = body.get("data").and_then(|d| d.get("quota")).and_then(|v| v.as_f64()) {
        // Quota might be in cents (分), convert to yuan
        if v != 0.0 {
            return Some(v / 100.0);
        }
    }

    None
}
