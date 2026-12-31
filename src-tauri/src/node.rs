use sha2::{Digest, Sha256};
use std::{fs, io};
use std::path::{Path, PathBuf};

use tauri::AppHandle;

use crate::config::{get_current_lang, read_app_config_from_disk};
use crate::types::{Lang, NodeInfo, NpmInfo};
use crate::utils::get_config_path;

// ─────────────────────────────────────────────
// 内部辅助：获取 npm install 命令
// ─────────────────────────────────────────────

fn npm_node_dir(app: &AppHandle) -> PathBuf {
    let dir = local_dir(app);
    let npm = if cfg!(windows) { "node_modules/npm" } else { "lib/node_modules/npm" };
    if !can_probe_local(&node_bin(&dir)) || !dir.join(npm).is_dir() {
        if let Some(src) = bundled_dir(app) {
            return src;
        }
    }
    dir
}

fn get_npm_install_command(app: &AppHandle, registry: &str) -> Option<(PathBuf, Vec<String>)> {
    let node_dir = npm_node_dir(app);
    let local_node_path = node_bin(&node_dir);

    if local_node_path.exists() {
        // 1. 优先使用 npm-cli.js + 本地 node
        let npm_cli_paths = vec![
            node_dir
                .join("node_modules")
                .join("npm")
                .join("bin")
                .join("npm-cli.js"),
            node_dir
                .join("lib")
                .join("node_modules")
                .join("npm")
                .join("bin")
                .join("npm-cli.js"),
        ];

        for cli in npm_cli_paths {
            if cli.exists() {
                return Some((
                    local_node_path.clone(),
                    vec![
                        cli.to_string_lossy().to_string(),
                        "install".to_string(),
                        "--no-save".to_string(),
                        "--no-audit".to_string(),
                        "--no-fund".to_string(),
                        "--omit=dev".to_string(),
                        "--loglevel=silly".to_string(),
                        format!("--registry={}", registry),
                    ],
                ));
            }
        }

        // 2. 尝试 npm.cmd / bin/npm
        let npm_exec = if cfg!(target_os = "windows") {
            node_dir.join("npm.cmd")
        } else {
            node_dir.join("bin/npm")
        };

        if npm_exec.exists() {
            return Some((
                npm_exec,
                vec![
                    "install".to_string(),
                    "--no-save".to_string(),
                    "--no-audit".to_string(),
                    "--no-fund".to_string(),
                    "--omit=dev".to_string(),
                    "--loglevel=silly".to_string(),
                    format!("--registry={}", registry),
                ],
            ));
        }
    }

    // 3. 回退到系统 npm
    let system_npm = if cfg!(target_os = "windows") {
        "npm.cmd"
    } else {
        "npm"
    };

    let mut command = std::process::Command::new(system_npm);
    command.arg("-v");
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
    }

    if command.stdin(std::process::Stdio::null()).output().is_ok() {
        return Some((
            PathBuf::from(system_npm),
            vec![
                "install".to_string(),
                "--no-save".to_string(),
                "--no-audit".to_string(),
                "--no-fund".to_string(),
                "--omit=dev".to_string(),
                "--loglevel=silly".to_string(),
                format!("--registry={}", registry),
            ],
        ));
    }

    None
}

// ─────────────────────────────────────────────
// npm install 执行
// ─────────────────────────────────────────────

