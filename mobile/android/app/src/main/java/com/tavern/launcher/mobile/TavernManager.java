package com.tavern.launcher.mobile;

import android.content.Context;
import android.content.res.AssetManager;
import android.net.Uri;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.FilterInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.RandomAccessFile;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/** 管理本地 SillyTavern 资源解压、Node 启动、HTTP 就绪检测、API 配置写入 */
public final class TavernManager {
    private static final String TAG = "TavernManager";
    public static final int PORT = 11451;
    public static final String BUILTIN_VERSION = "1.19.1";
    public static final String ST_DIR_NAME = "sillytavern-1.19.1";
    private static final long ST_ZIP_BYTES = 134_700_000L;

    private static final Object LOCK = new Object();
    private static Context appContext;
    private static File filesDir;

    private static volatile boolean extracting = false;
    private static volatile boolean starting = false;
    private static volatile boolean running = false;
    private static volatile boolean ready = false;
    private static volatile int progress = 0;
    private static volatile String progressText = "";
    private static volatile String error = null;

    private TavernManager() {}

    public static void init(Context ctx) {
        if (appContext == null) {
            appContext = ctx.getApplicationContext();
            filesDir = appContext.getFilesDir();
        }
    }

    private static File versionsRoot() {
        return new File(filesDir, "st_versions");
    }

    private static File activeVersionFile() {
        return new File(filesDir, "st_active_version.txt");
    }

    private static boolean isValidVersionId(String id) {
        return id != null && id.matches("[A-Za-z0-9._-]{1,64}") && !id.equals(".") && !id.equals("..") && !id.startsWith(".");
    }

    public static String getActiveVersion() {
        try {
            if (filesDir != null) {
                File f = activeVersionFile();
                if (f.exists()) {
                    String txt = readFile(f).trim();
                    if (txt.equals(BUILTIN_VERSION) || (isValidVersionId(txt) && new File(versionsRoot(), txt).isDirectory())) return txt;
                }
            }
        } catch (Exception ignored) {}
        return BUILTIN_VERSION;
    }

    public static File getStDirForVersion(String id) {
        if (id == null || id.isEmpty() || BUILTIN_VERSION.equals(id)) return new File(filesDir, ST_DIR_NAME);
        return new File(versionsRoot(), id);
    }

    public static File getStDir() {
        return getStDirForVersion(getActiveVersion());
    }

    public static void writeActiveVersion(String id) throws IOException {
        File tmp = new File(filesDir, "st_active_version.txt.tmp");
        try (FileOutputStream fos = new FileOutputStream(tmp)) {
            fos.write(id.getBytes(StandardCharsets.UTF_8));
            fos.getFD().sync();
        }
        File target = activeVersionFile();
        //noinspection ResultOfMethodCallIgnored
        if (target.exists()) target.delete();
        if (!tmp.renameTo(target)) {
            try (FileOutputStream fos = new FileOutputStream(target)) {
                fos.write(id.getBytes(StandardCharsets.UTF_8));
            }
            //noinspection ResultOfMethodCallIgnored
            tmp.delete();
        }
    }

    private static boolean isDirVersionValid(File dir) {
        return dir != null && dir.isDirectory()
                && new File(dir, "server.js").isFile()
                && new File(dir, "package.json").isFile();
    }

    private static boolean isDirVersionRunnable(File dir) {
        return isDirVersionValid(dir) && new File(dir, "node_modules").isDirectory();
    }

    private static JSONObject buildVersionEntry(String id, File dir, boolean builtin, String activeVersion) {
        JSONObject o = new JSONObject();
        try {
            String pkgVersion = "";
            String pkgName = "SillyTavern";
            File pkg = new File(dir, "package.json");
            if (pkg.isFile()) {
                try {
                    JSONObject pj = new JSONObject(readFile(pkg));
                    pkgVersion = pj.optString("version", "");
                    String n = pj.optString("name", "");
                    if (!n.isEmpty()) pkgName = n;
                } catch (Exception ignored) {}
            }
            if (pkgVersion.isEmpty()) pkgVersion = id;
            o.put("id", id);
            o.put("version", pkgVersion);
            o.put("name", builtin ? "内置 SillyTavern " + id : pkgName + " " + pkgVersion);
            o.put("builtin", builtin);
            o.put("installed", isDirVersionValid(dir));
            o.put("runnable", isDirVersionRunnable(dir));
            o.put("hasNodeModules", new File(dir, "node_modules").isDirectory());
            o.put("active", id.equals(activeVersion));
            o.put("path", dir.getAbsolutePath());
        } catch (Exception ignored) {}
        return o;
    }

