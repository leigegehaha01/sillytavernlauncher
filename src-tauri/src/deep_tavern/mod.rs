pub mod api_config;
pub mod balance;
pub mod character_reader;
pub mod chat_engine;
pub mod chat_storage;
pub mod st_proxy;

use std::path::{Component, Path};

/// 校验"单个普通名称"（文件名 / 文件夹名），防止路径穿越与跨平台非法字符。
/// 拒绝：空名、`.`、`..`、任何路径分隔符（/ 与 \）、`:`（Windows 盘符相对路径）、NUL、多级路径。
pub fn validate_plain_name(name: &str) -> Result<(), String> {
    if name.trim().is_empty() {
        return Err("名称不能为空".to_string());
    }
    if name.contains('\0') || name.contains('/') || name.contains('\\') || name.contains(':') {
        return Err(format!("名称不合法: {}", name));
    }
    let mut comps = Path::new(name).components();
    match (comps.next(), comps.next()) {
        (Some(Component::Normal(s)), None) if s == name && name != "." && name != ".." => Ok(()),
        _ => Err(format!("名称不合法: {}", name)),
    }
}

/// 把任意字符串清洗为可安全用作文件名/文件夹名的片段（用于新建聊天/角色目录）
pub fn sanitize_file_stem(name: &str) -> String {
    let mut out = String::new();
    for c in name.trim().chars() {
        if c.is_control() || matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|') {
            out.push('_');
        } else {
            out.push(c);
        }
    }
    let trimmed = out.trim_matches(|c| c == '.' || c == ' ');
    if trimmed.is_empty() { "untitled".to_string() } else { trimmed.to_string() }
}
