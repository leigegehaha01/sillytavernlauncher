use futures_util::StreamExt;
use serde::Serialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::fs::File;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter};

const MANIFEST_URLS: [&str; 3] = [
    "https://launch.deepseektavern.com/update.json",
    "https://launch.glmcoding.site/update.json",
    "https://raw.githubusercontent.com/leigegehaha01/sillytavernlauncher/main/update.json",
];

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppUpdateInfo {
    pub has_update: bool,
    pub current_version: String,
    pub latest_version: String,
    pub notes: String,
    pub released_at: String,
    pub website_url: String,
    pub release_page: String,
    pub download_url: String,
    pub github_url: String,
    pub size: u64,
    pub sha256: String,
    pub file_name: String,
}

fn current_platform_key() -> &'static str {
    #[cfg(all(target_os = "windows", target_arch = "x86_64"))]
    { "windows-x64" }
    #[cfg(all(target_os = "windows", target_arch = "aarch64"))]
    { "windows-arm64" }
    #[cfg(all(target_os = "macos", target_arch = "aarch64"))]
    { "macos-arm64" }
    #[cfg(all(target_os = "macos", target_arch = "x86_64"))]
    { "macos-x64" }
    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    { "linux-x64" }
}

fn default_file_name(version: &str) -> String {
    match current_platform_key() {
        "windows-x64" => format!("Tavern-Deepseek-{}-windows-x64-setup.exe", version),
        "windows-arm64" => format!("Tavern-Deepseek-{}-windows-arm64-setup.exe", version),
        "macos-arm64" => format!("Tavern-Deepseek-{}-macos-arm64.dmg", version),
        "macos-x64" => format!("Tavern-Deepseek-{}-macos-x64.dmg", version),
        _ => format!("Tavern-Deepseek-{}-update", version),
    }
}

fn compare_versions(a: &str, b: &str) -> i32 {
    let norm = |s: &str| -> Vec<i64> {
        s.trim_start_matches(|c| c == 'v' || c == 'V')
            .split(|c: char| !c.is_ascii_digit())
            .filter(|p| !p.is_empty())
            .map(|p| p.parse::<i64>().unwrap_or(0))
            .collect()
    };
    let (va, vb) = (norm(a), norm(b));
    for i in 0..4 {
        let x = *va.get(i).unwrap_or(&0);
        let y = *vb.get(i).unwrap_or(&0);
        if x != y { return if x > y { 1 } else { -1 }; }
    }
    0
}

fn build_client(timeout_secs: u64) -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(15))
        .timeout(Duration::from_secs(timeout_secs))
        .user_agent(concat!("TavernLauncher/", env!("CARGO_PKG_VERSION")))
        .build()
        .map_err(|e| format!("创建网络客户端失败: {}", e))
}

async fn fetch_manifest() -> Result<Value, String> {
    let client = build_client(20)?;
    let mut last_err = "无法获取更新清单".to_string();
    let ts = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
    for base in MANIFEST_URLS {
        let sep = if base.contains('?') { '&' } else { '?' };
        let url = format!("{}{}t={}", base, sep, ts);
        match client.get(&url).send().await {
            Ok(resp) if resp.status().is_success() => {
                match resp.json::<Value>().await {
                    Ok(v) if v.get("version").is_some() && v.get("platforms").is_some() => return Ok(v),
                    Ok(_) => last_err = "更新清单格式不正确".to_string(),
                    Err(e) => last_err = format!("解析更新清单失败: {}", e),
                }
            }
            Ok(resp) => last_err = format!("HTTP {} ({})", resp.status().as_u16(), base),
            Err(e) => last_err = format!("请求失败: {} ({})", e, base),
        }
    }
    Err(last_err)
}

