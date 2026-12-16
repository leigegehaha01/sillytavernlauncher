use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::OnceLock;
use std::time::Duration;

use futures_util::StreamExt;
use serde_json::Value;
use tauri::{AppHandle, Emitter};
use tokio::sync::Notify;

/// 当前正在进行的生成 id（0 表示没有）
static ACTIVE_GENERATION: AtomicU64 = AtomicU64::new(0);
/// 已被取消的生成 id
static CANCELLED_GENERATION: AtomicU64 = AtomicU64::new(0);
/// 下一个生成的 id
static NEXT_GENERATION: AtomicU64 = AtomicU64::new(1);
/// 单次等待流数据的空闲超时（不是总时长上限）
const STREAM_IDLE_TIMEOUT: Duration = Duration::from_secs(120);

fn cancel_notify() -> &'static Notify {
    static NOTIFY: OnceLock<Notify> = OnceLock::new();
    NOTIFY.get_or_init(Notify::new)
}

/// 异步等待某个生成 id 被取消
async fn wait_for_cancel(id: u64) {
    loop {
        let notified = cancel_notify().notified();
        tokio::pin!(notified);
        notified.as_mut().enable();
        if CANCELLED_GENERATION.load(Ordering::SeqCst) == id {
            return;
        }
        notified.await;
    }
}

/// Chat completion parameters sent from the frontend.
/// 前端发送的是 snake_case 键名（temperature / top_p / max_tokens ...）
#[derive(serde::Deserialize, Clone, Default)]
pub struct ChatParams {
    pub temperature: Option<f64>,
    pub top_p: Option<f64>,
    pub top_k: Option<f64>,
    pub max_tokens: Option<u32>,
    pub frequency_penalty: Option<f64>,
    pub presence_penalty: Option<f64>,
}

struct GenCtx {
    gen_id: u64,
    client_id: Option<String>,
}

#[derive(PartialEq)]
enum ThinkState { None, Open, Closed }

#[derive(Debug)]
enum LineOutcome {
    Continue,
    Done,
    Error(String),
}

fn clear_active_generation(gen_id: u64) {
    if ACTIVE_GENERATION.load(Ordering::SeqCst) == gen_id {
        ACTIVE_GENERATION.store(0, Ordering::SeqCst);
    }
}

fn with_client_id(mut payload: Value, client_id: &Option<String>) -> Value {
    if let (Some(id), Some(obj)) = (client_id, payload.as_object_mut()) {
        obj.insert("client_id".to_string(), Value::String(id.clone()));
    }
    payload
}

fn emit_delta(app: &AppHandle, delta: &str, finish: Option<&str>, ctx: &GenCtx) {
    if delta.is_empty() && finish.is_none() {
        return;
    }
    let payload = with_client_id(
        serde_json::json!({
            "delta": delta,
            "finish_reason": finish,
        }),
        &ctx.client_id,
    );
    let _ = app.emit("dt-stream-chunk", payload);
}

fn finish_generation(app: &AppHandle, think_state: &mut ThinkState, ctx: &GenCtx) {
    if *think_state == ThinkState::Open {
        *think_state = ThinkState::Closed;
        emit_delta(app, "\n</thinking>\n\n", None, ctx);
    }
    let payload = with_client_id(serde_json::json!({}), &ctx.client_id);
    let _ = app.emit("dt-stream-done", payload);
    clear_active_generation(ctx.gen_id);
}

fn emit_error(app: &AppHandle, ctx: &GenCtx, msg: String) {
    let payload = with_client_id(serde_json::json!({"error": msg}), &ctx.client_id);
    let _ = app.emit("dt-stream-error", payload);
    clear_active_generation(ctx.gen_id);
}

fn push_reasoning(app: &AppHandle, st: &mut ThinkState, ctx: &GenCtx, reasoning: &str) {
    if reasoning.is_empty() {
        return;
    }
    match *st {
        ThinkState::None => {
            *st = ThinkState::Open;
            emit_delta(app, &format!("<thinking>\n{}", reasoning), None, ctx);
        }
        ThinkState::Open => emit_delta(app, reasoning, None, ctx),
        ThinkState::Closed => {
            *st = ThinkState::Open;
            emit_delta(app, &format!("\n<thinking>\n{}", reasoning), None, ctx);
        }
    }
}