    public static JSONObject listVersions() {
        JSONObject res = new JSONObject();
        try {
            if (filesDir == null) throw new IllegalStateException("尚未初始化");
            String active = getActiveVersion();
            JSONArray arr = new JSONArray();
            arr.put(buildVersionEntry(BUILTIN_VERSION, getStDirForVersion(BUILTIN_VERSION), true, active));
            File root = versionsRoot();
            File[] dirs = root.listFiles();
            if (dirs != null) {
                List<File> list = new ArrayList<>();
                for (File d : dirs) {
                    if (d.isDirectory() && isValidVersionId(d.getName()) && new File(d, "server.js").isFile()) list.add(d);
                }
                Collections.sort(list, (a, b) -> a.getName().compareToIgnoreCase(b.getName()));
                for (File d : list) {
                    arr.put(buildVersionEntry(d.getName(), d, false, active));
                }
            }
            res.put("ok", true);
            res.put("activeVersion", active);
            res.put("versions", arr);
        } catch (Throwable t) {
            try { res.put("ok", false); res.put("error", t.getMessage() == null ? t.toString() : t.getMessage()); } catch (Exception ignored) {}
        }
        return res;
    }

    public static JSONObject setActiveVersion(String id) {
        JSONObject res = new JSONObject();
        try {
            if (filesDir == null) throw new IllegalStateException("尚未初始化");
            if (ready || starting || extracting) throw new IllegalStateException("SillyTavern 正在运行或启动中，请先退出应用后再切换版本");
            if (id == null || id.trim().isEmpty()) throw new IllegalArgumentException("缺少版本号");
            id = id.trim();
            if (!id.equals(BUILTIN_VERSION)) {
                if (!isValidVersionId(id)) throw new IllegalArgumentException("版本号不合法");
                File dir = getStDirForVersion(id);
                if (!isDirVersionValid(dir)) throw new IOException("该版本不存在或安装不完整");
                if (!isDirVersionRunnable(dir)) throw new IOException("该版本缺少 node_modules，无法在手机本机运行");
            }
            writeActiveVersion(id);
            res.put("ok", true);
            res.put("activeVersion", id);
            res.put("message", "已切换到 SillyTavern " + id + "。下次启动本地 SillyTavern 时生效；如当前已启动 SillyTavern，请退出应用后重新打开再启动。");
        } catch (Throwable t) {
            try { res.put("ok", false); res.put("error", t.getMessage() == null ? t.toString() : t.getMessage()); } catch (Exception ignored) {}
        }
        return res;
    }

    public static JSONObject deleteVersion(String id) {
        JSONObject res = new JSONObject();
        try {
            if (filesDir == null) throw new IllegalStateException("尚未初始化");
            if (ready || starting || extracting) throw new IllegalStateException("SillyTavern 正在运行或启动中，请先退出应用后再删除版本");
            if (id == null || id.isEmpty()) throw new IllegalArgumentException("缺少版本号");
            if (BUILTIN_VERSION.equals(id)) throw new IllegalArgumentException("内置版本不能删除");
            if (!isValidVersionId(id)) throw new IllegalArgumentException("版本号不合法");
            if (id.equals(getActiveVersion())) throw new IllegalStateException("当前正在使用该版本，请先切换到其他版本再删除");
            File dir = getStDirForVersion(id);
            if (!dir.exists()) throw new IOException("该版本不存在");
            deleteRecursive(dir);
            res.put("ok", true);
            res.put("message", "已删除版本 " + id);
        } catch (Throwable t) {
            try { res.put("ok", false); res.put("error", t.getMessage() == null ? t.toString() : t.getMessage()); } catch (Exception ignored) {}
        }
        return res;
    }

