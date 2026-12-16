use std::fs;
use std::path::PathBuf;

use serde_json::Value;
use tauri::AppHandle;

#[derive(serde::Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct DtCharacter {
    pub file_name: String,
    pub name: String,
    pub description: String,
    pub first_mes: String,
    pub personality: String,
    pub avatar_base64: String,
}

/// 完整的 V2 角色卡数据（包含 system_prompt / scenario / mes_example / character_book 等）
#[derive(serde::Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct DtCharacterFull {
    pub file_name: String,
    pub name: String,
    pub description: String,
    pub first_mes: String,
    pub personality: String,
    pub scenario: String,
    pub mes_example: String,
    pub system_prompt: String,
    pub post_history_instructions: String,
    pub creator_notes: String,
    pub tags: Vec<String>,
    pub alternate_greetings: Vec<String>,
    /// 角色卡内置的世界书（character_book）
    pub character_book: Option<Value>,
    /// 关联的外部世界书名称（extensions.world）
    pub world_name: Option<String>,
    /// depth_prompt / regex_scripts 等扩展
    pub extensions: Option<Value>,
    pub avatar_base64: String,
}

fn get_character_cards_dir(app: &AppHandle) -> PathBuf {
    let data_dir = crate::utils::get_st_data_dir(app);
    data_dir.join("default-user").join("characters")
}

/// Simple base64 encoding (no external crate needed)
pub fn simple_base64_encode(data: &[u8]) -> String {
    const CHARS: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut result = String::with_capacity((data.len() + 2) / 3 * 4);
    for chunk in data.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = if chunk.len() > 1 { chunk[1] as u32 } else { 0 };
        let b2 = if chunk.len() > 2 { chunk[2] as u32 } else { 0 };
        let n = (b0 << 16) | (b1 << 8) | b2;
        result.push(CHARS[((n >> 18) & 0x3F) as usize] as char);
        result.push(CHARS[((n >> 12) & 0x3F) as usize] as char);
        if chunk.len() > 1 {
            result.push(CHARS[((n >> 6) & 0x3F) as usize] as char);
        } else {
            result.push('=');
        }
        if chunk.len() > 2 {
            result.push(CHARS[(n & 0x3F) as usize] as char);
        } else {
            result.push('=');
        }
    }
    result
}

fn simple_base64_decode(s: &str) -> Result<Vec<u8>, String> {
    let s = s.trim();
    let mut result = Vec::with_capacity(s.len() * 3 / 4);
    let mut buf: u32 = 0;
    let mut bits: u32 = 0;
    for c in s.bytes() {
        let val = match c {
            b'A'..=b'Z' => c - b'A',
            b'a'..=b'z' => c - b'a' + 26,
            b'0'..=b'9' => c - b'0' + 52,
            b'+' | b'-' => 62,
            b'/' | b'_' => 63,
            b'=' => break,
            _ => continue,
        } as u32;
        buf = (buf << 6) | val;
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            result.push((buf >> bits) as u8);
            buf &= (1 << bits) - 1;
        }
    }
    Ok(result)
}