fn push_content(app: &AppHandle, st: &mut ThinkState, ctx: &GenCtx, content: &str, finish: Option<&str>) {
    if content.is_empty() {
        if finish.is_some() {
            emit_delta(app, "", finish, ctx);
        }
        return;
    }
    if *st == ThinkState::Open {
        *st = ThinkState::Closed;
        emit_delta(app, &format!("\n</thinking>\n\n{}", content), finish, ctx);
    } else {
        emit_delta(app, content, finish, ctx);
    }
}

// ── SSE 行解析：OpenAI Chat Completions ──
fn parse_openai_line(line: &str, app: &AppHandle, st: &mut ThinkState, ctx: &GenCtx) -> LineOutcome {
    let line = line.trim_end_matches('\r');
    if line.is_empty() || line.starts_with(':') {
        return LineOutcome::Continue;
    }
    let data = match line.strip_prefix("data:") {
        Some(d) => d.trim_start(),
        None => return LineOutcome::Continue,
    };
    if data == "[DONE]" {
        if *st == ThinkState::Open {
            *st = ThinkState::Closed;
            emit_delta(app, "\n</thinking>\n\n", None, ctx);
        }
        return LineOutcome::Done;
    }
    match serde_json::from_str::<Value>(data) {
        Ok(chunk_json) => {
            let finish_reason = chunk_json
                .get("choices")
                .and_then(|c| c.get(0))
                .and_then(|c| c.get("finish_reason"))
                .and_then(|f| f.as_str());
            let delta_obj = chunk_json
                .get("choices")
                .and_then(|c| c.get(0))
                .and_then(|c| c.get("delta"));
            let reasoning = delta_obj
                .and_then(|d| d.get("reasoning_content"))
                .and_then(|c| c.as_str())
                .unwrap_or("");
            let reasoning_alt = if reasoning.is_empty() {
                delta_obj
                    .and_then(|d| d.get("reasoning"))
                    .and_then(|c| c.as_str())
                    .unwrap_or("")
            } else {
                ""
            };
            let reasoning = if !reasoning.is_empty() { reasoning } else { reasoning_alt };
            let content = delta_obj
                .and_then(|d| d.get("content"))
                .and_then(|c| c.as_str())
                .unwrap_or("");
            push_reasoning(app, st, ctx, reasoning);
            push_content(app, st, ctx, content, finish_reason);
            if finish_reason.is_some() {
                if *st == ThinkState::Open {
                    *st = ThinkState::Closed;
                    emit_delta(app, "\n</thinking>\n\n", None, ctx);
                }
                return LineOutcome::Done;
            }
            LineOutcome::Continue
        }
        Err(e) => {
            tracing::warn!("DeepTavern SSE parse error: {} — data: {}", e, data);
            LineOutcome::Continue
        }
    }
}

// ── SSE 行解析：OpenAI Responses API ──
fn parse_responses_line(line: &str, app: &AppHandle, st: &mut ThinkState, ctx: &GenCtx) -> LineOutcome {
    let line = line.trim_end_matches('\r');
    if line.is_empty() || line.starts_with(':') || line.starts_with("event:") {
        return LineOutcome::Continue;
    }
    let data = match line.strip_prefix("data:") {
        Some(d) => d.trim_start(),
        None => return LineOutcome::Continue,
    };
    if data == "[DONE]" {
        return LineOutcome::Done;
    }
    let json: Value = match serde_json::from_str(data) {
        Ok(v) => v,
        Err(_) => return LineOutcome::Continue,
    };
    let ty = json.get("type").and_then(|v| v.as_str()).unwrap_or("");
    match ty {
        "response.output_text.delta" => {
            if let Some(d) = json.get("delta").and_then(|v| v.as_str()) {
                push_content(app, st, ctx, d, None);
            }
        }
        "response.reasoning_summary_text.delta" | "response.reasoning_text.delta" => {
            if let Some(d) = json.get("delta").and_then(|v| v.as_str()) {
                push_reasoning(app, st, ctx, d);
            }
        }
        "response.completed" | "response.done" => return LineOutcome::Done,
        "response.failed" => {
            let msg = json
                .get("response")
                .and_then(|r| r.get("error"))
                .and_then(|e| e.get("message"))
                .and_then(|m| m.as_str())
                .unwrap_or("Responses API 请求失败");
            return LineOutcome::Error(msg.to_string());
        }
        "error" => {
            let msg = json
                .get("error")
                .and_then(|e| e.get("message"))
                .and_then(|m| m.as_str())
                .or_else(|| json.get("message").and_then(|m| m.as_str()))
                .unwrap_or("Responses API 返回错误");
            return LineOutcome::Error(msg.to_string());
        }
        _ => {}
    }
    LineOutcome::Continue
}