pub async fn run_npm_install(app: &AppHandle, target_dir: &Path) -> Result<(), String> {
    use std::process::Stdio;
    use tauri::Emitter;
    use tokio::io::AsyncBufReadExt;
    use tokio::process::Command;

    let data_dir = get_config_path(app)
        .parent()
        .unwrap_or(&PathBuf::from("."))
        .to_path_buf();
    let config = read_app_config_from_disk(app);
    let lang = get_current_lang(app);
    let registry = config.npm_registry;

    match lang {
        Lang::ZhCn => tracing::info!(
            "准备执行 npm install, 目标目录: {:?}, 注册表: {}",
            target_dir,
            registry
        ),
        Lang::EnUs => tracing::info!(
            "Preparing npm install, target: {:?}, registry: {}",
            target_dir,
            registry
        ),
    }

    let package_json = target_dir.join("package.json");
    if !package_json.exists() {
        match lang {
            Lang::ZhCn => tracing::error!("package.json 不存在: {:?}", package_json),
            Lang::EnUs => tracing::error!("package.json does not exist: {:?}", package_json),
        }
        return Err("package.json 文件不存在".to_string());
    }

    let npm_cmd = get_npm_install_command(app, &registry);

    let emit_progress = |status: &str, progress: f64, log: &str| {
        let _ = app.emit(
            "install-progress",
            crate::types::DownloadProgress {
                status: status.to_string(),
                progress,
                log: log.to_string(),
            },
        );
    };

    if let Some((cmd, mut args)) = npm_cmd {
        args.push("--verbose".to_string());

        match lang {
            Lang::ZhCn => tracing::info!("执行命令: {:?} {:?}", cmd, args),
            Lang::EnUs => tracing::info!("Executing command: {:?} {:?}", cmd, args),
        }
        emit_progress("installing", 0.1, "正在安装依赖，请稍候...");

        // 将本地 node 和 git 目录加入 PATH
        let node_bin_dir = npm_node_dir(app);
        let path_env = std::env::var_os("PATH").unwrap_or_default();
        let mut paths = std::env::split_paths(&path_env).collect::<Vec<_>>();
        if node_bin_dir.exists() {
            paths.insert(0, node_bin_dir.join("bin"));
            paths.insert(0, node_bin_dir);
        }

        let git_dir = data_dir.join("git");
        let git_bin_dir = if cfg!(target_os = "windows") {
            git_dir.join("cmd")
        } else {
            git_dir.join("bin")
        };
        if git_bin_dir.exists() {
            paths.insert(0, git_bin_dir);
        }

        let new_path_env = std::env::join_paths(paths).unwrap_or(path_env);

        let mut command = Command::new(&cmd);
        command
            .args(&args)
            .current_dir(target_dir)
            .env("PATH", new_path_env)
            .env("NODE_DEBUG", "make-fetch-happen,request")
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());

        #[cfg(target_os = "windows")]
        {
            command.creation_flags(0x08000000);
        }

        let mut child = command.spawn().map_err(|e| {
            tracing::error!("启动 npm 失败: {}", e);
            format!("启动 npm 失败: {}", e)
        })?;

        let mut stdout_reader = child.stdout.take().map(tokio::io::BufReader::new);
        let mut stderr_reader = child.stderr.take().map(tokio::io::BufReader::new);

        let mut stdout_line = String::new();
        let mut stderr_line = String::new();
        let mut last_emit = std::time::Instant::now();
        let mut error_logs = Vec::new();

        loop {
            tokio::select! {
                result = async {
                    stdout_reader.as_mut().unwrap().read_line(&mut stdout_line).await
                }, if stdout_reader.is_some() => {
                    match result {
                        Ok(0) | Err(_) => stdout_reader = None,
                        Ok(_) => {
                            let text = stdout_line.trim_end();
                            if !text.is_empty() {
                                tracing::debug!("NPM_STDOUT: {}", text);
                                if last_emit.elapsed() > std::time::Duration::from_millis(200) {
                                    emit_progress("installing", 0.5, text);
                                    last_emit = std::time::Instant::now();
                                }
                            }
                            stdout_line.clear();
                        }
                    }
                }
                result = async {
                    stderr_reader.as_mut().unwrap().read_line(&mut stderr_line).await
                }, if stderr_reader.is_some() => {
                    match result {
                        Ok(0) | Err(_) => stderr_reader = None,
                        Ok(_) => {
                            let text = stderr_line.trim_end();
                            if !text.is_empty() {
                                tracing::debug!("NPM_STDERR: {}", text);
                                if text.contains("ERR!") || text.contains("error") || text.contains("failed") {
                                    error_logs.push(text.to_string());
                                }
                                if last_emit.elapsed() > std::time::Duration::from_millis(200) {
                                    emit_progress("installing", 0.5, text);
                                    last_emit = std::time::Instant::now();
                                }
                            }
                            stderr_line.clear();
                        }
                    }
                }
                else => break,
            }
        }

        let status = child.wait().await.map_err(|e| {
            match lang {
                Lang::ZhCn => tracing::error!("等待 npm 执行完成时发生错误: {}", e),
                Lang::EnUs => tracing::error!("Error waiting for npm: {}", e),
            }
            e.to_string()
        })?;

        if !status.success() {
            match lang {
                Lang::ZhCn => tracing::error!("npm install 执行失败，退出码: {:?}", status.code()),
                Lang::EnUs => tracing::error!("npm install failed, exit code: {:?}", status.code()),
            }

            if !error_logs.is_empty() {
                match lang {
                    Lang::ZhCn => tracing::error!("npm 错误日志:"),
                    Lang::EnUs => tracing::error!("npm error logs:"),
                }
                for log in &error_logs {
                    tracing::error!("  {}", log);
                }
            }

            // 清理失败的 node_modules
            let node_modules_path = target_dir.join("node_modules");
            if node_modules_path.exists() {
                match lang {
                    Lang::ZhCn => {
                        tracing::info!("清理失败的 node_modules: {:?}", node_modules_path)
                    }
                    Lang::EnUs => {
                        tracing::info!("Cleaning failed node_modules: {:?}", node_modules_path)
                    }
                }
                if let Err(e) = tokio::fs::remove_dir_all(&node_modules_path).await {
                    match lang {
                        Lang::ZhCn => tracing::warn!("清理 node_modules 失败: {}", e),
                        Lang::EnUs => tracing::warn!("Failed to clean node_modules: {}", e),
                    }
                }
            }

            let error_msg = if !error_logs.is_empty() {
                match lang {
                    Lang::ZhCn => format!("npm install 失败: {}", error_logs.join("\n")),
                    Lang::EnUs => format!("npm install failed: {}", error_logs.join("\n")),
                }
            } else {
                match lang {
                    Lang::ZhCn => format!("npm install 失败，退出码: {:?}", status.code()),
                    Lang::EnUs => format!("npm install failed with exit code: {:?}", status.code()),
                }
            };

            return Err(error_msg);
        }

        match lang {
            Lang::ZhCn => tracing::info!("npm install 执行成功"),
            Lang::EnUs => tracing::info!("npm install succeeded"),
        }
    } else {
        match lang {
            Lang::ZhCn => {
                tracing::warn!("未找到 npm，跳过依赖安装");
                return Err(
                    "未找到 npm，跳过依赖安装。请确保已安装 Node.js 或在设置中配置了正确的环境。"
                        .to_string(),
                );
            }
            Lang::EnUs => {
                tracing::warn!("npm not found, skipping dependency installation");
                return Err("npm not found. Please ensure Node.js is installed or environment is correctly configured in settings.".to_string());
            }
        }
    }

    Ok(())
}

// ─────────────────────────────────────────────
// 安装指定包列表（用于运行时缺失修复）
// ─────────────────────────────────────────────

