use serde_json::Value;
use std::fs;
use std::path::PathBuf;
use tauri::AppHandle;

#[derive(serde::Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ApiProviderConfig {
    pub key: String,
    pub label: String,
    pub endpoint: String,
    pub api_key: String,
    pub model: String,
    pub enabled: bool,
    /// API 格式：openai / responses / anthropic / google
    #[serde(default = "default_openai_format")]
    pub format: String,
}

fn default_openai_format() -> String {
    "openai".to_string()
}

fn get_secrets_path(app: &AppHandle) -> PathBuf {
    let data_dir = crate::utils::get_st_data_dir(app);
    data_dir.join("default-user").join("secrets.json")
}

/// Read all API provider configurations from secrets.json.
/// Always includes "酒馆专属模型" as a default provider (even if not in secrets.json),
/// so the UI always has at least one selectable API option.
#[tauri::command]
pub async fn dt_get_api_config(app: AppHandle) -> Result<Vec<ApiProviderConfig>, String> {
    // 优先读取启动器的新版多供应商配置 providers.json
    if let Ok(store) = crate::pixel_tavern::load_providers_sync(&app) {
        if !store.providers.is_empty() {
            let mut out: Vec<ApiProviderConfig> = store
                .providers
                .iter()
                .map(|p| ApiProviderConfig {
                    key: p.id.clone(),
                    label: p.name.clone(),
                    endpoint: p.base_url.clone(),
                    api_key: p.api_key.clone(),
                    model: p.model.clone(),
                    enabled: p.enabled,
                    format: p.format.clone(),
                })
                .collect();
            // 把当前激活的供应商排到最前
            if let Some(pos) = out.iter().position(|p| p.key == store.active_id) {
                let active = out.remove(pos);
                out.insert(0, active);
            }
            if !out.is_empty() && !out.iter().any(|p| p.enabled) {
                out[0].enabled = true;
            }
            return Ok(out);
        }
    }

    let app_clone = app.clone();
    tokio::task::spawn_blocking(move || {
        let mut providers: Vec<ApiProviderConfig> = Vec::new();

        // Try reading secrets.json for configured providers
        let path = get_secrets_path(&app_clone);
        let secrets: Value = match fs::read_to_string(&path) {
            Ok(content) => serde_json::from_str(&content).unwrap_or(Value::Null),
            Err(_) => Value::Null,
        };

        // Known provider keys and their labels + default endpoints + default models
        let known: &[(&str, &str, &str, &str)] = &[
            ("deepseek_tavern", "酒馆专属模型", "https://deepseektavern.com/v1", "deepseek-tavern-v2-pro-ooc"),
            ("openai", "OpenAI 兼容", "https://api.openai.com/v1", "gpt-4o"),
        ];

        let mut found_deepseek_tavern = false;

        for (key, label, default_endpoint, default_model) in known {
            if let Some(cfg) = secrets.get(*key) {
                let api_key = cfg.get("apiKey").and_then(|v| v.as_str()).unwrap_or("").to_string();
                if api_key.is_empty() || api_key.contains('*') {
                    // masked or empty key — still include deepseek_tavern with default values
                    if *key == "deepseek_tavern" {
                        found_deepseek_tavern = true;
                        providers.push(ApiProviderConfig {
                            key: key.to_string(),
                            label: label.to_string(),
                            endpoint: cfg.get("endpoint")
                                .and_then(|v| v.as_str())
                                .unwrap_or(*default_endpoint)
                                .to_string(),
                            api_key: String::new(),
                            model: cfg.get("model").and_then(|v| v.as_str()).unwrap_or(*default_model).to_string(),
                            enabled: cfg.get("enabled").and_then(|v| v.as_bool()).unwrap_or(true),
                            format: "openai".to_string(),
                        });
                    }
                    continue;
                }
                let endpoint = cfg.get("endpoint")
                    .and_then(|v| v.as_str())
                    .unwrap_or(*default_endpoint)
                    .to_string();
                let model = cfg.get("model").and_then(|v| v.as_str()).unwrap_or(*default_model).to_string();
                let enabled = cfg.get("enabled").and_then(|v| v.as_bool()).unwrap_or(*key == "deepseek_tavern");

                if *key == "deepseek_tavern" {
                    found_deepseek_tavern = true;
                }

                providers.push(ApiProviderConfig {
                    key: key.to_string(),
                    label: label.to_string(),
                    endpoint,
                    api_key,
                    model,
                    enabled,
                    format: "openai".to_string(),
                });
            }
        }

        // If deepseek_tavern was not in secrets.json at all, add a default one.
        // 只有当其他供应商都没有被启用时才默认启用它，避免抢占用户已配置好的 OpenAI 兼容供应商。
        if !found_deepseek_tavern {
            let any_other_enabled = providers.iter().any(|p| p.enabled);
            providers.insert(0, ApiProviderConfig {
                key: "deepseek_tavern".to_string(),
                label: "酒馆专属模型".to_string(),
                endpoint: "https://deepseektavern.com/v1".to_string(),
                api_key: String::new(),
                model: "deepseek-tavern-v2-pro-ooc".to_string(),
                enabled: !any_other_enabled,
                format: "openai".to_string(),
            });
        }

        // Ensure at least the first provider (deepseek_tavern) is enabled
        if !providers.is_empty() && !providers.iter().any(|p| p.enabled) {
            providers[0].enabled = true;
        }

        Ok(providers)
    })
    .await
    .map_err(|e| e.to_string())?
}
