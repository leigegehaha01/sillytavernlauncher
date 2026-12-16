package com.tavern.launcher.mobile;

import android.content.Context;
import android.content.res.AssetManager;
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
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/** 管理本地 SillyTavern 资源解压、Node 启动、HTTP 就绪检测、API 配置写入 */
public final class TavernManager {
    private static final String TAG = "TavernManager";
    public static final int PORT = 11451;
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

    public static File getStDir() {
        return new File(filesDir, ST_DIR_NAME);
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
            if (!isStExtracted()) {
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