/// 仅安装给定的 packages，而非全量 npm install。
/// 通过 `process-log` 事件实时推送日志到前端控制台。
pub async fn run_npm_install_packages(
    app: &AppHandle,
    target_dir: &Path,
    packages: &[String],
) -> Result<(), String> {
    use std::process::Stdio;
    use tauri::Emitter;
    use tokio::io::AsyncBufReadExt;
    use tokio::process::Command;

    if packages.is_empty() {
        return Ok(());
    }

    let data_dir = get_config_path(app)
        .parent()
        .unwrap_or(&PathBuf::from("."))
        .to_path_buf();
    let config = read_app_config_from_disk(app);
    let lang = get_current_lang(app);
    let registry = config.npm_registry;

    let npm_cmd = get_npm_install_command(app, &registry);

    if let Some((cmd, mut base_args)) = npm_cmd {
        // 替换 install 位置后面追加包名（base_args 里已经有 install 和各种 flag）
        // 在末尾追加包名列表
        for pkg in packages {
            base_args.push(pkg.clone());
        }

        tracing::info!("修复缺失包: {:?} {:?}", cmd, base_args);

        // 同样把 local node/git 加入 PATH
        let node_bin_dir = npm_node_dir(app);
        let path_env = std::env::var_os("PATH").unwrap_or_default();
        let mut paths = std::env::split_paths(&path_env).collect::<Vec<_>>();
        if node_bin_dir.exists() {
            paths.insert(0, node_bin_dir.join("bin"));
            paths.insert(0, node_bin_dir);
        }
        let git_dir = data_dir.join("git");
        let git_bin_dir = if cfg!(target_os = "windows") {
            git_dir.join("cmd")
        } else {
            git_dir.join("bin")
        };
        if git_bin_dir.exists() {
            paths.insert(0, git_bin_dir);
        }
        let new_path_env = std::env::join_paths(paths).unwrap_or(path_env);

        let mut command = Command::new(&cmd);
        command
            .args(&base_args)
            .current_dir(target_dir)
            .env("PATH", new_path_env)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());

        #[cfg(target_os = "windows")]
        {
            command.creation_flags(0x08000000);
        }

        let mut child = command
            .spawn()
            .map_err(|e| format!("启动 npm 失败: {}", e))?;

        let stdout = child.stdout.take().map(tokio::io::BufReader::new);
        let stderr = child.stderr.take().map(tokio::io::BufReader::new);

        let app_c = app.clone();
        let stdout_task = tokio::spawn(async move {
            if let Some(mut r) = stdout {
                let mut line = String::new();
                loop {
                    line.clear();
                    match r.read_line(&mut line).await {
                        Ok(0) | Err(_) => break,
                        Ok(_) => {
                            let t = line.trim_end();
                            if !t.is_empty() {
                                let _ = app_c.emit("process-log", format!("INFO: [npm] {}", t));
                            }
                        }
                    }
                }
            }
        });

        let app_c2 = app.clone();
        let stderr_task = tokio::spawn(async move {
            if let Some(mut r) = stderr {
                let mut line = String::new();
                loop {
                    line.clear();
                    match r.read_line(&mut line).await {
                        Ok(0) | Err(_) => break,
                        Ok(_) => {
                            let t = line.trim_end();
                            if !t.is_empty() {
                                let _ = app_c2.emit("process-log", format!("INFO: [npm] {}", t));
                            }
                        }
                    }
                }
            }
        });

        let status = child.wait().await.map_err(|e| e.to_string())?;
        let _ = stdout_task.await;
        let _ = stderr_task.await;

        if !status.success() {
            let pkg_list = packages.join(", ");
            return Err(match lang {
                Lang::ZhCn => format!(
                    "安装缺失包 [{}] 失败，退出码: {:?}",
                    pkg_list,
                    status.code()
                ),
                Lang::EnUs => format!(
                    "Failed to install missing packages [{}], exit code: {:?}",
                    pkg_list,
                    status.code()
                ),
            });
        }

        tracing::info!("缺失包修复完成: {:?}", packages);
    } else {
        return Err(match lang {
            Lang::ZhCn => "未找到 npm，无法修复缺失依赖".to_string(),
            Lang::EnUs => "npm not found, cannot repair missing dependencies".to_string(),
        });
    }

    Ok(())
}

// ─────────────────────────────────────────────
// Tauri commands
// ─────────────────────────────────────────────

const NODE_VERSION: &str = "v22.24.0";

fn node_bin(dir: &Path) -> PathBuf {
    dir.join(if cfg!(windows) {
        "node.exe"
    } else {
        "bin/node"
    })
}

fn local_dir(app: &AppHandle) -> PathBuf {
    get_config_path(app).with_file_name("node")
}

fn bundled_dir(app: &AppHandle) -> Option<PathBuf> {
    let root = crate::resource_root(app)?;
    let dir = root.join("node");
    if node_bin(&dir).is_file() {
        return Some(dir);
    }
    fs::read_dir(root)
        .ok()?
        .flatten()
        .find(|e| {
            e.file_name().to_string_lossy().starts_with("node-v") && node_bin(&e.path()).is_file()
        })
        .map(|e| e.path())
}

// 仅替换正式包曾分发的两个 Win 22.12.0 文件；不碰用户自行安装的同版本或其他运行时。
fn needs_node_copy(path: &Path, probe_only: bool) -> io::Result<bool> {
    let meta = match path.symlink_metadata() {
        Ok(meta) if meta.is_file() => meta,
        Ok(_) => return Ok(false),
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(true),
        Err(e) => return Err(e),
    };
    let expected = match meta.len() {
        0 => return Ok(true),
        74_058_904 if cfg!(windows) => {
            "cfd2e0d9a708cf37acfecfd11ff237bb141893dc057080b4edb23af6a45d3f55"
        }
        82_818_704 if cfg!(windows) => {
            "b3b117a08ee61efee09e6fd523ab33c0c018da1b570bde08e4fd914dc1170ed6"
        }
        _ => return Ok(false),
    };
    matches_legacy_node(path, &meta, expected, probe_only)
}

// Windows 在 node.exe 运行时拒绝原子替换。首页、启动和 npm 必须先识别旧包，再决定是否试运行。
// 只有两种旧包尺寸才会到这里。并发探测共用校验结果，写入前始终重新校验文件内容。
fn matches_legacy_node(
    path: &Path,
    meta: &fs::Metadata,
    expected: &str,
    probe_only: bool,
) -> io::Result<bool> {
    use std::{sync::Mutex, time::SystemTime};
    struct Checked {
        path: PathBuf,
        size: u64,
        modified: SystemTime,
        digest: String,
    }
    static LAST: Mutex<Option<Checked>> = Mutex::new(None);
    let mut last = LAST.lock().unwrap_or_else(|e| e.into_inner());
    let modified = meta.modified().ok();
    if let Some(check) = last.as_ref() {
        if probe_only && check.path == path && check.size == meta.len() && Some(check.modified) == modified {
            return Ok(check.digest == expected);
        }
    }
    let mut hash = Sha256::new();
    io::copy(&mut fs::File::open(path)?, &mut hash)?;
    let digest = format!("{:x}", hash.finalize());
    let matched = digest == expected;
    *last = modified.map(|modified| Checked {
        path: path.to_owned(),
        size: meta.len(),
        modified,
        digest,
    });
    Ok(matched)
}

fn can_probe_local(path: &Path) -> bool {
    path.is_file() && (!cfg!(windows) || !needs_node_copy(path, true).unwrap_or(true))
}