#[tauri::command]
pub async fn check_app_update(app: AppHandle) -> Result<AppUpdateInfo, String> {
    let current = app.package_info().version.to_string();
    let manifest = fetch_manifest().await?;
    let latest = manifest.get("version").and_then(|v| v.as_str()).unwrap_or("").to_string();
    if latest.is_empty() { return Err("更新清单缺少版本号".to_string()); }
    let key = current_platform_key();
    let platform = manifest
        .get("platforms")
        .and_then(|p| p.get(key))
        .ok_or_else(|| format!("更新清单中没有当前平台 {}", key))?;
    let dl = platform.get("url").and_then(|v| v.as_str()).unwrap_or("").to_string();
    let gh = platform.get("githubUrl").and_then(|v| v.as_str()).unwrap_or(&dl).to_string();
    let file_name = platform
        .get("fileName")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
        .unwrap_or_else(|| default_file_name(&latest));
    Ok(AppUpdateInfo {
        has_update: compare_versions(&latest, &current) > 0,
        current_version: current,
        latest_version: latest,
        notes: manifest.get("notes").and_then(|v| v.as_str()).unwrap_or("").to_string(),
        released_at: manifest.get("releasedAt").and_then(|v| v.as_str()).unwrap_or("").to_string(),
        website_url: manifest.get("websiteUrl").and_then(|v| v.as_str()).unwrap_or("https://launch.deepseektavern.com/download.html").to_string(),
        release_page: manifest.get("releasePage").and_then(|v| v.as_str()).unwrap_or("").to_string(),
        download_url: dl,
        github_url: gh,
        size: platform.get("size").and_then(|v| v.as_u64()).unwrap_or(0),
        sha256: platform.get("sha256").and_then(|v| v.as_str()).unwrap_or("").to_string(),
        file_name,
    })
}

fn sanitize_file_name(name: &str, version: &str) -> String {
    let cleaned: String = name.chars().map(|c| if c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-') { c } else { '_' }).collect();
    if cleaned.is_empty() { default_file_name(version) } else { cleaned }
}

fn emit_progress(app: &AppHandle, phase: &str, downloaded: u64, total: u64, message: &str) {
    let _ = app.emit("app-update-progress", json!({
        "phase": phase,
        "downloaded": downloaded,
        "total": total,
        "message": message,
    }));
}

fn sha256_file(path: &Path) -> Result<String, String> {
    let mut file = File::open(path).map_err(|e| format!("打开更新包失败: {}", e))?;
    let mut hasher = Sha256::new();
    let mut buf = [0u8; 64 * 1024];
    loop {
        let n = std::io::Read::read(&mut file, &mut buf).map_err(|e| format!("读取更新包失败: {}", e))?;
        if n == 0 { break; }
        hasher.update(&buf[..n]);
    }
    let digest = hasher.finalize();
    Ok(digest.iter().map(|b| format!("{:02x}", b)).collect())
}

async fn download_update(app: &AppHandle, url: &str, version: &str, dest: &Path, expect_sha: &str) -> Result<(), String> {
    let client = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(20))
        .timeout(Duration::from_secs(1800))
        .user_agent(concat!("TavernLauncher/", env!("CARGO_PKG_VERSION")))
        .build()
        .map_err(|e| format!("创建下载客户端失败: {}", e))?;
    emit_progress(app, "starting", 0, 0, "正在连接更新服务器…");
    let resp = client.get(url).send().await.map_err(|e| format!("请求更新包失败: {}", e))?;
    if !resp.status().is_success() {
        return Err(format!("下载更新包失败: HTTP {}", resp.status().as_u16()));
    }
    let total = resp.content_length().unwrap_or(0);
    let mut file = File::create(dest).map_err(|e| format!("创建更新文件失败: {}", e))?;
    let mut stream = resp.bytes_stream();
    let mut downloaded: u64 = 0;
    let mut last_emit = std::time::Instant::now() - Duration::from_secs(2);
    while let Some(chunk) = stream.next().await {
        let chunk = chunk.map_err(|e| format!("下载更新包中断: {}", e))?;
        file.write_all(&chunk).map_err(|e| format!("写入更新包失败: {}", e))?;
        downloaded += chunk.len() as u64;
        if last_emit.elapsed() >= Duration::from_millis(250) {
            last_emit = std::time::Instant::now();
            emit_progress(app, "downloading", downloaded, total, "");
        }
    }
    file.flush().map_err(|e| format!("刷新更新包失败: {}", e))?;
    drop(file);
    if downloaded < 1024 * 100 {
        return Err("下载的更新包异常或不完整".to_string());
    }
    emit_progress(app, "downloading", downloaded, if total > 0 { total } else { downloaded }, "");
    if !expect_sha.is_empty() {
        emit_progress(app, "verifying", downloaded, total, "正在校验 SHA256…");
        let actual = sha256_file(dest)?;
        if !actual.eq_ignore_ascii_case(expect_sha) {
            let _ = std::fs::remove_file(dest);
            return Err("更新包 SHA256 校验失败，请重试".to_string());
        }
        let _ = version;
    }
    Ok(())
}