    private static String sanitizeVersionId(String raw) {
        String s = raw == null ? "" : raw.trim();
        s = s.replaceAll("[^A-Za-z0-9._-]", "_");
        while (s.startsWith(".")) s = s.substring(1);
        if (s.length() > 48) s = s.substring(0, 48);
        if (s.isEmpty()) s = "local-" + new SimpleDateFormat("yyyyMMdd-HHmm", Locale.US).format(new Date());
        return s;
    }

    private static File findExtractedStRoot(File tmp) {
        if (new File(tmp, "server.js").isFile() && new File(tmp, "package.json").isFile()) return tmp;
        File[] dirs = tmp.listFiles();
        List<File> candidates = new ArrayList<>();
        if (dirs != null) {
            for (File d : dirs) {
                if (d.isDirectory()) {
                    if (new File(d, "server.js").isFile() && new File(d, "package.json").isFile()) candidates.add(d);
                }
            }
        }
        if (candidates.size() == 1) return candidates.get(0);
        return null;
    }

    /** 导入包含完整 SillyTavern（含 node_modules）的本地 ZIP 版本 */
    public static JSONObject installVersionZip(Context ctx, Uri uri) {
        JSONObject res = new JSONObject();
        File tmp = new File(filesDir, "st_versions_import_tmp");
        try {
            if (ctx == null || uri == null) throw new IllegalArgumentException("未选择文件");
            deleteRecursive(tmp);
            if (!tmp.mkdirs()) throw new IOException("无法创建临时目录");
            try (InputStream raw = ctx.getContentResolver().openInputStream(uri)) {
                if (raw == null) throw new IOException("无法读取所选文件");
                ZipInputStream zis = new ZipInputStream(raw);
                byte[] buffer = new byte[64 * 1024];
                String tmpPath = tmp.getCanonicalPath();
                ZipEntry entry;
                int entries = 0;
                while ((entry = zis.getNextEntry()) != null) {
                    String name = entry.getName();
                    if (name == null || name.isEmpty() || name.startsWith("__MACOSX/") || name.contains("../") || name.startsWith("/")) {
                        zis.closeEntry(); continue;
                    }
                    File out = new File(tmp, name);
                    String outPath = out.getCanonicalPath();
                    if (!outPath.equals(tmpPath) && !outPath.startsWith(tmpPath + File.separator)) {
                        zis.closeEntry(); continue;
                    }
                    if (entry.isDirectory()) {
                        if (!out.exists()) out.mkdirs();
                    } else {
                        File parent = out.getParentFile();
                        if (parent != null && !parent.exists()) parent.mkdirs();
                        try (FileOutputStream fos = new FileOutputStream(out)) {
                            int n;
                            while ((n = zis.read(buffer)) > 0) fos.write(buffer, 0, n);
                        }
                    }
                    zis.closeEntry();
                    entries++;
                    if (entries > 300000) throw new IOException("ZIP 文件条目过多");
                }
            }
            File root = findExtractedStRoot(tmp);
            if (root == null) throw new IOException("ZIP 中未找到 SillyTavern（需要 server.js 与 package.json）");
            if (!new File(root, "node_modules").isDirectory()) {
                throw new IOException("该 ZIP 缺少 node_modules，无法在手机本机直接运行。请打包包含 node_modules 的完整 SillyTavern 目录后再导入。");
            }
            String pkgVersion = "";
            String pkgName = "SillyTavern";
            try {
                JSONObject pj = new JSONObject(readFile(new File(root, "package.json")));
                pkgVersion = pj.optString("version", "");
                String n = pj.optString("name", "");
                if (!n.isEmpty()) pkgName = n;
            } catch (Exception ignored) {}
            String id = sanitizeVersionId(pkgVersion.isEmpty() ? new SimpleDateFormat("yyyyMMdd-HHmm", Locale.US).format(new Date()) : pkgVersion);
            if (BUILTIN_VERSION.equals(id) || getStDirForVersion(id).exists()) {
                throw new IOException("版本 " + id + " 已存在，请先删除已有版本或修改 package.json 中的版本号");
            }
            File versions = versionsRoot();
            if (!versions.exists() && !versions.mkdirs()) throw new IOException("无法创建版本目录");
            File target = getStDirForVersion(id);
            if (root.equals(tmp)) {
                if (!tmp.renameTo(target)) throw new IOException("移动版本目录失败");
            } else {
                if (!root.renameTo(target)) throw new IOException("移动版本目录失败");
            }
            deleteRecursive(tmp);
            res.put("ok", true);
            res.put("id", id);
            res.put("version", id);
            res.put("name", pkgName + " " + (pkgVersion.isEmpty() ? id : pkgVersion));
            res.put("message", "已导入版本 " + id + "，请在版本列表中点击「使用此版本」切换。");
        } catch (Throwable t) {
            deleteRecursive(tmp);
            try { res.put("ok", false); res.put("error", t.getMessage() == null ? t.toString() : t.getMessage()); } catch (Exception ignored) {}
        }
        return res;
    }