fn copy_missing(src: &Path, dst: &Path, except: &Path) -> io::Result<()> {
    if dst.is_symlink() {
        return Ok(());
    }
    fs::create_dir_all(dst)?;
    for entry in fs::read_dir(src)? {
        let entry = entry?;
        let path = entry.path();
        let target = dst.join(entry.file_name());
        let kind = entry.file_type()?;
        if kind.is_dir() {
            copy_missing(&path, &target, except)?;
        } else if kind.is_file() && path != except && !target.is_symlink() && !target.exists() {
            fs::copy(path, target)?;
        }
    }
    Ok(())
}

fn seed_node(src: &Path, dst: &Path) -> io::Result<()> {
    let source = node_bin(src);
    let target = node_bin(dst);
    if !source.is_file()
        || dst.is_symlink()
        || target.parent().is_some_and(Path::is_symlink)
        || !needs_node_copy(&target, false)?
    {
        return Ok(());
    }
    // 缺失的 npm 和配套文件按需补齐，保留用户数据及其他平台的文件。
    copy_missing(src, dst, &source)?;
    let temp = target.with_file_name(format!(".node-{}.tmp", uuid::Uuid::new_v4()));
    let result = (|| {
        fs::copy(&source, &temp)?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(&temp, fs::Permissions::from_mode(0o755))?;
        }
        // 同目录原子替换。复制期间启动器可直接使用资源目录中的可执行文件。
        fs::rename(&temp, &target)
    })();
    if result.is_err() {
        let _ = fs::remove_file(&temp);
    }
    result
}

pub(crate) fn ensure_bundled_node(app: &AppHandle) -> io::Result<()> {
    if let Some(src) = bundled_dir(app) {
        seed_node(&src, &local_dir(app))?;
    }
    Ok(())
}

pub(crate) fn major_minor(version: &str) -> (u32, u32) {
    let mut parts = version.trim_start_matches('v').split('.');
    let mut num = || {
        parts
            .next()
            .and_then(|v| v.parse().ok())
            .unwrap_or_default()
    };
    (num(), num())
}

fn is_supported(version: &str, arch: &str, windows: bool, required: u32) -> bool {
    // Win ARM64 Node 22.12.0 读取 PNG 时会以 0xC0000005 退出，系统版同样需要避开。
    major_minor(version).0 >= required && !(windows && arch == "arm64" && version == "v22.12.0")
}

async fn probe_node(path: &Path, source: &str, required: u32) -> Option<NodeInfo> {
    let mut cmd = tokio::process::Command::new(path);
    cmd.args([
        "-p",
        "JSON.stringify([process.version, process.execPath, process.arch])",
    ])
    .stdin(std::process::Stdio::null())
    .kill_on_drop(true);
    #[cfg(windows)]
    cmd.creation_flags(0x08000000);
    let out = tokio::time::timeout(std::time::Duration::from_secs(60), cmd.output())
        .await
        .ok()?
        .ok()?;
    if !out.status.success() {
        return None;
    }
    let [version, exe, arch]: [String; 3] = serde_json::from_slice(&out.stdout).ok()?;
    if !is_supported(&version, &arch, cfg!(windows), required) {
        tracing::warn!("跳过不兼容的 Node.js {} {} ({})", version, arch, source);
        return None;
    }
    Some(NodeInfo {
        version: Some(version),
        path: Some(
            dunce::simplified(Path::new(&exe))
                .to_string_lossy()
                .replace('\\', "/"),
        ),
        source: source.into(),
    })
}

async fn local_node(app: &AppHandle, required: u32) -> Option<NodeInfo> {
    let bin = node_bin(&local_dir(app));
    #[cfg(windows)]
    let can_probe = {
        let path = bin.clone();
        tokio::task::spawn_blocking(move || can_probe_local(&path))
            .await
            .unwrap_or(false)
    };
    #[cfg(not(windows))]
    let can_probe = bin.is_file();
    if can_probe {
        if let Some(info) = probe_node(&bin, "local", required).await {
            return Some(info);
        }
    }
    probe_node(&node_bin(&bundled_dir(app)?), "local", required).await
}

fn required_node(st_version: &str) -> u32 {
    if major_minor(st_version) >= (1, 17) {
        20
    } else {
        18
    }
}

// 检测和实际启动共用路径及优先级，首启复制中和旧版冲突时也能回退。
#[tauri::command]
pub async fn check_nodejs(app: AppHandle) -> Result<NodeInfo, String> {
    let config = read_app_config_from_disk(&app);
    let required = required_node(&config.sillytavern.version.version);
    for system in [config.use_system_node, !config.use_system_node] {
        let info = if system {
            probe_node(Path::new("node"), "system", required).await
        } else {
            local_node(&app, required).await
        };
        if let Some(info) = info {
            return Ok(info);
        }
    }
    Ok(NodeInfo {
        version: None,
        path: None,
        source: "none".into(),
    })
}

#[tauri::command]
pub async fn check_nodejs_both(app: AppHandle) -> Result<serde_json::Value, String> {
    let config = read_app_config_from_disk(&app);
    let required = required_node(&config.sillytavern.version.version);
    let (mut system, local) = tokio::join!(
        probe_node(Path::new("node"), "system", required),
        local_node(&app, required)
    );
    if let (Some(a), Some(b)) = (&system, &local) {
        if a.path == b.path {
            system = None;
        }
    }
    Ok(serde_json::json!({ "system": system, "local": local }))
}