#[tauri::command]
pub async fn download_and_install_update(
    app: AppHandle,
    latest_version: String,
    download_url: String,
    github_url: String,
    sha256: String,
    file_name: String,
) -> Result<String, String> {
    if sha256.len() != 64 || !sha256.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err("更新清单缺少有效的 SHA256，请刷新后重试".into());
    }
    let dir = std::env::temp_dir().join("tavern-launcher-update");
    let _ = std::fs::create_dir_all(&dir);
    let file_name = sanitize_file_name(&file_name, &latest_version);
    let dest: PathBuf = dir.join(&file_name);
    if dest.exists() {
        let mut ok = dest.metadata().map(|m| m.len() > 1024 * 100).unwrap_or(false);
        if ok && !sha256.is_empty() {
            if let Ok(actual) = sha256_file(&dest) {
                if !actual.eq_ignore_ascii_case(&sha256) { ok = false; }
            } else { ok = false; }
        }
        if !ok { let _ = std::fs::remove_file(&dest); }
    }
    if !dest.exists() {
        let mut last_err = "下载更新包失败".to_string();
        let mut ok = false;
        for url in [download_url.as_str(), github_url.as_str()] {
            if url.trim().is_empty() { continue; }
            match download_update(&app, url, &latest_version, &dest, &sha256).await {
                Ok(_) => { ok = true; break; }
                Err(e) => { last_err = e; let _ = std::fs::remove_file(&dest); }
            }
        }
        if !ok { return Err(last_err); }
    }
    emit_progress(&app, "installing", 0, 0, "正在启动安装程序…");
    install_downloaded_update(&app, &dest, &latest_version)?;
    Ok(format!("更新包已下载并校验：{}。正在启动安装程序…", dest.display()))
}

#[cfg(target_os = "windows")]
fn install_downloaded_update(app: &AppHandle, installer: &Path, _version: &str) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    // NSIS 安装包支持 /S 静默安装；启动安装器后退出当前程序以便替换文件
    std::process::Command::new(installer)
        .arg("/S")
        .creation_flags(0x08000000) // CREATE_NO_WINDOW
        .spawn()
        .map_err(|e| format!("启动更新安装包失败: {}", e))?;
    std::thread::sleep(Duration::from_millis(800));
    app.exit(0);
    Ok(())
}