    public static File getDataDir() {
        return new File(filesDir, "st_data");
    }

    public static File getConfigFile() {
        return new File(getDataDir(), "config.yaml");
    }

    public static File getLogFile() {
        File dir = new File(filesDir, "logs");
        if (!dir.exists()) dir.mkdirs();
        return new File(dir, "st-node.log");
    }

    public static String getLocalUrl() {
        return "http://127.0.0.1:" + PORT + "/";
    }

    public static JSONObject getStatus() {
        JSONObject root = new JSONObject();
        JSONObject s = new JSONObject();
        try {
            s.put("platform", "android");
            s.put("extracting", extracting);
            s.put("starting", starting);
            s.put("running", running);
            s.put("ready", ready);
            s.put("busy", extracting || starting);
            s.put("progress", progress);
            s.put("progressText", progressText == null ? "" : progressText);
            s.put("error", error == null ? "" : error);
            s.put("port", PORT);
            s.put("activeVersion", getActiveVersion());
            s.put("dataDir", filesDir == null ? "" : getDataDir().getAbsolutePath());
            s.put("logTail", readLogTail(3500));
        } catch (Exception e) {
            // ignore
        }
        try {
            root.put("ok", true);
            root.put("state", s);
        } catch (Exception e) {
            // ignore
        }
        return root;
    }

    private static String readLogTail(int maxChars) {
        File f = getLogFile();
        if (!f.exists()) return "";
        try (RandomAccessFile raf = new RandomAccessFile(f, "r")) {
            long len = raf.length();
            int readLen = (int) Math.min(len, maxChars);
            byte[] buf = new byte[readLen];
            raf.seek(len - readLen);
            raf.readFully(buf);
            String text = new String(buf, StandardCharsets.UTF_8);
            return text.length() > maxChars ? text.substring(text.length() - maxChars) : text;
        } catch (Exception e) {
            return "";
        }
    }

    private static boolean isStExtracted() {
        File st = getStDir();
        return new File(st, "server.js").exists()
                && new File(st, "package.json").exists()
                && new File(st, "node_modules").exists();
    }

    private static void deleteRecursive(File f) {
        if (f == null || !f.exists()) return;
        if (f.isDirectory()) {
            File[] children = f.listFiles();
            if (children != null) for (File c : children) deleteRecursive(c);
        }
        //noinspection ResultOfMethodCallIgnored
        f.delete();
    }