// ── SSE 行解析：Anthropic Messages ──
fn parse_anthropic_line(line: &str, app: &AppHandle, st: &mut ThinkState, ctx: &GenCtx) -> LineOutcome {
    let line = line.trim_end_matches('\r');
    let data = match line.strip_prefix("data:") {
        Some(d) => d.trim_start(),
        None => return LineOutcome::Continue,
    };
    let json: Value = match serde_json::from_str(data) {
        Ok(v) => v,
        Err(_) => return LineOutcome::Continue,
    };
    let ty = json.get("type").and_then(|v| v.as_str()).unwrap_or("");
    match ty {
        "content_block_delta" => {
            let delta = json.get("delta");
            let dtype = delta.and_then(|d| d.get("type")).and_then(|v| v.as_str()).unwrap_or("");
            match dtype {
                "text_delta" => {
                    if let Some(t) = delta.and_then(|d| d.get("text")).and_then(|v| v.as_str()) {
                        push_content(app, st, ctx, t, None);
                    }
                }
                "thinking_delta" => {
                    if let Some(t) = delta.and_then(|d| d.get("thinking")).and_then(|v| v.as_str()) {
                        push_reasoning(app, st, ctx, t);
                    }
                }
                _ => {}
            }
        }
        "message_delta" => {
            let stop = json
                .get("delta")
                .and_then(|d| d.get("stop_reason"))
                .and_then(|v| v.as_str());
            if stop.is_some() {
                if *st == ThinkState::Open {
                    *st = ThinkState::Closed;
                    emit_delta(app, "\n</thinking>\n\n", None, ctx);
                }
                return LineOutcome::Done;
            }
        }
        "message_stop" => return LineOutcome::Done,
        "error" => {
            let msg = json
                .get("error")
                .and_then(|e| e.get("message"))
                .and_then(|m| m.as_str())
                .unwrap_or("Anthropic API 返回错误");
            return LineOutcome::Error(msg.to_string());
        }
        _ => {}
    }
    LineOutcome::Continue
}

// ── SSE 行解析：Google Gemini streamGenerateContent ──
fn parse_google_line(line: &str, app: &AppHandle, st: &mut ThinkState, ctx: &GenCtx) -> LineOutcome {
    let line = line.trim_end_matches('\r');
    let data = match line.strip_prefix("data:") {
        Some(d) => d.trim_start(),
        None => return LineOutcome::Continue,
    };
    let json: Value = match serde_json::from_str(data) {
        Ok(v) => v,
        Err(_) => return LineOutcome::Continue,
    };
    if let Some(err) = json.get("error") {
        let msg = err
            .get("message")
            .and_then(|m| m.as_str())
            .unwrap_or("Google API 返回错误");
        return LineOutcome::Error(msg.to_string());
    }
    if let Some(feedback) = json.get("promptFeedback") {
        if let Some(reason) = feedback.get("blockReason").and_then(|v| v.as_str()) {
            return LineOutcome::Error(format!("请求被 Google 安全策略阻止: {}", reason));
        }
    }
    let mut finish = false;
    if let Some(cand) = json.get("candidates").and_then(|c| c.get(0)) {
        if let Some(fr) = cand.get("finishReason").and_then(|v| v.as_str()) {
            if fr != "FINISH_REASON_UNSPECIFIED" {
                finish = true;
            }
        }
        if let Some(parts) = cand
            .get("content")
            .and_then(|c| c.get("parts"))
            .and_then(|p| p.as_array())
        {
            for part in parts {
                let text = part.get("text").and_then(|v| v.as_str()).unwrap_or("");
                let thought = part.get("thought").and_then(|v| v.as_bool()).unwrap_or(false);
                if thought {
                    push_reasoning(app, st, ctx, text);
                } else {
                    push_content(app, st, ctx, text, None);
                }
            }
        }
    }
    if finish {
        if *st == ThinkState::Open {
            *st = ThinkState::Closed;
            emit_delta(app, "\n</thinking>\n\n", None, ctx);
        }
        return LineOutcome::Done;
    }
    LineOutcome::Continue
}

