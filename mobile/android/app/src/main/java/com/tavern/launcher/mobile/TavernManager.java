package com.tavern.launcher.mobile;

import android.app.ActivityManager;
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
import java.net.InetSocketAddress;
import java.net.Proxy;
import java.net.Socket;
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
    private static int bootCount = -1;
    private static long installedAt = -1;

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
            // The service cannot survive a reboot or package replacement. Cache
            // these once in each process, outside the UI polling loop.
            try {
                bootCount = android.provider.Settings.Global.getInt(appContext.getContentResolver(),
                        android.provider.Settings.Global.BOOT_COUNT, -1);
            } catch (RuntimeException ignored) {}
            try {
                installedAt = appContext.getPackageManager()
                        .getPackageInfo(appContext.getPackageName(), 0).lastUpdateTime;
            } catch (Exception ignored) {}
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
            if (isStBusy()) throw new IllegalStateException("SillyTavern 正在运行或启动中，请先点击「关闭 SillyTavern」后再切换版本");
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
            if (isStBusy()) throw new IllegalStateException("SillyTavern 正在运行或启动中，请先点击「关闭 SillyTavern」后再删除版本");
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
        try {
            if (ctx == null || uri == null) throw new IllegalArgumentException("未选择文件");
            try (InputStream raw = ctx.getContentResolver().openInputStream(uri)) {
                if (raw == null) throw new IOException("无法读取所选文件");
                return installVersionFromStream(raw);
            }
        } catch (Throwable t) {
            JSONObject res = new JSONObject();
            try { res.put("ok", false); res.put("error", t.getMessage() == null ? t.toString() : t.getMessage()); } catch (Exception ignored) {}
            return res;
        }
    }

    /** 从 ZIP 输入流安装一个完整 SillyTavern 版本（包含 node_modules） */
    private static JSONObject installVersionFromStream(InputStream raw) {
        JSONObject res = new JSONObject();
        File tmp = new File(filesDir, "st_versions_import_tmp");
        try {
            deleteRecursive(tmp);
            if (!tmp.mkdirs()) throw new IOException("无法创建临时目录");
            ZipInputStream zis = new ZipInputStream(raw);
            byte[] buffer = new byte[64 * 1024];
            String tmpPath = tmp.getCanonicalPath();
            ZipEntry entry;
            int entries = 0;
            long written = 0;
            long lastProgress = 0;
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
                        while ((n = zis.read(buffer)) > 0) { fos.write(buffer, 0, n); written += n; }
                    }
                }
                zis.closeEntry();
                entries++;
                if (entries > 300000) throw new IOException("ZIP 文件条目过多");
                long now = System.currentTimeMillis();
                if (now - lastProgress > 500) {
                    lastProgress = now;
                    onlineDlPhase = "extracting";
                    onlineDlDownloaded = written;
                    onlineDlTotal = 0;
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

    // ───────────────────────── 在线拉取 SillyTavern 历史版本 ─────────────────────────
    public static final String ST_VERSIONS_MANIFEST = "https://raw.githubusercontent.com/leigegehaha01/sillytavernlauncher/main/mobile/st-versions.json";
    private static volatile String onlineDlVersion = "";
    private static volatile String onlineDlPhase = "";
    private static volatile long onlineDlDownloaded = 0;
    private static volatile long onlineDlTotal = 0;
    private static volatile String onlineDlError = "";

    private static final String[] PATCH_FILES_INSTALLED = new String[]{};

    public static JSONObject getOnlineDownloadProgress() {
        JSONObject o = new JSONObject();
        try {
            o.put("ok", true);
            o.put("version", onlineDlVersion);
            o.put("phase", onlineDlPhase);
            o.put("downloaded", onlineDlDownloaded);
            o.put("total", onlineDlTotal);
            o.put("error", onlineDlError);
        } catch (Exception ignored) {}
        return o;
    }

    private static String readUrlText(String urlStr, int timeoutSec) throws IOException {
        HttpURLConnection conn = null;
        try {
            String current = urlStr;
            for (int i = 0; i < 6; i++) {
                URL url = new URL(current);
                conn = (HttpURLConnection) url.openConnection();
                conn.setInstanceFollowRedirects(false);
                conn.setConnectTimeout(timeoutSec * 1000);
                conn.setReadTimeout(timeoutSec * 1000);
                conn.setRequestProperty("User-Agent", "TavernLauncherMobile/" + BuildConfig.VERSION_NAME);
                conn.setRequestProperty("Accept", "application/json, */*");
                int code = conn.getResponseCode();
                if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
                    String loc = conn.getHeaderField("Location");
                    conn.disconnect(); conn = null;
                    if (loc == null || loc.isEmpty()) throw new IOException("重定向地址为空");
                    current = new URL(new URL(current), loc).toString();
                    continue;
                }
                if (code < 200 || code >= 300) throw new IOException("HTTP " + code);
                try (InputStream in = conn.getInputStream(); ByteArrayOutputStream bos = new ByteArrayOutputStream()) {
                    byte[] buf = new byte[8192]; int n;
                    while ((n = in.read(buf)) > 0) bos.write(buf, 0, n);
                    return new String(bos.toByteArray(), StandardCharsets.UTF_8);
                }
            }
            throw new IOException("重定向次数过多");
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    public static JSONObject listOnlineVersions() {
        JSONObject res = new JSONObject();
        try {
            if (filesDir == null) throw new IllegalStateException("尚未初始化");
            String txt = null;
            String err = "";
            try {
                txt = readUrlText(ST_VERSIONS_MANIFEST, 15);
            } catch (Exception e) {
                err = e.getMessage() == null ? e.toString() : e.getMessage();
            }
            JSONObject manifest = null;
            if (txt != null && !txt.trim().isEmpty()) {
                try { manifest = new JSONObject(txt); } catch (Exception ignored) {}
            }
            if (manifest == null) manifest = fallbackVersionsManifest();
            JSONArray list = manifest.optJSONArray("versions");
            JSONArray out = new JSONArray();
            String active = getActiveVersion();
            if (list != null) {
                for (int i = 0; i < list.length(); i++) {
                    JSONObject it = list.optJSONObject(i);
                    if (it == null) continue;
                    JSONObject o = new JSONObject(it.toString());
                    String ver = sanitizeVersionId(o.optString("version", ""));
                    boolean builtin = o.optBoolean("builtin", false) || BUILTIN_VERSION.equals(ver);
                    File dir = getStDirForVersion(ver);
                    boolean installed = builtin || isDirVersionValid(dir);
                    o.put("version", ver);
                    o.put("id", ver);
                    o.put("builtin", builtin);
                    o.put("installed", installed);
                    o.put("runnable", builtin || isDirVersionRunnable(dir));
                    o.put("active", ver.equals(active));
                    out.put(o);
                }
            }
            res.put("ok", true);
            res.put("versions", out);
            res.put("fromNetwork", err.isEmpty());
            if (!err.isEmpty()) res.put("warning", "在线列表获取失败，已显示内置版本列表: " + err);
        } catch (Throwable t) {
            try { res.put("ok", false); res.put("error", t.getMessage() == null ? t.toString() : t.getMessage()); } catch (Exception ignored) {}
        }
        return res;
    }

    private static JSONObject fallbackVersionsManifest() {
        try {
            JSONArray arr = new JSONArray();
            arr.put(new JSONObject().put("version", "1.19.1").put("builtin", true).put("date", "2026-11-19").put("notes", "内置版本（随 App 提供，无需下载）"));
            arr.put(new JSONObject().put("version", "1.19.0").put("date", "2026-09-14").put("notes", "SillyTavern 1.19.0 历史版本（手机适配包）").put("size", 136464086).put("sha256", "aa7be9c85087a6734e75eb1d8bd66a4d7e67add3ea92f75157060a6d747bcb49").put("url", "https://github.com/leigegehaha01/sillytavernlauncher/releases/download/st-versions/SillyTavern-1.19.0-mobile.zip"));
            arr.put(new JSONObject().put("version", "1.18.0").put("date", "2026-05-03").put("notes", "SillyTavern 1.18.0 历史版本（手机适配包）").put("size", 136413536).put("sha256", "ebf05a8c46b55e2399366a453315aa076b9b71dc4eb357fff4e53c83aac5ba18").put("url", "https://github.com/leigegehaha01/sillytavernlauncher/releases/download/st-versions/SillyTavern-1.18.0-mobile.zip"));
            arr.put(new JSONObject().put("version", "1.17.0").put("date", "2026-03-28").put("notes", "SillyTavern 1.17.0 历史版本（手机适配包）").put("size", 136384480).put("sha256", "18b51cbbf3e37e601eb00d5dcc9d25235ec219a96babf2428b258861b9137309").put("url", "https://github.com/leigegehaha01/sillytavernlauncher/releases/download/st-versions/SillyTavern-1.17.0-mobile.zip"));
            return new JSONObject().put("versions", arr);
        } catch (Exception e) {
            return new JSONObject();
        }
    }

    static String sha256File(File f) throws Exception {
        java.security.MessageDigest md = java.security.MessageDigest.getInstance("SHA-256");
        try (InputStream in = new FileInputStream(f)) {
            byte[] buf = new byte[64 * 1024]; int n;
            while ((n = in.read(buf)) > 0) md.update(buf, 0, n);
        }
        StringBuilder sb = new StringBuilder();
        for (byte b : md.digest()) sb.append(String.format(Locale.US, "%02x", b));
        return sb.toString();
    }

    private static List<String> githubDownloadCandidates(String url) {
        List<String> list = new ArrayList<>();
        if (url == null || url.trim().isEmpty()) return list;
        String u = url.trim();
        // GitHub Release 直连在国内网络经常只有几十 KB/s，优先走镜像加速，失败再回退直连
        if (u.startsWith("https://github.com/")) {
            list.add("https://gh-proxy.com/" + u);
            list.add("https://ghproxy.net/" + u);
        }
        list.add(u);
        return list;
    }

    public static JSONObject downloadOnlineVersion(JSONObject p) {
        JSONObject res = new JSONObject();
        String version = sanitizeVersionId(p.optString("version", ""));
        String urlStr = p.optString("url", "");
        String expectSha = p.optString("sha256", "").toLowerCase(Locale.US);
        File tmpZip = new File(filesDir, "st_online_download.zip");
        onlineDlVersion = version;
        onlineDlPhase = "downloading";
        onlineDlDownloaded = 0;
        onlineDlTotal = p.optLong("size", 0);
        onlineDlError = "";
        try {
            if (version.isEmpty() || urlStr.isEmpty()) throw new IllegalArgumentException("缺少版本号或下载地址");
            if (BUILTIN_VERSION.equals(version)) throw new IOException("该版本为内置版本，无需下载");
            if (getStDirForVersion(version).exists()) throw new IOException("版本 " + version + " 已安装，可直接在已安装版本列表中切换");
            if (filesDir == null) throw new IllegalStateException("尚未初始化");
            deleteRecursive(tmpZip);
            Exception lastErr = null;
            boolean got = false;
            for (String candidate : githubDownloadCandidates(urlStr)) {
                if (got) break;
                HttpURLConnection conn = null;
                String current = candidate;
                try {
                    for (int redirect = 0; redirect < 6; redirect++) {
                        URL url = new URL(current);
                        conn = (HttpURLConnection) url.openConnection();
                        conn.setInstanceFollowRedirects(false);
                        conn.setConnectTimeout(20000);
                        conn.setReadTimeout(60000);
                        conn.setRequestProperty("User-Agent", "TavernLauncherMobile/" + BuildConfig.VERSION_NAME);
                        conn.setRequestProperty("Accept", "application/zip, application/octet-stream, */*");
                        int code = conn.getResponseCode();
                        if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
                            String loc = conn.getHeaderField("Location");
                            conn.disconnect(); conn = null;
                            if (loc == null || loc.isEmpty()) throw new IOException("下载重定向地址为空");
                            current = new URL(new URL(current), loc).toString();
                            // 如果代理重定向回到 github.com/release-assets 且直连失败，下一轮候选会兜底
                            continue;
                        }
                        if (code < 200 || code >= 300) throw new IOException("下载失败 HTTP " + code);
                        long total = conn.getContentLengthLong();
                        if (total <= 0) total = p.optLong("size", 0);
                        onlineDlTotal = total;
                        try (InputStream in = conn.getInputStream(); FileOutputStream fos = new FileOutputStream(tmpZip)) {
                            byte[] buf = new byte[64 * 1024]; int n; long sum = 0; long last = 0;
                            while ((n = in.read(buf)) > 0) {
                                fos.write(buf, 0, n);
                                sum += n;
                                onlineDlDownloaded = sum;
                                long now = System.currentTimeMillis();
                                if (now - last > 300) { last = now; onlineDlPhase = "downloading"; }
                            }
                            fos.getFD().sync();
                        }
                        if (tmpZip.length() < 1024 * 100) throw new IOException("下载文件不完整");
                        got = true;
                        conn.disconnect(); conn = null;
                        break;
                    }
                    if (conn != null) { try { conn.disconnect(); } catch (Exception ignored) {} conn = null; }
                    if (!got) throw new IOException("重定向次数过多");
                } catch (Exception e) {
                    lastErr = e;
                    if (conn != null) { try { conn.disconnect(); } catch (Exception ignored) {} }
                    //noinspection ResultOfMethodCallIgnored
                    if (tmpZip.exists()) tmpZip.delete();
                    onlineDlDownloaded = 0;
                }
            }
            if (!got) throw new IOException(lastErr == null ? "下载失败" : (lastErr.getMessage() == null ? lastErr.toString() : lastErr.getMessage()));
            if (!tmpZip.isFile() || tmpZip.length() < 1024 * 100) throw new IOException("下载文件异常或不完整");
            onlineDlPhase = "verifying";
            if (!expectSha.isEmpty()) {
                String actual = sha256File(tmpZip);
                if (!actual.equalsIgnoreCase(expectSha)) {
                    throw new IOException("下载文件校验失败（SHA256 不匹配），请重试");
                }
            }
            onlineDlPhase = "extracting";
            onlineDlDownloaded = tmpZip.length();
            JSONObject inst;
            try (InputStream in = new FileInputStream(tmpZip)) {
                inst = installVersionFromStream(in);
            }
            deleteRecursive(tmpZip);
            if (inst == null || !inst.optBoolean("ok", false)) {
                throw new IOException(inst == null ? "解压安装版本失败" : inst.optString("error", "解压安装版本失败"));
            }
            inst.put("version", version);
            inst.put("id", inst.optString("id", version));
            onlineDlPhase = "done";
            onlineDlError = "";
            return inst;
        } catch (Throwable t) {
            deleteRecursive(tmpZip);
            onlineDlPhase = "error";
            onlineDlError = t.getMessage() == null ? t.toString() : t.getMessage();
            try {
                res.put("ok", false);
                res.put("error", onlineDlError);
            } catch (Exception ignored) {}
            return res;
        }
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

    private static File statusFile() {
        return new File(filesDir, "st_status.json");
    }

    private static JSONObject buildStatusState() {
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
            s.put("pid", android.os.Process.myPid());
            s.put("updatedAt", System.currentTimeMillis());
        } catch (Exception ignored) {}
        return s;
    }

    private static void writeStatusFile(JSONObject s) {
        if (filesDir == null || s == null) return;
        try {
            s.put("statusBuild", BuildConfig.VERSION_CODE);
            s.put("statusBoot", bootCount);
            s.put("statusInstall", installedAt);
            writeFileAtomic(statusFile(), s.toString());
        } catch (IOException | org.json.JSONException e) {
            Log.w(TAG, "Cannot persist service status", e);
        }
    }

    /** 服务进程写入状态快照，供主进程 UI 读取（TavernService 运行在独立 :tavern 进程） */
    public static void persistStatus() {
        writeStatusFile(buildStatusState());
    }

    public static void markStartPending() {
        try {
            JSONObject s = new JSONObject();
            s.put("platform", "android");
            s.put("extracting", false);
            s.put("starting", true);
            s.put("running", true);
            s.put("ready", false);
            s.put("busy", true);
            s.put("pending", true);
            s.put("progress", 0);
            s.put("progressText", "正在启动 SillyTavern…");
            s.put("error", "");
            s.put("port", PORT);
            s.put("activeVersion", getActiveVersion());
            s.put("dataDir", getDataDir().getAbsolutePath());
            s.put("pid", android.os.Process.myPid());
            s.put("updatedAt", System.currentTimeMillis());
            writeStatusFile(s);
        } catch (Exception ignored) {}
    }

    public static void markStopped() {
        try {
            JSONObject s = new JSONObject();
            s.put("platform", "android");
            s.put("extracting", false);
            s.put("starting", false);
            s.put("running", false);
            s.put("ready", false);
            s.put("busy", false);
            s.put("progress", 0);
            s.put("progressText", "");
            s.put("error", "");
            s.put("port", PORT);
            s.put("activeVersion", getActiveVersion());
            s.put("dataDir", filesDir == null ? "" : getDataDir().getAbsolutePath());
            s.put("pid", android.os.Process.myPid());
            s.put("updatedAt", System.currentTimeMillis());
            writeStatusFile(s);
        } catch (Exception ignored) {}
    }

    public static void markStoppedForService() {
        synchronized (LOCK) {
            // Preserve a startup error for the launcher when stopSelf terminates
            // the Node process. An explicit Stop clears it from the UI process.
            if (error != null) return;
            extracting = false;
            starting = false;
            running = false;
            ready = false;
            progress = 0;
            progressText = "";
            error = null;
        }
        markStopped();
    }

    /** Returns -1 if an OEM hides our process list, 0 if known stopped. */
    static int servicePid() {
        try {
            ActivityManager am = (ActivityManager) appContext.getSystemService(Context.ACTIVITY_SERVICE);
            if (am == null) return -1;
            List<ActivityManager.RunningAppProcessInfo> processes = am.getRunningAppProcesses();
            if (processes == null || processes.isEmpty()) return -1;
            String name = appContext.getPackageName() + ":tavern";
            for (ActivityManager.RunningAppProcessInfo p : processes) {
                if (name.equals(p.processName)) return p.pid;
            }
            return 0;
        } catch (RuntimeException e) {
            return -1;
        }
    }

    private static boolean isPidAlive(int pid) {
        int current = servicePid();
        return current < 0 || current == pid;
    }

    private static boolean pendingExpired(JSONObject state) {
        if (!state.optBoolean("pending")) return false;
        long age = System.currentTimeMillis() - state.optLong("updatedAt", 0);
        return age < 0 || age > 15_000;
    }

    private static boolean isStBusy() {
        if (ready || starting || extracting) return true;
        JSONObject s = getStatus().optJSONObject("state");
        return s != null && (s.optBoolean("busy") || s.optBoolean("ready") || s.optBoolean("running"));
    }

    public static JSONObject getStatus() {
        JSONObject root = new JSONObject();
        JSONObject s = null;
        try {
            File f = statusFile();
            if (f.isFile()) {
                JSONObject saved = new JSONObject(readFile(f));
                int boot = saved.optInt("statusBoot", -1);
                long install = saved.optLong("statusInstall", -1);
                if (saved.optInt("statusBuild", -1) == BuildConfig.VERSION_CODE
                        && (boot < 0 || bootCount < 0 || boot == bootCount)
                        && (install < 0 || installedAt < 0 || install == installedAt)) {
                    s = saved;
                }
            }
        } catch (Exception ignored) {}
        if (s == null) s = buildStatusState();
        try {
            if (!s.has("platform")) s.put("platform", "android");
            if (!s.has("port")) s.put("port", PORT);
            if (!s.has("progressText")) s.put("progressText", "");
            if (!s.has("error")) s.put("error", "");
            // 当前版本以磁盘上的 active 文件为准，避免切换版本后状态快照仍是旧版本号
            s.put("activeVersion", getActiveVersion());
            if (!s.has("dataDir")) s.put("dataDir", filesDir == null ? "" : getDataDir().getAbsolutePath());
            s.put("busy", s.optBoolean("extracting") || s.optBoolean("starting"));
            // Never overwrite service-owned state from a read. A short HTTP
            // timeout while Node is busy does not mean the service has exited.
            int pid = s.optInt("pid", 0);
            boolean pending = s.optBoolean("pending");
            boolean active = s.optBoolean("ready") || s.optBoolean("running") || s.optBoolean("busy");
            boolean dead = !pending && active && (pid <= 0 || !isPidAlive(pid));
            if (dead || pendingExpired(s)) {
                s.put("extracting", false);
                s.put("starting", false);
                s.put("running", false);
                s.put("ready", false);
                s.put("busy", false);
                s.put("progress", 0);
                s.put("progressText", "");
                s.put("error", dead ? "SillyTavern 本地服务已退出，请重新启动。" : "本地服务未响应启动请求，请回到前台重试。");
                s.put("pid", 0);
            } else if (s.optBoolean("ready") && !httpReady()) {
                s.put("ready", false);
                s.put("busy", true);
                s.put("starting", true);
                s.put("progress", 0);
                s.put("progressText", "本地服务暂时没有响应，正在重新连接…");
            }
            s.put("logTail", readLogTail(3500));
        } catch (Exception ignored) {}
        try {
            root.put("ok", true);
            root.put("state", s);
        } catch (Exception ignored) {}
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
                    persistStatus();
                    if (service != null) service.updateNotification("正在解压 SillyTavern 资源 " + pct + "%", "首次启动需要约 1–2 分钟");
                }
            }
        }

        if (!tmp.renameTo(stTarget)) {
            throw new IOException("无法移动到最终目录: " + stTarget.getAbsolutePath());
        }
        progress = 100;
        progressText = "资源解压完成";
        persistStatus();
    }

    /** 为解压后的 SillyTavern 补齐酒馆专属大模型语音代理路由与 HF 镜像（幂等，按标记判断） */
    private static void ensureStPatches(Context ctx, File stDir) {
        LauncherChat.install(ctx, stDir);
        try {
            File speech = new File(stDir, "src/endpoints/speech.js");
            if (speech.isFile()) {
                String content = readUtf8File(speech);
                String oldKey = "const key = readSecret(dirs, SECRET_KEYS.CUSTOM_OPENAI_TTS)\n"
                        + "            || readSecret(dirs, SECRET_KEYS.CUSTOM)\n"
                        + "            || readSecret(dirs, SECRET_KEYS.OPENAI);";
                boolean changed = content.contains("TAVERN_ASR_PROXY") && content.contains(oldKey);
                if (changed) content = content.replace(oldKey, "const key = readSecret(dirs, 'api_key_tavern_launcher');");
                if (!content.contains("TAVERN_ASR_PROXY")) {
                    String route = readAssetUtf8(ctx, "st-patches/tavern-asr-proxy.js");
                    if (route != null && !route.isEmpty()) {
                        if (!content.endsWith("\n")) content += "\n";
                        content += route;
                        changed = true;
                    }
                }
                if (!content.contains("TAVERN_BREEZE_SESSION")) {
                    String route = readAssetUtf8(ctx, "st-patches/tavern-breeze-session.js");
                    if (route != null && !route.isEmpty()) {
                        if (!content.endsWith("\n")) content += "\n";
                        content += route;
                        changed = true;
                    }
                }
                if (changed) writeUtf8File(speech, content);
            }
            File transformers = new File(stDir, "src/transformers.js");
            if (transformers.isFile()) {
                String tf = readUtf8File(transformers);
                if (tf != null && !tf.contains("TAVERN_HF_ENDPOINT")) {
                    String old = "function configureTransformers() {\n    // Limit the number of threads to 1 to avoid issues on Android\n    env.backends.onnx.wasm.numThreads = 1;";
                    String neu = "function configureTransformers() {\n    // Limit the number of threads to 1 to avoid issues on Android\n    env.backends.onnx.wasm.numThreads = 1;\n    // Tavern Launcher: 国内默认使用 HuggingFace 镜像（可用 TAVERN_HF_ENDPOINT 覆盖）\n    const hfEndpoint = process.env.TAVERN_HF_ENDPOINT || 'https://hf-mirror.com/';\n    if (hfEndpoint) env.remoteHost = hfEndpoint.endsWith('/') ? hfEndpoint : hfEndpoint + '/';";
                    if (tf.contains(old)) writeUtf8File(transformers, tf.replace(old, neu));
                }
            }
        } catch (Throwable t) {
            Log.w(TAG, "ensureStPatches failed: " + t.getMessage());
        }
    }

    private static String readUtf8File(File f) {
        try (FileInputStream in = new FileInputStream(f); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            return new String(out.toByteArray(), StandardCharsets.UTF_8);
        } catch (Throwable t) { return null; }
    }

    private static void writeUtf8File(File f, String content) {
        try {
            writeFileAtomic(f, content);
        } catch (IOException e) { Log.w(TAG, "writeUtf8File failed", e); }
    }

    private static String readAssetUtf8(Context ctx, String path) {
        try (InputStream in = ctx.getAssets().open(path); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            return new String(out.toByteArray(), StandardCharsets.UTF_8);
        } catch (Throwable t) { return null; }
    }

    private static void ensureConfig(Context ctx) throws IOException {
        File data = getDataDir();
        if (!data.exists() && !data.mkdirs()) throw new IOException("无法创建数据目录");
        File cfg = getConfigFile();
        if (!cfg.exists()) {
            String config = readAssetUtf8(ctx, "st_config.yaml");
            if (config == null || config.isEmpty()) throw new IOException("内置配置文件读取失败");
            writeFileAtomic(cfg, config);
        }
    }

    private static boolean localPortOccupied() {
        try (Socket socket = new Socket(Proxy.NO_PROXY)) {
            socket.connect(new InetSocketAddress("127.0.0.1", PORT), 400);
            return true;
        } catch (IOException ignored) {
            return false;
        }
    }

    private static boolean httpReady() {
        HttpURLConnection conn = null;
        try {
            // The version endpoint is small. A 200 from another app on this
            // port must not enable an external or embedded browser launch.
            URL url = new URL(getLocalUrl() + "version");
            conn = (HttpURLConnection) url.openConnection(Proxy.NO_PROXY);
            conn.setConnectTimeout(900);
            conn.setReadTimeout(1500);
            conn.setUseCaches(false);
            conn.setInstanceFollowRedirects(false);
            if (conn.getResponseCode() != 200) return false;
            try (InputStream input = conn.getInputStream()) {
                byte[] bytes = new byte[4096];
                int n;
                int length = 0;
                while (length < bytes.length && (n = input.read(bytes, length, bytes.length - length)) > 0) length += n;
                JSONObject version = new JSONObject(new String(bytes, 0, length, StandardCharsets.UTF_8));
                return version.optString("agent").startsWith("SillyTavern:");
            }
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
            starting = true;
            progressText = "正在准备 SillyTavern…";
            persistStatus();
        }

        try {
            if (localPortOccupied()) throw new IOException("本地端口 " + PORT + " 已被占用，请关闭占用该端口的程序后重试。");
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
                    persistStatus();
                }
                if (service != null) service.updateNotification("正在解压 SillyTavern 资源", "首次启动需要约 1–2 分钟，请保持应用在前台");
                extractTavern(ctx, service);
                synchronized (LOCK) {
                    extracting = false;
                    progressText = "正在准备本地配置…";
                    persistStatus();
                }
            }
            ensureConfig(ctx);
            StMobileCompatibility.apply(ctx, getStDir());
            // 启动 SillyTavern 前补齐语音插件服务端代理（ASR / Breeze 实时会话）与 HuggingFace 镜像，
            // 覆盖首次解压以及从旧版本升级、已有解压目录的用户
            try { ensureStPatches(ctx, getStDir()); } catch (Throwable t) { Log.w(TAG, "ST voice patches failed: " + t.getMessage()); }
            // 启动 SillyTavern 前同步 UI 美化主题（写入主题文件并把全部主题字段合并进 settings.json），
            // 确保已安装用户/首次启动也能生效
            try { UiThemeManager.ensureDefault(ctx); } catch (Throwable ignored) {}
        } catch (Throwable t) {
            Log.e(TAG, "prepare failed", t);
            synchronized (LOCK) {
                extracting = false;
                starting = false;
                running = false;
                ready = false;
                error = "准备 SillyTavern 资源失败：" + t.getMessage();
                persistStatus();
            }
            if (service != null) service.stopSelf();
            return;
        }

        final File stDir = getStDir();
        final File entryPoint = StMobileCompatibility.entryPoint(ctx, stDir);
        final File logFile = getLogFile();
        synchronized (LOCK) {
            starting = true;
            running = true;
            ready = false;
            progress = 0;
            progressText = "正在启动 SillyTavern，请稍候…";
            error = null;
            persistStatus();
        }
        if (service != null) service.updateNotification("正在启动 SillyTavern…", "正在载入本地服务，请稍候");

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
                        entryPoint.getAbsolutePath(),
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
                    persistStatus();
                }
            } catch (Throwable t) {
                Log.e(TAG, "node start error", t);
                synchronized (LOCK) {
                    running = false;
                    starting = false;
                    ready = false;
                    error = "启动 SillyTavern 失败：" + t.getMessage();
                    persistStatus();
                }
            } finally {
                // Node cannot be re-initialized in the same process.
                if (service != null) service.stopSelf();
            }
        }, "st-node", 32L * 1024L * 1024L);
        nodeThread.start();

        long deadline = android.os.SystemClock.elapsedRealtime() + 240_000L;
        while (android.os.SystemClock.elapsedRealtime() < deadline) {
            if (httpReady()) {
                synchronized (LOCK) {
                    if (error != null || !running) return;
                    ready = true;
                    starting = false;
                    running = true;
                    progress = 100;
                    progressText = "SillyTavern 已就绪";
                    error = null;
                    persistStatus();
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
                running = false;
                if (error == null) error = "启动 SillyTavern 超时（240 秒），请展开日志查看原因";
                persistStatus();
            }
        }
        if (service != null) service.stopSelf();
    }

    public static JSONObject configureApi(String baseUrl, String apiKey, String model) {
        JSONObject res = new JSONObject();
        try {
            if (filesDir == null) throw new IllegalStateException("尚未初始化");
            if (apiKey == null || apiKey.trim().isEmpty()) throw new IllegalArgumentException("请填写 API Key");
            String mdl = model == null || model.trim().isEmpty() ? "deepseek-tavern-v2-pro-ooc" : model.trim();
            PixelTavernManager.init(appContext);
            JSONObject provider = new JSONObject().put("name", "自备 API").put("format", "openai")
                    .put("baseUrl", baseUrl).put("apiKey", apiKey).put("model", mdl);
            return LauncherChat.withSettingsLock(() -> PixelTavernManager.writeChatConfig(provider));
        } catch (Exception e) {
            try { res.put("ok", false).put("error", e.getMessage()); } catch (Exception ignored) {}
            return res;
        }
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

    static void writeFileAtomic(File target, String content) throws IOException {
        File parent = target.getParentFile();
        if (parent == null || (!parent.isDirectory() && !parent.mkdirs() && !parent.isDirectory())) {
            throw new IOException("无法创建目录: " + parent);
        }
        // Both readers and writers run across processes. Android internal
        // storage supports replacement by rename within the same directory.
        File tmp = File.createTempFile(target.getName(), ".mobile.tmp", parent);
        try {
            try (FileOutputStream fos = new FileOutputStream(tmp)) {
                fos.write(content.getBytes(StandardCharsets.UTF_8));
                fos.getFD().sync();
            }
            if (!tmp.renameTo(target)) throw new IOException("无法原子替换 " + target.getName());
        } finally {
            if (tmp.exists()) tmp.delete();
        }
    }
}