    private static void extractTavern(Context ctx, TavernService service) throws IOException {
        File tmp = new File(filesDir, "st_extract_tmp");
        deleteRecursive(tmp);
        if (!tmp.mkdirs()) throw new IOException("无法创建解压目录");

        File stTarget = getStDir();
        if (stTarget.exists()) deleteRecursive(stTarget);

        long total = ST_ZIP_BYTES;
        long count = 0;
        long lastUpdate = 0;
        byte[] buffer = new byte[64 * 1024];

        try (InputStream raw = ctx.getAssets().open("sillytavern.zip")) {
            final long[] counter = new long[]{0};
            FilterInputStream counting = new FilterInputStream(raw) {
                @Override
                public int read() throws IOException {
                    int b = super.read();
                    if (b >= 0) counter[0]++;
                    return b;
                }
                @Override
                public int read(byte[] b, int off, int len) throws IOException {
                    int n = super.read(b, off, len);
                    if (n > 0) counter[0] += n;
                    return n;
                }
            };
            ZipInputStream zis = new ZipInputStream(counting);
            String tmpPath = tmp.getCanonicalPath();
            ZipEntry entry;
            while ((entry = zis.getNextEntry()) != null) {
                String name = entry.getName();
                if (name == null || name.isEmpty() || name.startsWith("__MACOSX/")) {
                    zis.closeEntry();
                    continue;
                }
                File out = new File(tmp, name);
                String outPath = out.getCanonicalPath();
                if (!outPath.equals(tmpPath) && !outPath.startsWith(tmpPath + File.separator)) {
                    zis.closeEntry();
                    continue;
                }
                if (entry.isDirectory()) {
                    if (!out.exists()) out.mkdirs();
                } else {
                    File parent = out.getParentFile();
                    if (parent != null && !parent.exists()) parent.mkdirs();
                    try (FileOutputStream fos = new FileOutputStream(out)) {
                        int n;
                        while ((n = zis.read(buffer)) > 0) {
                            fos.write(buffer, 0, n);
                        }
                    }
                }
                zis.closeEntry();
                count = counter[0];
                long now = System.currentTimeMillis();
                if (now - lastUpdate > 150) {
                    lastUpdate = now;
                    int pct = (int) Math.min(99, Math.max(0, count * 100 / total));
                    progress = pct;
                    progressText = "正在解压 SillyTavern 资源… " + pct + "%";
                    if (service != null) service.updateNotification("正在解压 SillyTavern 资源 " + pct + "%", "首次启动需要约 1–2 分钟");
                }
            }
        }

        if (!tmp.renameTo(stTarget)) {
            throw new IOException("无法移动到最终目录: " + stTarget.getAbsolutePath());
        }
        progress = 100;
        progressText = "资源解压完成";
    }

    private static void ensureConfig(Context ctx) throws IOException {
        File data = getDataDir();
        if (!data.exists() && !data.mkdirs()) throw new IOException("无法创建数据目录");
        File cfg = getConfigFile();
        if (!cfg.exists()) {
            try (InputStream in = ctx.getAssets().open("st_config.yaml");
                 FileOutputStream out = new FileOutputStream(cfg)) {
                byte[] buf = new byte[8192];
                int n;
                while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            }
        }
    }