#[cfg(target_os = "macos")]
fn install_downloaded_update(app: &AppHandle, dmg: &Path, _version: &str) -> Result<(), String> {
    let mount = std::env::temp_dir().join(format!("tavern-update-mount-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&mount);
    std::fs::create_dir_all(&mount).map_err(|e| format!("创建挂载目录失败: {}", e))?;
    let attach = std::process::Command::new("hdiutil")
        .args(["attach", "-nobrowse", "-noautoopen", "-mountpoint"])
        .arg(&mount)
        .arg(dmg)
        .output()
        .map_err(|e| format!("挂载 DMG 失败: {}", e))?;
    if !attach.status.success() {
        let _ = std::process::Command::new("open").arg(dmg).spawn();
        let _ = std::fs::remove_dir_all(&mount);
        return Err("自动挂载更新 DMG 失败，已打开 DMG 请手动拖入应用程序".to_string());
    }
    let mut new_app: Option<PathBuf> = None;
    if let Ok(entries) = std::fs::read_dir(&mount) {
        for e in entries.flatten() {
            let p = e.path();
            if p.extension().and_then(|s| s.to_str()) == Some("app") { new_app = Some(p); break; }
        }
    }
    let Some(new_app) = new_app else {
        let _ = std::process::Command::new("hdiutil").args(["detach", "-quiet"]).arg(&mount).status();
        let _ = std::fs::remove_dir_all(&mount);
        return Err("更新 DMG 中未找到 .app 应用".to_string());
    };
    // 定位当前运行的 .app
    let mut current_app: Option<PathBuf> = None;
    if let Ok(exe) = std::env::current_exe() {
        for anc in exe.ancestors() {
            if anc.extension().and_then(|s| s.to_str()) == Some("app") {
                current_app = Some(anc.to_path_buf());
                break;
            }
        }
    }
    let staged = std::env::temp_dir().join(format!("Tavern-{}.app", uuid::Uuid::new_v4()));
    let ditto = std::process::Command::new("ditto")
        .arg(&new_app).arg(&staged).output();
    let _ = std::process::Command::new("hdiutil").args(["detach", "-quiet"]).arg(&mount).status();
    let _ = std::fs::remove_dir_all(&mount);
    let copied = ditto.map_err(|e| format!("复制新版本应用失败: {e}"))?;
    if !copied.status.success() || !staged.join("Contents/MacOS/tavern-deepseek-launcher").is_file() {
        let _ = std::fs::remove_dir_all(&staged);
        return Err("更新包复制不完整，已保留原应用".into());
    }
    let Some(current_app) = current_app else {
        let _ = std::process::Command::new("open").arg(&staged).spawn();
        return Err("未定位到当前应用目录，已启动新版本；请手动替换原应用".to_string());
    };
    // Finish copying on the destination volume before swapping anything out.
    let candidate = current_app.with_extension(format!("{}.app", uuid::Uuid::new_v4()));
    let copy = std::process::Command::new("ditto").arg(&staged).arg(&candidate).output();
    if !matches!(copy, Ok(ref out) if out.status.success()) {
        let _ = std::fs::remove_dir_all(&candidate);
        let _ = std::process::Command::new("open").arg(&staged).spawn();
        return Err("当前安装目录不可写或空间不足，已保留原应用，请手动安装。".into());
    }
    let backup = current_app.with_extension(format!("app.old-{}", uuid::Uuid::new_v4()));
    if let Err(e) = std::fs::rename(&current_app, &backup) {
        let _ = std::fs::remove_dir_all(&candidate);
        // 无法直接替换（例如权限不足）：打开新应用并提示手动安装
        let _ = std::process::Command::new("open").arg(&staged).spawn();
        return Err(format!("自动替换应用失败（{}），已打开新版本，请手动拖入应用程序目录", e));
    }
    let _ = std::fs::remove_dir_all(&staged);
    match std::fs::rename(&candidate, &current_app) {
        Ok(()) => {
            let _ = std::fs::remove_dir_all(&backup);
            let _ = std::process::Command::new("open").args(["-n"]).arg(&current_app).spawn();
            std::thread::sleep(Duration::from_millis(600));
            app.exit(0);
            Ok(())
        }
        Err(e) => {
            std::fs::rename(&backup, &current_app)
                .map_err(|_| format!("无法还原应用，原应用保留在 {}", backup.display()))?;
            let _ = std::fs::remove_dir_all(&candidate);
            Err(format!("替换应用失败，已还原原版本: {e}"))
        }
    }
}

#[cfg(not(any(target_os = "windows", target_os = "macos")))]
fn install_downloaded_update(_app: &AppHandle, installer: &Path, _version: &str) -> Result<(), String> {
    std::process::Command::new("xdg-open").arg(installer).spawn().map_err(|e| e.to_string())?;
    Ok(())
}