// ── 通用流式读取循环 ──
async fn stream_response(
    app: AppHandle,
    gen_id: u64,
    client_id: Option<String>,
    resp: reqwest::Response,
    parser: fn(&str, &AppHandle, &mut ThinkState, &GenCtx) -> LineOutcome,
) {
    let ctx = GenCtx { gen_id, client_id };
    let mut stream = resp.bytes_stream();
    let app = app.clone();
    let mut think_state = ThinkState::None;
    let mut byte_buf: Vec<u8> = Vec::new();

    loop {
        let next_chunk = tokio::select! {
            _ = wait_for_cancel(gen_id) => {
                finish_generation(&app, &mut think_state, &ctx);
                tracing::info!("DeepTavern stream cancelled mid-generation");
                return;
            }
            r = tokio::time::timeout(STREAM_IDLE_TIMEOUT, stream.next()) => r,
        };

        let chunk_result = match next_chunk {
            Ok(Some(r)) => r,
            Ok(None) => break,
            Err(_) => {
                emit_error(&app, &ctx, format!("流读取超时（{} 秒无数据）", STREAM_IDLE_TIMEOUT.as_secs()));
                return;
            }
        };

        match chunk_result {
            Ok(chunk) => {
                byte_buf.extend_from_slice(&chunk);
                while let Some(pos) = byte_buf.iter().position(|&b| b == b'\n') {
                    let line_bytes: Vec<u8> = byte_buf.drain(..=pos).collect();
                    let line = String::from_utf8_lossy(&line_bytes[..line_bytes.len() - 1]).to_string();
                    match parser(&line, &app, &mut think_state, &ctx) {
                        LineOutcome::Continue => {}
                        LineOutcome::Done => {
                            finish_generation(&app, &mut think_state, &ctx);
                            return;
                        }
                        LineOutcome::Error(e) => {
                            emit_error(&app, &ctx, e);
                            return;
                        }
                    }
                }
            }
            Err(e) => {
                emit_error(&app, &ctx, format!("流读取错误: {}", e));
                return;
            }
        }
    }

    if !byte_buf.is_empty() {
        let line = String::from_utf8_lossy(&byte_buf).to_string();
        if let LineOutcome::Error(e) = parser(&line, &app, &mut think_state, &ctx) {
            emit_error(&app, &ctx, e);
            return;
        }
    }
    finish_generation(&app, &mut think_state, &ctx);
}

/// Cancel the current streaming generation
#[tauri::command]
pub async fn dt_cancel_generation() -> Result<(), String> {
    let active = ACTIVE_GENERATION.load(Ordering::SeqCst);
    if active != 0 {
        CANCELLED_GENERATION.store(active, Ordering::SeqCst);
        cancel_notify().notify_waiters();
    }
    tracing::info!("DeepTavern generation cancelled (id={})", active);
    Ok(())
}

fn messages_system_and_chat(messages: &[Value]) -> (String, Vec<(String, String)>) {
    let mut system_parts: Vec<String> = Vec::new();
    let mut chat: Vec<(String, String)> = Vec::new();
    for m in messages {
        let role = m.get("role").and_then(|v| v.as_str()).unwrap_or("user");
        let content = m.get("content").and_then(|v| v.as_str()).unwrap_or("").to_string();
        match role {
            "system" => system_parts.push(content),
            "assistant" => chat.push(("assistant".into(), content)),
            _ => chat.push(("user".into(), content)),
        }
    }
    let mut merged: Vec<(String, String)> = Vec::new();
    for (role, content) in chat {
        if let Some(last) = merged.last_mut() {
            if last.0 == role {
                last.1.push_str("\n\n");
                last.1.push_str(&content);
                continue;
            }
        }
        merged.push((role, content));
    }
    (system_parts.join("\n\n"), merged)
}