    private static boolean httpReady() {
        HttpURLConnection conn = null;
        try {
            URL url = new URL(getLocalUrl());
            conn = (HttpURLConnection) url.openConnection();
            conn.setConnectTimeout(900);
            conn.setReadTimeout(1300);
            conn.setRequestMethod("GET");
            conn.setInstanceFollowRedirects(false);
            int code = conn.getResponseCode();
            return code >= 200 && code < 400;
        } catch (Exception e) {
            return false;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    public static void startInService(Context ctx, TavernService service) {
        init(ctx);
        synchronized (LOCK) {
            if (ready || extracting || starting) {
                if (service != null) service.updateNotification(ready ? "SillyTavern 正在运行" : (progressText.isEmpty() ? "正在启动 SillyTavern…" : progressText), ready ? "点击返回酒馆启动器" : "请稍候…");
                return;
            }
            error = null;
        }

        try {
            String activeVer = getActiveVersion();
            if (!isStExtracted()) {
                if (!BUILTIN_VERSION.equals(activeVer)) {
                    throw new IOException("当前 SillyTavern 版本 " + activeVer + " 未安装完整（缺少 server.js / package.json / node_modules），请在「版本」页切换回内置版本或重新导入完整版本");
                }
                synchronized (LOCK) {
                    extracting = true;
                    progress = 0;
                    progressText = "正在解压 SillyTavern 资源… 0%";
                    error = null;
                }
                if (service != null) service.updateNotification("正在解压 SillyTavern 资源", "首次启动需要约 1–2 分钟，请保持应用在前台");
                extractTavern(ctx, service);
                synchronized (LOCK) { extracting = false; }
            }
            ensureConfig(ctx);
        } catch (Throwable t) {
            Log.e(TAG, "prepare failed", t);
            synchronized (LOCK) {
                extracting = false;
                starting = false;
                running = false;
                ready = false;
                error = "准备 SillyTavern 资源失败：" + t.getMessage();
            }
            if (service != null) service.updateNotification("SillyTavern 准备失败", "打开应用查看错误信息");
            return;
        }

        final File stDir = getStDir();
        final File logFile = getLogFile();
        synchronized (LOCK) {
            starting = true;
            running = true;
            ready = false;
            progress = 0;
            progressText = "正在启动 SillyTavern（首次需要编译前端，约 20–60 秒）…";
            error = null;
        }
        if (service != null) service.updateNotification("正在启动 SillyTavern…", "首次启动需要编译前端依赖，请稍候");

        try {
            // 清空旧日志，便于查看本次启动
            try (FileOutputStream fos = new FileOutputStream(logFile, false)) {
                fos.write(("=== Tavern Mobile start " + new java.util.Date() + " ===\n").getBytes(StandardCharsets.UTF_8));
            }
        } catch (Exception ignored) {}

        Thread nodeThread = new Thread(new ThreadGroup("tavern-node"), () -> {
            try {
                String[] args = new String[]{
                        "node",
                        new File(stDir, "server.js").getAbsolutePath(),
                        "--dataRoot", getDataDir().getAbsolutePath(),
                        "--configPath", getConfigFile().getAbsolutePath()
                };
                int code = NativeNode.startNode(args, stDir.getAbsolutePath(), logFile.getAbsolutePath());
                synchronized (LOCK) {
                    running = false;
                    starting = false;
                    ready = false;
                    if (error == null) {
                        error = "SillyTavern 进程已退出（退出码 " + code + "），请查看日志";
                    }
                }
                if (service != null) service.updateNotification("SillyTavern 已停止", "点击打开酒馆启动器重新启动");
            } catch (Throwable t) {
                Log.e(TAG, "node start error", t);
                synchronized (LOCK) {
                    running = false;
                    starting = false;
                    ready = false;
                    error = "启动 SillyTavern 失败：" + t.getMessage();
                }
                if (service != null) service.updateNotification("SillyTavern 启动失败", "点击打开应用查看日志");
            }
        }, "st-node", 32L * 1024L * 1024L);
        nodeThread.start();

        long deadline = System.currentTimeMillis() + 240_000L;
        while (System.currentTimeMillis() < deadline) {
            if (httpReady()) {
                synchronized (LOCK) {
                    ready = true;
                    starting = false;
                    running = true;
                    progress = 100;
                    progressText = "SillyTavern 已就绪";
                    error = null;
                }
                if (service != null) service.updateNotification("SillyTavern 正在运行 · 点击打开", getLocalUrl());
                return;
            }
            synchronized (LOCK) {
                if (error != null || (!running && !starting)) {
                    starting = false;
                    return;
                }
            }
            try { Thread.sleep(700); } catch (InterruptedException e) { break; }
        }

        synchronized (LOCK) {
            if (!ready) {
                starting = false;
                if (error == null) error = "启动 SillyTavern 超时（240 秒），请展开日志查看原因";
            }
        }
        if (service != null) service.updateNotification("SillyTavern 启动超时", "点击打开应用查看日志");
    }

    public static JSONObject configureApi(String baseUrl, String apiKey, String model) {
        JSONObject res = new JSONObject();
        try {
            if (filesDir == null) throw new IllegalStateException("尚未初始化");
            if (baseUrl == null || baseUrl.trim().isEmpty()) throw new IllegalArgumentException("请填写 API 地址");
            if (apiKey == null || apiKey.trim().isEmpty()) throw new IllegalArgumentException("请填写 API Key");
            String base = baseUrl.trim();
            while (base.endsWith("/")) base = base.substring(0, base.length() - 1);
            String key = apiKey.trim();
            String mdl = (model == null || model.trim().isEmpty()) ? "deepseek-tavern-v2-pro-ooc" : model.trim();

            File userDir = new File(getDataDir(), "default-user");
            File settingsFile = new File(userDir, "settings.json");
            if (!settingsFile.exists()) {
                throw new IllegalStateException("SillyTavern 尚未初始化：请先启动一次 SillyTavern，待就绪后再保存 API");
            }
            if (!userDir.exists() && !userDir.mkdirs()) throw new IOException("无法创建数据目录");

            String settingsText = readFile(settingsFile);
            JSONObject settings = new JSONObject(settingsText);
            JSONObject oai = settings.optJSONObject("oai_settings");
            if (oai == null) {
                oai = new JSONObject();
                settings.put("oai_settings", oai);
            }
            oai.put("chat_completion_source", "custom");
            oai.put("custom_url", base);
            oai.put("custom_model", mdl);
            oai.put("reverse_proxy", "");
            oai.put("proxy_password", "");
            oai.put("openai_max_context", 1000000);
            oai.put("openai_max_tokens", 20000);
            oai.put("max_context_unlocked", true);
            JSONObject power = settings.optJSONObject("power_user");
            if (power == null) {
                power = new JSONObject();
                settings.put("power_user", power);
            }
            power.put("auto_connect", true);
            writeFileAtomic(settingsFile, settings.toString(2));

            // 同步所有预设上下文/最大回复限制
            File presetDir = new File(userDir, "OpenAI Settings");
            if (presetDir.isDirectory()) {
                File[] presets = presetDir.listFiles();
                if (presets != null) {
                    for (File pf : presets) {
                        if (!pf.isFile() || !pf.getName().toLowerCase().endsWith(".json")) continue;
                        try {
                            JSONObject p = new JSONObject(readFile(pf));
                            p.put("openai_max_context", 1000000);
                            p.put("openai_max_tokens", 20000);
                            p.put("max_context_unlocked", true);
                            writeFileAtomic(pf, p.toString(2));
                        } catch (Exception ignored) {}
                    }
                }
            }

            // 写入 secrets.json 的 api_key_custom
            File secretsFile = new File(userDir, "secrets.json");
            JSONObject secrets = secretsFile.exists() ? new JSONObject(readFile(secretsFile)) : new JSONObject();
            JSONArray arr = new JSONArray();
            JSONObject item = new JSONObject();
            item.put("id", UUID.randomUUID().toString());
            item.put("value", key);
            item.put("label", "酒馆启动器移动版");
            item.put("active", true);
            arr.put(item);
            secrets.put("api_key_custom", arr);
            writeFileAtomic(secretsFile, secrets.toString(2));

            res.put("ok", true);
            res.put("message", "已写入本地 SillyTavern：OpenAI 兼容（" + mdl + "），上下文 1M / 最大回复 2w。重启或刷新 SillyTavern 页面后生效。");
        } catch (Throwable t) {
            try {
                res.put("ok", false);
                res.put("error", t.getMessage() == null ? t.toString() : t.getMessage());
            } catch (Exception ignored) {}
        }
        return res;
    }

    private static String readFile(File f) throws IOException {
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        try (FileInputStream fis = new FileInputStream(f)) {
            byte[] buf = new byte[8192];
            int n;
            while ((n = fis.read(buf)) > 0) bos.write(buf, 0, n);
        }
        return new String(bos.toByteArray(), StandardCharsets.UTF_8);
    }

    private static void writeFileAtomic(File target, String content) throws IOException {
        File parent = target.getParentFile();
        if (parent != null && !parent.exists()) parent.mkdirs();
        File tmp = new File(parent, target.getName() + ".mobile.tmp");
        try (FileOutputStream fos = new FileOutputStream(tmp)) {
            fos.write(content.getBytes(StandardCharsets.UTF_8));
            fos.getFD().sync();
        }
        if (target.exists()) {
            //noinspection ResultOfMethodCallIgnored
            target.delete();
        }
        if (!tmp.renameTo(target)) {
            // fallback direct write
            try (FileOutputStream fos = new FileOutputStream(target)) {
                fos.write(content.getBytes(StandardCharsets.UTF_8));
            }
            //noinspection ResultOfMethodCallIgnored
            tmp.delete();
        }
    }
}