#[tauri::command]
pub async fn check_npm(app: AppHandle) -> Result<NpmInfo, String> {
    let lang = get_current_lang(&app);
    match lang {
        Lang::ZhCn => tracing::info!("检查 NPM 环境"),
        Lang::EnUs => tracing::info!("Checking NPM environment"),
    }
    let node_dir = npm_node_dir(&app);
    let local_node_path = node_bin(&node_dir);

    if local_node_path.exists() {
        let npm_cmd = if cfg!(target_os = "windows") {
            node_dir.join("npm.cmd")
        } else {
            node_dir.join("bin/npm")
        };

        if npm_cmd.exists() {
            let mut command = std::process::Command::new(&npm_cmd);
            command.arg("-v");
            #[cfg(target_os = "windows")]
            {
                use std::os::windows::process::CommandExt;
                command.creation_flags(0x08000000);
            }

            if let Ok(output) = command.stdin(std::process::Stdio::null()).output() {
                if output.status.success() {
                    let version = String::from_utf8_lossy(&output.stdout).trim().to_string();
                    match lang {
                        Lang::ZhCn => tracing::info!("找到本地 NPM (cmd/bin): {}", version),
                        Lang::EnUs => tracing::info!("Found local NPM (cmd/bin): {}", version),
                    }
                    return Ok(NpmInfo {
                        version: Some(version),
                        path: Some(npm_cmd.to_string_lossy().replace('\\', "/")),
                        source: "local".to_string(),
                    });
                }
            }
        }

        let npm_cli = if cfg!(target_os = "windows") {
            node_dir
                .join("node_modules")
                .join("npm")
                .join("bin")
                .join("npm-cli.js")
        } else {
            node_dir.join("lib/node_modules/npm/bin/npm-cli.js")
        };

        let npm_cli_flat = node_dir.join("node_modules/npm/bin/npm-cli.js");

        let target_cli = if npm_cli.exists() {
            Some(npm_cli)
        } else if npm_cli_flat.exists() {
            Some(npm_cli_flat)
        } else {
            None
        };

        if let Some(cli) = target_cli {
            let mut command = std::process::Command::new(&local_node_path);
            command.arg(&cli).arg("-v");

            #[cfg(target_os = "windows")]
            {
                use std::os::windows::process::CommandExt;
                command.creation_flags(0x08000000);
            }

            if let Ok(output) = command.stdin(std::process::Stdio::null()).output() {
                if output.status.success() {
                    let version = String::from_utf8_lossy(&output.stdout).trim().to_string();
                    tracing::info!("找到本地 NPM (cli.js): {}", version);
                    return Ok(NpmInfo {
                        version: Some(version),
                        path: Some(cli.to_string_lossy().replace('\\', "/")),
                        source: "local".to_string(),
                    });
                }
            }
        }
    }

    // 系统 npm
    let cmd = if cfg!(target_os = "windows") {
        "npm.cmd"
    } else {
        "npm"
    };

    let mut command = std::process::Command::new(cmd);
    command.arg("-v");
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
    }

    if let Ok(output) = command.stdin(std::process::Stdio::null()).output() {
        if output.status.success() {
            let version = String::from_utf8_lossy(&output.stdout).trim().to_string();

            let path_cmd = if cfg!(target_os = "windows") {
                "where"
            } else {
                "which"
            };
            let mut npm_path = "system".to_string();

            let mut path_command = std::process::Command::new(path_cmd);
            path_command.arg("npm");
            #[cfg(target_os = "windows")]
            {
                use std::os::windows::process::CommandExt;
                path_command.creation_flags(0x08000000);
            }

            if let Ok(path_output) = path_command.stdin(std::process::Stdio::null()).output() {
                if path_output.status.success() {
                    let path_str = String::from_utf8_lossy(&path_output.stdout);
                    if let Some(first_line) = path_str.lines().next() {
                        let trimmed = first_line.trim();
                        if !trimmed.is_empty() {
                            npm_path = trimmed.replace('\\', "/");
                        }
                    }
                }
            }

            match lang {
                Lang::ZhCn => tracing::info!("找到系统 NPM: {}", version),
                Lang::EnUs => tracing::info!("Found system NPM: {}", version),
            }
            return Ok(NpmInfo {
                version: Some(version),
                path: Some(npm_path),
                source: "system".to_string(),
            });
        }
    }

    match lang {
        Lang::ZhCn => tracing::warn!("未找到 NPM 环境"),
        Lang::EnUs => tracing::warn!("NPM environment not found"),
    }
    Ok(NpmInfo {
        version: None,
        path: None,
        source: "none".to_string(),
    })
}