/// Send a chat message to the configured API and stream the response via Tauri events.
///
/// `api_format`: openai (default) | responses | anthropic | google
#[tauri::command]
pub async fn dt_send_message(
    app: AppHandle,
    endpoint: String,
    api_key: String,
    model: String,
    messages: Vec<Value>,
    params: Option<ChatParams>,
    client_id: Option<String>,
    api_format: Option<String>,
) -> Result<(), String> {
    let gen_id = NEXT_GENERATION.fetch_add(1, Ordering::SeqCst);
    ACTIVE_GENERATION.store(gen_id, Ordering::SeqCst);
    let client_id_for_err = client_id.clone();

    let params = params.unwrap_or(ChatParams {
        temperature: Some(0.8),
        top_p: Some(0.95),
        top_k: None,
        max_tokens: Some(4096),
        frequency_penalty: None,
        presence_penalty: None,
    });
    let fmt = api_format.unwrap_or_else(|| "openai".to_string());
    let base = endpoint.trim_end_matches('/').to_string();

    let client = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(20))
        .build()
        .map_err(|e| format!("创建 HTTP 客户端失败: {}", e))?;

    let request = match fmt.as_str() {
        "anthropic" => {
            let (system, chat) = messages_system_and_chat(&messages);
            let chat_msgs: Vec<Value> = chat
                .iter()
                .map(|(role, content)| serde_json::json!({"role": role, "content": content}))
                .collect();
            let mut body = serde_json::json!({
                "model": model,
                "max_tokens": params.max_tokens.unwrap_or(4096),
                "messages": chat_msgs,
                "stream": true,
            });
            if !system.is_empty() {
                body["system"] = Value::String(system);
            }
            if let Some(t) = params.temperature {
                body["temperature"] = serde_json::json!(t);
            }
            if let Some(p) = params.top_p {
                body["top_p"] = serde_json::json!(p);
            }
            if let Some(k) = params.top_k {
                body["top_k"] = serde_json::json!(k);
            }
            let url = format!("{}/messages", base);
            tracing::info!("DeepTavern(anthropic) sending to: {} model: {}", url, model);
            client
                .post(&url)
                .header("x-api-key", &api_key)
                .header("anthropic-version", "2023-06-01")
                .header("Content-Type", "application/json")
                .header("Accept", "text/event-stream")
                .json(&body)
        }
        "google" => {
            let (system, chat) = messages_system_and_chat(&messages);
            let contents: Vec<Value> = chat
                .iter()
                .map(|(role, content)| {
                    let g_role = if role == "assistant" { "model" } else { "user" };
                    serde_json::json!({"role": g_role, "parts": [{"text": content}]})
                })
                .collect();
            let mut body = serde_json::json!({ "contents": contents });
            if !system.is_empty() {
                body["systemInstruction"] = serde_json::json!({"parts": [{"text": system}]});
            }
            let mut gen_cfg = serde_json::json!({});
            if let Some(t) = params.temperature {
                gen_cfg["temperature"] = serde_json::json!(t);
            }
            if let Some(p) = params.top_p {
                gen_cfg["topP"] = serde_json::json!(p);
            }
            if let Some(m) = params.max_tokens {
                gen_cfg["maxOutputTokens"] = serde_json::json!(m);
            }
            body["generationConfig"] = gen_cfg;
            let mut gbase = base.clone();
            if !gbase.contains("/v1") && !gbase.contains("/v1beta") {
                gbase.push_str("/v1beta");
            }
            let url = format!("{}/models/{}:streamGenerateContent?alt=sse", gbase, model);
            tracing::info!("DeepTavern(google) sending to: {} model: {}", url, model);
            client
                .post(&url)
                .header("x-goog-api-key", &api_key)
                .header("Content-Type", "application/json")
                .json(&body)
        }
        "responses" => {
            let input: Vec<Value> = messages
                .iter()
                .map(|m| {
                    let role = m.get("role").and_then(|v| v.as_str()).unwrap_or("user");
                    let content = m.get("content").and_then(|v| v.as_str()).unwrap_or("");
                    let r = if role == "system" { "system" } else { role };
                    serde_json::json!({"role": r, "content": content})
                })
                .collect();
            let mut body = serde_json::json!({
                "model": model,
                "input": input,
                "stream": true,
            });
            if let Some(t) = params.temperature {
                body["temperature"] = serde_json::json!(t);
            }
            if let Some(p) = params.top_p {
                body["top_p"] = serde_json::json!(p);
            }
            if let Some(m) = params.max_tokens {
                body["max_output_tokens"] = serde_json::json!(m);
            }
            let url = format!("{}/responses", base);
            tracing::info!("DeepTavern(responses) sending to: {} model: {}", url, model);
            client
                .post(&url)
                .header("Authorization", format!("Bearer {}", api_key))
                .header("Content-Type", "application/json")
                .header("Accept", "text/event-stream")
                .json(&body)
        }
        _ => {
            let url = format!("{}/chat/completions", base);
            let mut body = serde_json::json!({
                "model": model,
                "messages": messages,
                "stream": true,
            });
            if let Some(t) = params.temperature {
                body["temperature"] = serde_json::json!(t);
            }
            if let Some(p) = params.top_p {
                body["top_p"] = serde_json::json!(p);
            }
            if let Some(k) = params.top_k {
                body["top_k"] = serde_json::json!(k);
            }
            if let Some(m) = params.max_tokens {
                body["max_tokens"] = serde_json::json!(m);
            }
            if let Some(f) = params.frequency_penalty {
                body["frequency_penalty"] = serde_json::json!(f);
            }
            if let Some(p) = params.presence_penalty {
                body["presence_penalty"] = serde_json::json!(p);
            }
            tracing::info!("DeepTavern sending to: {} model: {}", url, model);
            client
                .post(&url)
                .header("Authorization", format!("Bearer {}", api_key))
                .header("Content-Type", "application/json")
                .header("Accept", "text/event-stream")
                .json(&body)
        }
    };

    // 等待响应头期间也响应取消
    let resp = tokio::select! {
        _ = wait_for_cancel(gen_id) => {
            let _ = app.emit("dt-stream-done", with_client_id(serde_json::json!({}), &client_id));
            clear_active_generation(gen_id);
            return Ok(());
        }
        r = request.send() => r.map_err(|e| format!("API 请求失败: {}", e)),
    };

    let resp = match resp {
        Ok(r) => r,
        Err(e) => {
            clear_active_generation(gen_id);
            return Err(e);
        }
    };

    let status = resp.status();
    if !status.is_success() {
        let err_body = resp.text().await.unwrap_or_default();
        let preview: String = err_body.chars().take(400).collect();
        let err_msg = format!("HTTP {} — {}", status.as_u16(), preview);
        let _ = app.emit(
            "dt-stream-error",
            with_client_id(serde_json::json!({"error": err_msg}), &client_id_for_err),
        );
        clear_active_generation(gen_id);
        return Err(err_msg);
    }

    let parser: fn(&str, &AppHandle, &mut ThinkState, &GenCtx) -> LineOutcome = match fmt.as_str() {
        "anthropic" => parse_anthropic_line,
        "google" => parse_google_line,
        "responses" => parse_responses_line,
        _ => parse_openai_line,
    };
    tokio::spawn(stream_response(app, gen_id, client_id, resp, parser));

    Ok(())
}