fn parse_character_card(data: &[u8], file_name: &str) -> Result<DtCharacter, String> {
    if data.len() < 8 || &data[0..8] != b"\x89PNG\r\n\x1a\n" {
        return Err("不是有效的 PNG 文件".to_string());
    }

    // 角色卡 PNG 最大约 6MB，base64 后约 8MB；为了让所有角色卡都能在卡片网格里显示头像，
    // 这里把上限提高到 8MB（base64 后 ~10.7MB）。超大的卡仍然回退占位。
    let avatar_base64 = if data.len() <= 8 * 1024 * 1024 {
        simple_base64_encode(data)
    } else {
        String::new()
    };

    let mut name = file_name
        .strip_suffix(".png")
        .unwrap_or(file_name)
        .to_string();

    let mut description = String::new();
    let mut first_mes = String::new();
    let mut personality = String::new();
    let mut got_ccv3 = false;

    let mut pos: usize = 8;
    while pos + 8 <= data.len() {
        let length = u32::from_be_bytes([data[pos], data[pos+1], data[pos+2], data[pos+3]]) as usize;
        let chunk_type = &data[pos+4..pos+8];
        pos += 8;
        if pos + length > data.len() { break; }
        let chunk_data = &data[pos..pos+length];

        if chunk_type == b"IEND" { break; }

        if chunk_type == b"tEXt" && chunk_data.len() > 6 {
            if let Some(null_pos) = chunk_data.iter().position(|&b| b == 0) {
                let keyword = String::from_utf8_lossy(&chunk_data[..null_pos]);
                let text_data = &chunk_data[null_pos + 1..];

                if keyword == "ccv3" || keyword == "chara" {
                    let json_str = String::from_utf8_lossy(text_data);
                    let parsed = simple_base64_decode(json_str.trim())
                        .ok()
                        .and_then(|decoded| {
                            String::from_utf8(decoded)
                                .ok()
                                .and_then(|s| serde_json::from_str::<Value>(&s).ok())
                        })
                        .or_else(|| serde_json::from_str::<Value>(&json_str).ok());

                    if let Some(json) = parsed {
                        // 优先 ccv3，chara 仅在尚无 ccv3 时生效
                        let is_ccv3 = keyword == "ccv3";
                        if is_ccv3 || !got_ccv3 {
                            let d = json.get("data").unwrap_or(&json);
                            if let Some(n) = d.get("name").and_then(|v| v.as_str()) {
                                name = n.to_string();
                            }
                            description = d.get("description").and_then(|v| v.as_str()).unwrap_or("").to_string();
                            first_mes = d.get("first_mes").and_then(|v| v.as_str()).unwrap_or("").to_string();
                            personality = d.get("personality").and_then(|v| v.as_str()).unwrap_or("").to_string();
                            if is_ccv3 { got_ccv3 = true; }
                        }
                    }
                }
            }
        }
        pos += length + 4;
    }

    Ok(DtCharacter {
        file_name: file_name.to_string(),
        name,
        description,
        first_mes,
        personality,
        avatar_base64,
    })
}