#[tauri::command]
pub async fn install_nodejs(app: AppHandle) -> Result<(), String> {
    use crate::git::INSTALL_CANCEL_FLAG;
    use futures_util::StreamExt;
    use std::sync::atomic::Ordering;
    use tauri::Emitter;

    // 重置取消标志
    INSTALL_CANCEL_FLAG.store(false, Ordering::SeqCst);

    let lang = get_current_lang(&app);
    let os = std::env::consts::OS;
    let arch = std::env::consts::ARCH;

    let node_os = match os {
        "windows" => "win",
        "linux" => "linux",
        "macos" => "darwin",
        _ => return Err(format!("Unsupported OS: {}", os)),
    };

    let node_arch = match arch {
        "x86_64" => "x64",
        "aarch64" => "arm64",
        _ => return Err(format!("Unsupported Arch: {}", arch)),
    };

    let ext = if cfg!(target_os = "windows") { "zip" } else { "tar.gz" };
    let filename = format!("node-{NODE_VERSION}-{node_os}-{node_arch}.{ext}");
    // https://nodejs.org/dist/v22.24.0/SHASUMS256.txt
    let expected_sha = match filename.as_str() {
        "node-v22.24.0-darwin-arm64.tar.gz" => "3c50870c74752340f1413be9b5005f1b1d71dbbe8e1a890a9425568614a75b5b",
        "node-v22.24.0-darwin-x64.tar.gz" => "c31d8e8e0312aa534472f9bbc08745cc00df11ec32038a29a52c34a486478741",
        "node-v22.24.0-linux-arm64.tar.gz" => "c43161714546e5d65752727747aa2cec49248b03429bc26d406a8c1b097cee85",
        "node-v22.24.0-linux-x64.tar.gz" => "041b90ba23e6cdf953295aa9eb437e4eba1e161eb492d52b63c1860ae428a463",
        "node-v22.24.0-win-arm64.zip" => "05f458a6f16a9f035b1ee8e007416892b081fc3e3ce89f8f60feba99a8efae61",
        "node-v22.24.0-win-x64.zip" => "4263b6f719b291ceec663d4416100e745429f3981e76eb97d362409e635e3366",
        _ => return Err(format!("Unsupported Node.js build: {}", filename)),
    };

    // 五阶回退下载策略：npmmirror → 阿里云 → 清华镜像 → 华为镜像 → 直连
    let npmmirror_url = format!("https://npmmirror.com/mirrors/node/{NODE_VERSION}/{}", filename);
    let aliyun_url = format!(
        "https://mirrors.aliyun.com/nodejs-release/{NODE_VERSION}/{}",
        filename
    );
    let tsinghua_url = format!(
        "https://mirrors.tuna.tsinghua.edu.cn/nodejs-release/{NODE_VERSION}/{}",
        filename
    );
    let huawei_url = format!(
        "https://mirrors.huaweicloud.com/nodejs/{NODE_VERSION}/{}",
        filename
    );
    let direct_url = format!("https://nodejs.org/dist/{NODE_VERSION}/{}", filename);

    let data_dir = get_config_path(&app)
        .parent()
        .unwrap_or(&PathBuf::from("."))
        .to_path_buf();
    let node_dir = data_dir.join("node");

    let emit_progress = |status: &str, progress: f64, log: &str| {
        let _ = app.emit(
            "download-progress",
            crate::types::DownloadProgress {
                status: status.to_string(),
                progress,
                log: log.to_string(),
            },
        );
    };

    emit_progress(
        "downloading",
        0.0,
        &match lang {
            Lang::ZhCn => format!("开始下载 Node.js: {}", filename),
            Lang::EnUs => format!("Starting Node.js download: {}", filename),
        },
    );

    let temp_dir = std::env::temp_dir();
    let temp_zip_path = temp_dir.join(format!("{}-{}", uuid::Uuid::new_v4(), filename));

    // 清理可能存在的旧临时文件（避免"文件被占用"错误）
    if temp_zip_path.exists() {
        let _ = tokio::fs::remove_file(&temp_zip_path).await;
    }

    let client = reqwest::Client::builder()
        .user_agent("sillyTavern-launcher")
        .timeout(std::time::Duration::from_secs(60))
        .build()
        .map_err(|e| {
            match lang {
                Lang::ZhCn => tracing::error!("创建 HTTP 客户端失败: {}", e),
                Lang::EnUs => tracing::error!("Failed to create HTTP client: {}", e),
            }
            e.to_string()
        })?;

    // 尝试1：npmmirror（主用）
    let mut download_result: Option<(String, reqwest::Response)> = None;
    match lang {
        Lang::ZhCn => tracing::info!("尝试从 npmmirror 下载 Node.js..."),
        Lang::EnUs => tracing::info!("Trying npmmirror for Node.js..."),
    }
    match client.get(&npmmirror_url).send().await {
        Ok(resp) if resp.status().is_success() => {
            match lang {
                Lang::ZhCn => tracing::info!("npmmirror 可用，开始下载"),
                Lang::EnUs => tracing::info!("npmmirror available, downloading"),
            }
            download_result = Some((npmmirror_url, resp));
        }
        Ok(resp) => {
            tracing::warn!("npmmirror 返回状态: {}", resp.status());
        }
        Err(e) => {
            tracing::warn!("npmmirror 下载失败: {}", e);
        }
    }

    // 尝试2：阿里云
    if download_result.is_none() {
        match lang {
            Lang::ZhCn => tracing::info!("尝试从阿里云镜像下载 Node.js..."),
            Lang::EnUs => tracing::info!("Trying Aliyun mirror for Node.js..."),
        }
        match client.get(&aliyun_url).send().await {
            Ok(resp) if resp.status().is_success() => {
                match lang {
                    Lang::ZhCn => tracing::info!("阿里云镜像可用，开始下载"),
                    Lang::EnUs => tracing::info!("Aliyun mirror available, downloading"),
                }
                download_result = Some((aliyun_url, resp));
            }
            Ok(resp) => {
                tracing::warn!("阿里云镜像返回状态: {}", resp.status());
            }
            Err(e) => {
                tracing::warn!("阿里云镜像下载失败: {}", e);
            }
        }
    }

    // 尝试3：清华镜像
    if download_result.is_none() {
        match lang {
            Lang::ZhCn => tracing::info!("尝试从清华镜像下载 Node.js..."),
            Lang::EnUs => tracing::info!("Trying Tsinghua mirror for Node.js..."),
        }
        match client.get(&tsinghua_url).send().await {
            Ok(resp) if resp.status().is_success() => {
                match lang {
                    Lang::ZhCn => tracing::info!("清华镜像可用，开始下载"),
                    Lang::EnUs => tracing::info!("Tsinghua mirror available, downloading"),
                }
                download_result = Some((tsinghua_url, resp));
            }
            Ok(resp) => {
                tracing::warn!("清华镜像返回状态: {}", resp.status());
            }
            Err(e) => {
                tracing::warn!("清华镜像下载失败: {}", e);
            }
        }
    }

    // 尝试4：华为镜像
    if download_result.is_none() {
        match lang {
            Lang::ZhCn => tracing::info!("尝试从华为镜像下载 Node.js..."),
            Lang::EnUs => tracing::info!("Trying Huawei mirror for Node.js..."),
        }
        match client.get(&huawei_url).send().await {
            Ok(resp) if resp.status().is_success() => {
                match lang {
                    Lang::ZhCn => tracing::info!("华为镜像可用，开始下载"),
                    Lang::EnUs => tracing::info!("Huawei mirror available, downloading"),
                }
                download_result = Some((huawei_url, resp));
            }
            Ok(resp) => {
                tracing::warn!("华为镜像返回状态: {}", resp.status());
            }
            Err(e) => {
                tracing::warn!("华为镜像下载失败: {}", e);
            }
        }
    }

    // 尝试5：直连
    if download_result.is_none() {
        match lang {
            Lang::ZhCn => tracing::info!("尝试直连 nodejs.org 下载..."),
            Lang::EnUs => tracing::info!("Trying direct nodejs.org download..."),
        }
        match client.get(&direct_url).send().await {
            Ok(resp) if resp.status().is_success() => {
                match lang {
                    Lang::ZhCn => tracing::info!("直连 nodejs.org 可用"),
                    Lang::EnUs => tracing::info!("Direct nodejs.org connection available"),
                }
                download_result = Some((direct_url, resp));
            }
            Ok(resp) => {
                tracing::warn!("直连 nodejs.org 返回状态: {}", resp.status());
            }
            Err(e) => {
                tracing::warn!("直连 nodejs.org 失败: {}", e);
            }
        }
    }

    // 都失败，提示用户检查网络
    let (used_url, response) = match download_result {
        Some(result) => result,
        None => {
            return Err(match lang {
                Lang::ZhCn => "网络连接失败，无法下载 Node.js。请检查网络设置或稍后重试。".to_string(),
                Lang::EnUs => "Network connection failed. Unable to download Node.js. Please check your network settings and try again.".to_string(),
            });
        }
    };

    match lang {
        Lang::ZhCn => tracing::info!("使用下载节点: {}", used_url),
        Lang::EnUs => tracing::info!("Using download mirror: {}", used_url),
    }

    let mut hash = Sha256::new();
    let total_size = response.content_length().unwrap_or(0);
    match lang {
        Lang::ZhCn => tracing::info!("Node.js 下载开始，总大小: {} 字节", total_size),
        Lang::EnUs => tracing::info!("Node.js download started, total size: {} bytes", total_size),
    }

    let mut file = tokio::fs::File::create(&temp_zip_path)
        .await
        .map_err(|e| e.to_string())?;
    let mut downloaded: u64 = 0;
    let mut stream = response.bytes_stream();
    let mut last_emit = std::time::Instant::now();

    while let Some(item) = stream.next().await {
        // 检查取消标志
        if INSTALL_CANCEL_FLAG.load(Ordering::SeqCst) {
            drop(file);
            let _ = tokio::fs::remove_file(&temp_zip_path).await;
            emit_progress(
                "cancelled",
                0.0,
                match lang {
                    Lang::ZhCn => "下载已取消",
                    Lang::EnUs => "Download cancelled",
                },
            );
            return Err(match lang {
                Lang::ZhCn => "下载已取消".to_string(),
                Lang::EnUs => "Download cancelled".to_string(),
            });
        }
        let chunk = item.map_err(|e| e.to_string())?;
        use tokio::io::AsyncWriteExt;
        file.write_all(&chunk).await.map_err(|e| e.to_string())?;
        hash.update(&chunk);
        downloaded += chunk.len() as u64;

        if last_emit.elapsed() > std::time::Duration::from_millis(150) || downloaded == total_size {
            let progress = if total_size > 0 {
                (downloaded as f64) / (total_size as f64)
            } else {
                0.0
            };

            let mb_downloaded = downloaded as f64 / 1_048_576.0;
            let mb_total = total_size as f64 / 1_048_576.0;
            emit_progress(
                "downloading",
                progress,
                &match lang {
                    Lang::ZhCn => {
                        if total_size > 0 {
                            format!("已下载: {:.2} MB / {:.2} MB", mb_downloaded, mb_total)
                        } else {
                            format!("已下载: {:.2} MB", mb_downloaded)
                        }
                    }
                    Lang::EnUs => {
                        if total_size > 0 {
                            format!("Downloaded: {:.2} MB / {:.2} MB", mb_downloaded, mb_total)
                        } else {
                            format!("Downloaded: {:.2} MB", mb_downloaded)
                        }
                    }
                },
            );
            last_emit = std::time::Instant::now();
        }
    }

    tokio::io::AsyncWriteExt::flush(&mut file).await.map_err(|e| e.to_string())?;
    drop(file);
    if format!("{:x}", hash.finalize()) != expected_sha {
        let _ = tokio::fs::remove_file(&temp_zip_path).await;
        return Err(match lang {
            Lang::ZhCn => "Node.js 下载文件校验失败，请重试".into(),
            Lang::EnUs => "Node.js archive checksum mismatch. Please retry.".into(),
        });
    }

    emit_progress(
        "extracting",
        0.0,
        &match lang {
            Lang::ZhCn => "下载完成，正在解压...".to_string(),
            Lang::EnUs => "Download complete, extracting...".to_string(),
        },
    );

    // 先在独立目录完整解压、试运行通过，再替换旧安装。
    let stage = data_dir.join(format!(".node-install-{}", uuid::Uuid::new_v4()));
    let app_clone = app.clone();
    let temp_zip_path_clone = temp_zip_path.clone();
    let node_dir_clone = stage.clone();
    let lang_clone = lang;

    let extracted = tokio::task::spawn_blocking(move || -> Result<(), String> {
        let emit_progress = |status: &str, progress: f64, log: &str| {
            let _ = app_clone.emit(
                "download-progress",
                crate::types::DownloadProgress {
                    status: status.to_string(),
                    progress,
                    log: log.to_string(),
                },
            );
        };

        std::fs::create_dir(&node_dir_clone).map_err(|e| e.to_string())?;

        let file = std::fs::File::open(&temp_zip_path_clone).map_err(|e| e.to_string())?;
        
        if temp_zip_path_clone.to_string_lossy().ends_with(".zip") {
            let mut archive = zip::ZipArchive::new(file).map_err(|e| e.to_string())?;
            let total_files = archive.len();

            for i in 0..total_files {
                let mut file = archive.by_index(i).map_err(|e| e.to_string())?;
                let outpath = match file.enclosed_name() {
                    Some(path) => path.to_owned(),
                    None => continue,
                };

                let mut components = outpath.components();
                components.next();
                let stripped_path: PathBuf = components.collect();

                if stripped_path.as_os_str().is_empty() {
                    continue;
                }

                let target_path = node_dir_clone.join(&stripped_path);

                if (*file.name()).ends_with('/') {
                    std::fs::create_dir_all(&target_path).map_err(|e| e.to_string())?;
                } else {
                    if let Some(p) = target_path.parent() {
                        if !p.exists() {
                            std::fs::create_dir_all(&p).map_err(|e| e.to_string())?;
                        }
                    }
                    let mut outfile = std::fs::File::create(&target_path).map_err(|e| e.to_string())?;
                    std::io::copy(&mut file, &mut outfile).map_err(|e| e.to_string())?;
                }

                #[cfg(unix)]
                {
                    use std::os::unix::fs::PermissionsExt;
                    if let Some(mode) = file.unix_mode() {
                        let _ = std::fs::set_permissions(&target_path, std::fs::Permissions::from_mode(mode));
                    }
                }

                if i % 50 == 0 || i == total_files - 1 {
                    let progress = (i as f64) / (total_files as f64);
                    emit_progress(
                        "extracting",
                        progress,
                        &match lang_clone {
                            Lang::ZhCn => format!("解压中: {}/{} 文件...", i + 1, total_files),
                            Lang::EnUs => format!("Extracting: {}/{} files...", i + 1, total_files),
                        },
                    );
                }
            }
        } else {
            // 处理 tar.gz（流式处理，避免预先收集 entries 导致读取位置错误）
            let tar = flate2::read::GzDecoder::new(file);
            let mut archive = tar::Archive::new(tar);
            archive.set_preserve_permissions(true);

            let mut i = 0usize;
            for entry in archive.entries().map_err(|e| e.to_string())? {
                let mut entry = match entry {
                    Ok(e) => e,
                    Err(_) => continue,
                };

                let path = match entry.path() {
                    Ok(p) => p.into_owned(),
                    Err(_) => continue,
                };

                let mut components = path.components();
                components.next(); // Skip the root folder

                // 校验路径组件：拒绝 .. / 绝对路径 / 盘符前缀，防止归档路径穿越
                let mut safe = true;
                let mut stripped_path: PathBuf = PathBuf::new();
                for comp in components {
                    match comp {
                        std::path::Component::Normal(part) => stripped_path.push(part),
                        _ => {
                            safe = false;
                            break;
                        }
                    }
                }
                if !safe || stripped_path.as_os_str().is_empty() {
                    tracing::warn!("跳过可疑的归档条目: {}", path.display());
                    continue;
                }

                let target_path = node_dir_clone.join(&stripped_path);

                let entry_type = entry.header().entry_type();
                if entry_type.is_symlink() || entry_type.is_hard_link() {
                    // 不跟随/不创建符号链接/硬链接条目
                    continue;
                }
                if entry_type == tar::EntryType::Directory {
                    std::fs::create_dir_all(&target_path).map_err(|e| e.to_string())?;
                } else {
                    if let Some(p) = target_path.parent() {
                        if !p.exists() {
                            std::fs::create_dir_all(&p).map_err(|e| e.to_string())?;
                        }
                    }
                    entry.unpack(&target_path).map_err(|e| {
                        format!("failed to unpack `{}` into `{}`: {}", path.display(), target_path.display(), e)
                    })?;
                }

                if i % 50 == 0 {
                    emit_progress(
                        "extracting",
                        0.5,
                        &match lang_clone {
                            Lang::ZhCn => format!("解压中: {} 个文件...", i + 1),
                            Lang::EnUs => format!("Extracting: {} files...", i + 1),
                        },
                    );
                }
                i += 1;
            }
        }
        Ok(())
    }).await.map_err(|e| e.to_string()).and_then(|result| result);

    let _ = tokio::fs::remove_file(temp_zip_path).await;
    let result = async {
        extracted?;
        if INSTALL_CANCEL_FLAG.load(Ordering::SeqCst) {
            return Err("安装已取消".to_string());
        }
        let info = probe_node(&node_bin(&stage), "local", 20).await;
        if info.and_then(|node| node.version).as_deref() != Some(NODE_VERSION) {
            return Err("Node.js 试运行失败，已保留旧版本".to_string());
        }
        if node_dir.is_symlink() {
            return Err("请先检查 Node.js 安装目录的符号链接".to_string());
        }
        let backup = data_dir.join(format!(".node-backup-{}", uuid::Uuid::new_v4()));
        if node_dir.exists() {
            tokio::fs::rename(&node_dir, &backup).await
                .map_err(|e| format!("请停止酒馆后重试，无法替换 Node.js 目录: {e}"))?;
        }
        if let Err(e) = tokio::fs::rename(&stage, &node_dir).await {
            if backup.exists() {
                tokio::fs::rename(&backup, &node_dir).await
                    .map_err(|err| format!("替换失败，原 Node.js 目录保留于 {}: {err}", backup.display()))?;
            }
            return Err(e.to_string());
        }
        let _ = tokio::fs::remove_dir_all(backup).await;
        Ok(())
    }.await;
    if result.is_err() {
        let _ = tokio::fs::remove_dir_all(stage).await;
        return result;
    }
    emit_progress(
        "done",
        1.0,
        &match lang {
            Lang::ZhCn => "Node.js 安装完成".to_string(),
            Lang::EnUs => "Node.js installation complete".to_string(),
        },
    );

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_only_the_broken_architecture_and_incompatible_majors() {
        assert!(!is_supported("v22.12.0", "arm64", true, 20));
        assert!(is_supported("v22.12.0", "x64", true, 20));
        assert!(is_supported("v22.12.0", "arm64", false, 20));
        assert!(is_supported(NODE_VERSION, "arm64", true, 20));
        assert!(!is_supported("v18.20.0", "arm64", false, required_node("v1.19.1")));
        assert!(is_supported("v18.20.0", "arm64", false, required_node("1.16.0")));
    }

    #[test]
    fn never_use_probe_cache_to_replace_custom_node_of_same_size() {
        let path = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        fs::write(&path, b"legacy").unwrap();
        let meta = fs::metadata(&path).unwrap();
        let expected = format!("{:x}", Sha256::digest(b"legacy"));
        assert!(matches_legacy_node(&path, &meta, &expected, false).unwrap());
        assert!(matches_legacy_node(&path, &meta, &expected, true).unwrap());
        fs::write(&path, b"custom").unwrap();
        // 用户替换了同名、同大小的文件，即使时间戳未变，覆盖前也必须重新计算 SHA。
        assert!(!matches_legacy_node(&path, &meta, &expected, false).unwrap());
        assert!(!matches_legacy_node(&path, &meta, &expected, true).unwrap());
        assert!(can_probe_local(&path));
        fs::remove_file(path).unwrap();
    }

    #[test]
    fn seed_missing_native_binary_without_overwriting_other_files() {
        let root = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        let src = root.join("src");
        let dst = root.join("dst");
        fs::create_dir_all(node_bin(&src).parent().unwrap()).unwrap();
        fs::create_dir_all(&dst).unwrap();
        fs::write(node_bin(&src), b"bundled").unwrap();
        fs::write(src.join("notice"), b"new").unwrap();
        fs::write(dst.join("notice"), b"mine").unwrap();
        #[cfg(unix)]
        fs::write(dst.join("node.exe"), b"windows").unwrap();
        seed_node(&src, &dst).unwrap();
        assert_eq!(fs::read(node_bin(&dst)).unwrap(), b"bundled");
        assert_eq!(fs::read(dst.join("notice")).unwrap(), b"mine");
        fs::write(node_bin(&dst), b"custom").unwrap();
        seed_node(&src, &dst).unwrap();
        assert_eq!(fs::read(node_bin(&dst)).unwrap(), b"custom");
        fs::remove_dir_all(root).unwrap();
    }
}