/// Fetch available model IDs for the given API format (used for health check & model list)
#[tauri::command]
pub async fn dt_get_models(
    endpoint: String,
    api_key: String,
    api_format: Option<String>,
) -> Result<Vec<String>, String> {
    let fmt = api_format.unwrap_or_else(|| "openai".to_string());
    let base = endpoint.trim_end_matches('/').to_string();
    let client = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(10))
        .build()
        .map_err(|e| format!("创建 HTTP 客户端失败: {}", e))?;

    let resp = match fmt.as_str() {
        "anthropic" => client
            .get(format!("{}/models", base))
            .header("x-api-key", &api_key)
            .header("anthropic-version", "2023-06-01")
            .timeout(Duration::from_secs(15))
            .send()
            .await
            .map_err(|e| format!("请求失败: {}", e))?,
        "google" => {
            let mut gbase = base.clone();
            if !gbase.contains("/v1") && !gbase.contains("/v1beta") {
                gbase.push_str("/v1beta");
            }
            client
                .get(format!("{}/models", gbase))
                .header("x-goog-api-key", &api_key)
                .timeout(Duration::from_secs(15))
                .send()
                .await
                .map_err(|e| format!("请求失败: {}", e))?
        }
        _ => client
            .get(format!("{}/models", base))
            .header("Authorization", format!("Bearer {}", api_key))
            .timeout(Duration::from_secs(15))
            .send()
            .await
            .map_err(|e| format!("请求失败: {}", e))?,
    };

    let status = resp.status();
    if !status.is_success() {
        return Err(format!("HTTP {} — 无法获取模型列表", status.as_u16()));
    }
    let body: Value = resp.json().await.map_err(|e| format!("解析响应失败: {}", e))?;
    let models: Vec<String> = match fmt.as_str() {
        "anthropic" => body
            .get("data")
            .and_then(|d| d.as_array())
            .map(|arr| arr.iter().filter_map(|m| m.get("id").and_then(|id| id.as_str()).map(String::from)).collect())
            .unwrap_or_default(),
        "google" => body
            .get("models")
            .and_then(|d| d.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|m| {
                        m.get("name")
                            .and_then(|n| n.as_str())
                            .map(|s| s.trim_start_matches("models/").to_string())
                    })
                    .collect()
            })
            .unwrap_or_default(),
        _ => {
            if let Some(data) = body.get("data").and_then(|d| d.as_array()) {
                data.iter()
                    .filter_map(|m| m.get("id").and_then(|id| id.as_str()).map(String::from))
                    .collect()
            } else {
                return Err("未识别的模型列表格式".to_string());
            }
        }
    };
    Ok(models)
}