#[tauri::command]
pub async fn dt_list_characters(app: AppHandle) -> Result<Vec<DtCharacter>, String> {
    let app_clone = app.clone();
    tokio::task::spawn_blocking(move || {
        let dir = get_character_cards_dir(&app_clone);
        if !dir.exists() {
            return Ok(Vec::new());
        }

        let mut characters: Vec<DtCharacter> = Vec::new();
        let entries = fs::read_dir(&dir).map_err(|e| e.to_string())?;

        for entry in entries {
            let entry = entry.map_err(|e| e.to_string())?;
            let path = entry.path();
            let is_png = path.extension()
                .and_then(|s| s.to_str())
                .map(|s| s.eq_ignore_ascii_case("png"))
                .unwrap_or(false);
            if !is_png { continue; }

            let file_name = path.file_name().unwrap_or_default().to_string_lossy().to_string();
            let data = match fs::read(&path) {
                Ok(d) => d,
                Err(e) => {
                    tracing::warn!("Failed to read {}: {}", file_name, e);
                    continue;
                }
            };

            match parse_character_card(&data, &file_name) {
                Ok(ch) => characters.push(ch),
                Err(e) => {
                    tracing::warn!("Failed to parse character card {}: {}", file_name, e);
                }
            }
        }

        characters.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
        Ok(characters)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn dt_read_character(
    app: AppHandle,
    file_name: String,
) -> Result<DtCharacter, String> {
    crate::deep_tavern::validate_plain_name(&file_name)?;
    let app_clone = app.clone();
    tokio::task::spawn_blocking(move || {
        let dir = get_character_cards_dir(&app_clone);
        let path = dir.join(&file_name);
        let data = fs::read(&path).map_err(|e| format!("读取失败: {}", e))?;
        parse_character_card(&data, &file_name)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// 解析完整的 V2 角色卡数据（包含 system_prompt / scenario / mes_example / character_book 等）
fn parse_character_card_full(data: &[u8], file_name: &str) -> Result<DtCharacterFull, String> {
    if data.len() < 8 || &data[0..8] != b"\x89PNG\r\n\x1a\n" {
        return Err("不是有效的 PNG 文件".to_string());
    }

    let avatar_base64 = if data.len() <= 8 * 1024 * 1024 {
        simple_base64_encode(data)
    } else {
        String::new()
    };

    let mut full = DtCharacterFull {
        file_name: file_name.to_string(),
        name: file_name.strip_suffix(".png").unwrap_or(file_name).to_string(),
        description: String::new(),
        first_mes: String::new(),
        personality: String::new(),
        scenario: String::new(),
        mes_example: String::new(),
        system_prompt: String::new(),
        post_history_instructions: String::new(),
        creator_notes: String::new(),
        tags: Vec::new(),
        alternate_greetings: Vec::new(),
        character_book: None,
        world_name: None,
        extensions: None,
        avatar_base64,
    };

    let mut got_ccv3 = false;
    let mut pos: usize = 8;
    while pos + 8 <= data.len() {
        let length = u32::from_be_bytes([data[pos], data[pos+1], data[pos+2], data[pos+3]]) as usize;
        let chunk_type = &data[pos+4..pos+8];
        pos += 8;
        if pos + length > data.len() { break; }
        let chunk_data = &data[pos..pos+length];

        if chunk_type == b"IEND" { break; }

        if chunk_type == b"tEXt" && chunk_data.len() > 6 {
            if let Some(null_pos) = chunk_data.iter().position(|&b| b == 0) {
                let keyword = String::from_utf8_lossy(&chunk_data[..null_pos]);
                let text_data = &chunk_data[null_pos + 1..];

                if (keyword == "ccv3" || keyword == "chara") && !(keyword == "chara" && got_ccv3) {
                    let json_str = String::from_utf8_lossy(text_data);
                    let parsed = simple_base64_decode(json_str.trim())
                        .ok()
                        .and_then(|decoded| {
                            String::from_utf8(decoded)
                                .ok()
                                .and_then(|s| serde_json::from_str::<Value>(&s).ok())
                        })
                        .or_else(|| serde_json::from_str::<Value>(&json_str).ok());

                    if let Some(json) = parsed {
                        if keyword == "ccv3" { got_ccv3 = true; }
                        // V2 spec: data 字段；V1 spec: 顶层字段
                        let d = json.get("data").unwrap_or(&json);

                        let get_str = |k: &str| -> String {
                            d.get(k).and_then(|v| v.as_str()).unwrap_or("").to_string()
                        };
                        let get_str_array = |k: &str| -> Vec<String> {
                            d.get(k)
                                .and_then(|v| v.as_array())
                                .map(|arr| {
                                    arr.iter()
                                        .filter_map(|x| x.as_str().map(String::from))
                                        .collect()
                                })
                                .unwrap_or_default()
                        };

                        if let Some(n) = d.get("name").and_then(|v| v.as_str()) {
                            full.name = n.to_string();
                        }
                        full.description = get_str("description");
                        full.first_mes = get_str("first_mes");
                        full.personality = get_str("personality");
                        full.scenario = get_str("scenario");
                        full.mes_example = get_str("mes_example");
                        full.system_prompt = get_str("system_prompt");
                        full.post_history_instructions = get_str("post_history_instructions");
                        full.creator_notes = get_str("creator_notes");
                        full.tags = get_str_array("tags");
                        full.alternate_greetings = get_str_array("alternate_greetings");

                        // V2 spec: data.character_book
                        if let Some(book) = d.get("character_book") {
                            if !book.is_null() {
                                full.character_book = Some(book.clone());
                            }
                        }

                        // V2 spec: data.extensions
                        if let Some(ext) = d.get("extensions") {
                            if !ext.is_null() {
                                full.extensions = Some(ext.clone());
                                // 从 extensions.world 提取关联世界书名称
                                if let Some(w) = ext.get("world").and_then(|v| v.as_str()) {
                                    if !w.is_empty() {
                                        full.world_name = Some(w.to_string());
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
        pos += length + 4;
    }

    Ok(full)
}

/// 读取完整角色卡数据（V2 spec），不依赖 SillyTavern 服务
#[tauri::command]
pub async fn dt_read_character_full(
    app: AppHandle,
    file_name: String,
) -> Result<DtCharacterFull, String> {
    crate::deep_tavern::validate_plain_name(&file_name)?;
    let app_clone = app.clone();
    tokio::task::spawn_blocking(move || {
        let dir = get_character_cards_dir(&app_clone);
        let path = dir.join(&file_name);
        let data = fs::read(&path).map_err(|e| format!("读取失败: {}", e))?;
        parse_character_card_full(&data, &file_name)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// 读取角色卡关联的外部世界书 JSON（从 data/default-user/worlds/<name>.json）
#[tauri::command]
pub async fn dt_read_world_info(
    app: AppHandle,
    world_name: String,
) -> Result<Value, String> {
    crate::deep_tavern::validate_plain_name(&world_name)?;
    let app_clone = app.clone();
    tokio::task::spawn_blocking(move || {
        let data_dir = crate::utils::get_st_data_dir(&app_clone);
        let worlds_dir = data_dir.join("default-user").join("worlds");
        let path = worlds_dir.join(format!("{}.json", world_name));
        if !path.exists() {
            return Err(format!("世界书文件不存在: {}.json", world_name));
        }
        let content = fs::read_to_string(&path).map_err(|e| format!("读取失败: {}", e))?;
        let json: Value = serde_json::from_str(&content).map_err(|e| format!("JSON 解析失败: {}", e))?;
        Ok(json)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[derive(serde::Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct DtWorldInfoSummary {
    /// 不含 .json 后缀的世界书名（用于 dt_read_world_info）
    pub name: String,
    /// 完整文件名 foo.json（用于删除等）
    pub file_name: String,
    /// 条目数（无法解析时为 0）
    pub entry_count: usize,
    /// 文件大小（字节）
    pub size: u64,
    pub modified_ms: Option<i64>,
}

fn worlds_dir(app: &AppHandle) -> PathBuf {
    crate::utils::get_st_data_dir(app)
        .join("default-user")
        .join("worlds")
}

/// 列出所有外部世界书（data/default-user/worlds/*.json）
#[tauri::command]
pub async fn dt_list_world_infos(app: AppHandle) -> Result<Vec<DtWorldInfoSummary>, String> {
    let app_clone = app.clone();
    tokio::task::spawn_blocking(move || {
        let dir = worlds_dir(&app_clone);
        if !dir.exists() {
            return Ok(Vec::new());
        }

        let mut result = Vec::new();
        let entries = fs::read_dir(&dir).map_err(|e| e.to_string())?;
        for entry in entries.flatten() {
            let path = entry.path();
            let is_json = path
                .extension()
                .and_then(|s| s.to_str())
                .map(|s| s.eq_ignore_ascii_case("json"))
                .unwrap_or(false);
            if !is_json {
                continue;
            }
            let file_name = match path.file_name().and_then(|s| s.to_str()) {
                Some(v) => v.to_string(),
                None => continue,
            };
            let name = path
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or(&file_name)
                .to_string();
            let meta = match entry.metadata() {
                Ok(m) => m,
                Err(_) => continue,
            };
            let modified_ms = meta.modified().ok().and_then(|t| {
                t.duration_since(std::time::UNIX_EPOCH)
                    .ok()
                    .map(|d| d.as_millis() as i64)
            });

            // 尝试统计条目数
            let entry_count = fs::read_to_string(&path)
                .ok()
                .and_then(|s| serde_json::from_str::<Value>(&s).ok())
                .map(|json| {
                    if let Some(entries) = json.get("entries") {
                        if let Some(obj) = entries.as_object() {
                            return obj.len();
                        }
                        if let Some(arr) = entries.as_array() {
                            return arr.len();
                        }
                    }
                    0
                })
                .unwrap_or(0);

            result.push(DtWorldInfoSummary {
                name,
                file_name,
                entry_count,
                size: meta.len(),
                modified_ms,
            });
        }
        result.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
        Ok(result)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// 保存（覆写或新建）世界书 JSON
#[tauri::command]
pub async fn dt_save_world_info(
    app: AppHandle,
    world_name: String,
    content: Value,
) -> Result<(), String> {
    crate::deep_tavern::validate_plain_name(&world_name)?;
    let app_clone = app.clone();
    tokio::task::spawn_blocking(move || {
        let dir = worlds_dir(&app_clone);
        if !dir.exists() {
            fs::create_dir_all(&dir).map_err(|e| format!("创建目录失败: {}", e))?;
        }
        let path = dir.join(format!("{}.json", world_name));
        let serialized =
            serde_json::to_string_pretty(&content).map_err(|e| format!("序列化失败: {}", e))?;
        fs::write(&path, serialized).map_err(|e| format!("写入失败: {}", e))?;
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// PNG CRC32（IEEE 0xEDB88320 反射多项式），用于重写 tEXt chunk
fn png_crc32(data: &[u8]) -> u32 {
    fn table() -> &'static [u32; 256] {
        use std::sync::OnceLock;
        static TABLE: OnceLock<[u32; 256]> = OnceLock::new();
        TABLE.get_or_init(|| {
            let mut t = [0u32; 256];
            for n in 0..256u32 {
                let mut c = n;
                for _ in 0..8 {
                    if c & 1 != 0 {
                        c = 0xEDB88320 ^ (c >> 1);
                    } else {
                        c >>= 1;
                    }
                }
                t[n as usize] = c;
            }
            t
        })
    }
    let t = table();
    let mut c: u32 = 0xFFFFFFFF;
    for &b in data {
        c = t[((c ^ (b as u32)) & 0xFF) as usize] ^ (c >> 8);
    }
    c ^ 0xFFFFFFFF
}

/// 构造一个 PNG tEXt chunk 字节序列
fn build_text_chunk(keyword: &str, text: &str) -> Vec<u8> {
    let mut payload = Vec::with_capacity(keyword.len() + 1 + text.len());
    payload.extend_from_slice(keyword.as_bytes());
    payload.push(0);
    payload.extend_from_slice(text.as_bytes());

    let mut chunk = Vec::with_capacity(payload.len() + 12);
    chunk.extend_from_slice(&(payload.len() as u32).to_be_bytes());
    chunk.extend_from_slice(b"tEXt");
    chunk.extend_from_slice(&payload);

    let mut crc_input = Vec::with_capacity(payload.len() + 4);
    crc_input.extend_from_slice(b"tEXt");
    crc_input.extend_from_slice(&payload);
    let crc = png_crc32(&crc_input);
    chunk.extend_from_slice(&crc.to_be_bytes());
    chunk
}

/// 在 PNG 字节流中重写或插入 ccv3/chara tEXt chunk，使用更新后的角色卡 JSON。
/// 同时写入 ccv3 与 chara 两个 keyword 以保持 SillyTavern 兼容。
pub fn rewrite_png_character_data(data: &[u8], updated_card: &Value) -> Result<Vec<u8>, String> {
    if data.len() < 8 || &data[0..8] != b"\x89PNG\r\n\x1a\n" {
        return Err("不是有效的 PNG 文件".to_string());
    }

    let json_str = serde_json::to_string(updated_card)
        .map_err(|e| format!("序列化角色卡失败: {}", e))?;
    let encoded = simple_base64_encode(json_str.as_bytes());

    let new_ccv3 = build_text_chunk("ccv3", &encoded);
    let new_chara = build_text_chunk("chara", &encoded);

    // 复制 PNG header（8 字节签名）
    let mut out: Vec<u8> = Vec::with_capacity(data.len() + new_ccv3.len() + new_chara.len());
    out.extend_from_slice(&data[..8]);

    let mut pos: usize = 8;
    let mut inserted_ccv3 = false;
    let mut inserted_chara = false;

    while pos + 8 <= data.len() {
        let length = u32::from_be_bytes([data[pos], data[pos + 1], data[pos + 2], data[pos + 3]]) as usize;
        let chunk_type = &data[pos + 4..pos + 8];
        let chunk_total = 4 + 4 + length + 4; // length + type + data + crc
        if pos + chunk_total > data.len() {
            return Err("PNG 已损坏：chunk 超出文件范围".to_string());
        }
        let chunk_bytes = &data[pos..pos + chunk_total];

        if chunk_type == b"IEND" {
            // 在 IEND 之前确保插入了 ccv3 / chara
            if !inserted_ccv3 {
                out.extend_from_slice(&new_ccv3);
                inserted_ccv3 = true;
            }
            if !inserted_chara {
                out.extend_from_slice(&new_chara);
                inserted_chara = true;
            }
            out.extend_from_slice(chunk_bytes);
            pos += chunk_total;
            // IEND 之后的字节直接拼接（一般为空）
            if pos < data.len() {
                out.extend_from_slice(&data[pos..]);
            }
            return Ok(out);
        }

        if chunk_type == b"tEXt" && length > 0 {
            // 检查 keyword
            let chunk_data = &data[pos + 8..pos + 8 + length];
            if let Some(null_pos) = chunk_data.iter().position(|&b| b == 0) {
                let keyword = String::from_utf8_lossy(&chunk_data[..null_pos]);
                if keyword == "ccv3" {
                    out.extend_from_slice(&new_ccv3);
                    inserted_ccv3 = true;
                    pos += chunk_total;
                    continue;
                } else if keyword == "chara" {
                    out.extend_from_slice(&new_chara);
                    inserted_chara = true;
                    pos += chunk_total;
                    continue;
                }
            }
        }

        out.extend_from_slice(chunk_bytes);
        pos += chunk_total;
    }

    Err("PNG 未找到 IEND chunk，文件可能已损坏".to_string())
}

/// 写入角色卡的 extensions 字段（合并 patch 的方式）。
/// 用于「设为角色卡内置预设」/「清除内置预设」等操作。
#[tauri::command]
pub async fn dt_save_character_extensions(
    app: AppHandle,
    file_name: String,
    extensions_patch: Value,
) -> Result<(), String> {
    crate::deep_tavern::validate_plain_name(&file_name)?;

    let app_clone = app.clone();
    tokio::task::spawn_blocking(move || {
        let dir = get_character_cards_dir(&app_clone);
        let path = dir.join(&file_name);
        if !path.exists() {
            return Err(format!("角色卡不存在: {}", file_name));
        }
        let data = fs::read(&path).map_err(|e| format!("读取失败: {}", e))?;
        if data.len() < 8 || &data[0..8] != b"\x89PNG\r\n\x1a\n" {
            return Err("不是有效的 PNG 文件".to_string());
        }

        // 找到现有 ccv3 / chara 并解析
        let mut card_json: Option<Value> = None;
        let mut pos: usize = 8;
        while pos + 8 <= data.len() {
            let length = u32::from_be_bytes([data[pos], data[pos + 1], data[pos + 2], data[pos + 3]]) as usize;
            let chunk_type = &data[pos + 4..pos + 8];
            if pos + 4 + 4 + length + 4 > data.len() { break; }
            let chunk_data = &data[pos + 8..pos + 8 + length];

            if chunk_type == b"IEND" { break; }

            if chunk_type == b"tEXt" && length > 6 {
                if let Some(null_pos) = chunk_data.iter().position(|&b| b == 0) {
                    let keyword = String::from_utf8_lossy(&chunk_data[..null_pos]);
                    if keyword == "ccv3" || keyword == "chara" {
                        let text_data = &chunk_data[null_pos + 1..];
                        let json_str = String::from_utf8_lossy(text_data);
                        let parsed = simple_base64_decode(json_str.trim())
                            .ok()
                            .and_then(|decoded| {
                                String::from_utf8(decoded)
                                    .ok()
                                    .and_then(|s| serde_json::from_str::<Value>(&s).ok())
                            })
                            .or_else(|| serde_json::from_str::<Value>(&json_str).ok());
                        if parsed.is_some() {
                            card_json = parsed;
                            // 优先 ccv3，但 chara 也可接受；找到 ccv3 立即停止
                            if keyword == "ccv3" { break; }
                        }
                    }
                }
            }
            pos += 4 + 4 + length + 4;
        }

        let mut card = card_json.ok_or_else(|| "角色卡 PNG 中没有 ccv3/chara 角色数据".to_string())?;

        // 确保 spec/spec_version/data 结构存在（V2）
        let is_v2 = card.get("data").is_some();
        let target_extensions: &mut Value = if is_v2 {
            // card.data.extensions
            let data_obj = card
                .get_mut("data")
                .ok_or_else(|| "角色卡缺少 data 字段".to_string())?;
            if !data_obj.is_object() {
                return Err("角色卡 data 字段不是对象".to_string());
            }
            let data_map = data_obj.as_object_mut().unwrap();
            data_map
                .entry("extensions".to_string())
                .or_insert_with(|| Value::Object(serde_json::Map::new()))
        } else {
            // V1：在顶层补建 data 结构会破坏卡格式，这里只在顶层维护 extensions
            let map = card
                .as_object_mut()
                .ok_or_else(|| "角色卡顶层不是对象".to_string())?;
            map.entry("extensions".to_string())
                .or_insert_with(|| Value::Object(serde_json::Map::new()))
        };

        if !target_extensions.is_object() {
            *target_extensions = Value::Object(serde_json::Map::new());
        }

        // 合并 patch
        if let Some(patch_obj) = extensions_patch.as_object() {
            let ext_map = target_extensions.as_object_mut().unwrap();
            for (k, v) in patch_obj {
                if v.is_null() {
                    ext_map.remove(k);
                } else {
                    ext_map.insert(k.clone(), v.clone());
                }
            }
        } else {
            return Err("extensions_patch 必须是对象".to_string());
        }

        let new_png = rewrite_png_character_data(&data, &card)?;
        fs::write(&path, &new_png).map_err(|e| format!("写入失败: {}", e))?;
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// 删除世界书
#[tauri::command]
pub async fn dt_delete_world_info(
    app: AppHandle,
    world_name: String,
) -> Result<(), String> {
    crate::deep_tavern::validate_plain_name(&world_name)?;
    let app_clone = app.clone();
    tokio::task::spawn_blocking(move || {
        let dir = worlds_dir(&app_clone);
        let path = dir.join(format!("{}.json", world_name));
        if !path.exists() {
            return Err("世界书文件不存在".to_string());
        }
        fs::remove_file(&path).map_err(|e| format!("删除失败: {}", e))?;
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}
