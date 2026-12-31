package com.tavern.launcher.mobile;

import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.net.Uri;
import android.os.Build;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Locale;

/** 手机端应用内更新：检测版本、自动下载 APK、校验 SHA256 并拉起系统安装界面 */
public final class AppUpdateManager {
    public static final String[] MANIFEST_URLS = new String[]{
            "https://launch.deepseektavern.com/update.json",
            "https://launch.glmcoding.site/update.json",
            "https://raw.githubusercontent.com/leigegehaha01/sillytavernlauncher/main/update.json"
    };
    private static volatile String phase = "";
    private static volatile String version = "";
    private static volatile long downloaded = 0;
    private static volatile long total = 0;
    private static volatile String error = "";

    private AppUpdateManager() {}

    public static JSONObject getProgress() {
        JSONObject o = new JSONObject();
        try {
            o.put("ok", true);
            o.put("phase", phase);
            o.put("version", version);
            o.put("downloaded", downloaded);
            o.put("total", total);
            o.put("error", error);
        } catch (Exception ignored) {}
        return o;
    }

    private static String currentVersion(Context ctx) {
        try {
            PackageInfo pi = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0);
            return pi.versionName == null ? "0.0.0" : pi.versionName;
        } catch (Exception e) {
            return "0.0.0";
        }
    }

    private static int compareVersions(String a, String b) {
        String[] pa = a.replaceAll("^[vV]", "").split("[^0-9]+");
        String[] pb = b.replaceAll("^[vV]", "").split("[^0-9]+");
        for (int i = 0; i < 4; i++) {
            int x = 0, y = 0;
            try { if (i < pa.length && !pa[i].isEmpty()) x = Integer.parseInt(pa[i]); } catch (Exception ignored) {}
            try { if (i < pb.length && !pb[i].isEmpty()) y = Integer.parseInt(pb[i]); } catch (Exception ignored) {}
            if (x != y) return x > y ? 1 : -1;
        }
        return 0;
    }

    private static String readText(String urlStr, int timeoutSec) throws IOException {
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
                conn.setRequestProperty("Cache-Control", "no-cache");
                int code = conn.getResponseCode();
                if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
                    String loc = conn.getHeaderField("Location");
                    conn.disconnect(); conn = null;
                    if (loc == null || loc.isEmpty()) throw new IOException("empty redirect");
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
            throw new IOException("too many redirects");
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private static JSONObject fetchManifest() throws Exception {
        String lastErr = "无法获取更新信息";
        for (String u : MANIFEST_URLS) {
            try {
                String txt = readText(u + (u.contains("?") ? "&" : "?") + "t=" + System.currentTimeMillis(), 15);
                JSONObject m = new JSONObject(txt);
                if (m.has("version") && m.has("platforms")) return m;
            } catch (Exception e) {
                lastErr = e.getMessage() == null ? e.toString() : e.getMessage();
            }
        }
        throw new IOException(lastErr);
    }

    public static JSONObject checkUpdate(Context ctx) {
        JSONObject res = new JSONObject();
        try {
            String cur = currentVersion(ctx);
            JSONObject manifest = fetchManifest();
            String latest = manifest.optString("version", "");
            JSONObject platforms = manifest.optJSONObject("platforms");
            JSONObject android = platforms == null ? null : platforms.optJSONObject("android");
            if (latest.isEmpty() || android == null) throw new IOException("更新清单缺少 Android 版本信息");
            String dl = android.optString("url", "");
            String gh = android.optString("githubUrl", dl);
            boolean has = compareVersions(latest, cur) > 0;
            res.put("ok", true);
            res.put("hasUpdate", has);
            res.put("currentVersion", cur);
            res.put("latestVersion", latest);
            res.put("notes", manifest.optString("notes", ""));
            res.put("releasedAt", manifest.optString("releasedAt", ""));
            res.put("websiteUrl", manifest.optString("websiteUrl", "https://launch.deepseektavern.com/download.html"));
            res.put("releasePage", manifest.optString("releasePage", ""));
            res.put("downloadUrl", dl);
            res.put("githubUrl", gh);
            res.put("size", android.optLong("size", 0));
            res.put("sha256", android.optString("sha256", ""));
            res.put("fileName", android.optString("fileName", "Tavern-Deepseek-" + latest + "-android-arm64.apk"));
        } catch (Throwable t) {
            try { res.put("ok", false); res.put("error", t.getMessage() == null ? t.toString() : t.getMessage()); } catch (Exception ignored) {}
        }
        return res;
    }

    private static File downloadOne(String urlStr, File dest, long expectSize) throws Exception {
        HttpURLConnection conn = null;
        String current = urlStr;
        for (int redirect = 0; redirect < 6; redirect++) {
            URL url = new URL(current);
            conn = (HttpURLConnection) url.openConnection();
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(20000);
            conn.setReadTimeout(60000);
            conn.setRequestProperty("User-Agent", "TavernLauncherMobile/" + BuildConfig.VERSION_NAME);
            conn.setRequestProperty("Accept", "application/vnd.android.package-archive, application/octet-stream, */*");
            int code = conn.getResponseCode();
            if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
                String loc = conn.getHeaderField("Location");
                conn.disconnect(); conn = null;
                if (loc == null || loc.isEmpty()) throw new IOException("下载重定向地址为空");
                current = new URL(new URL(current), loc).toString();
                continue;
            }
            if (code < 200 || code >= 300) throw new IOException("HTTP " + code);
            long len = conn.getContentLengthLong();
            total = len > 0 ? len : expectSize;
            try (InputStream in = conn.getInputStream(); FileOutputStream fos = new FileOutputStream(dest)) {
                byte[] buf = new byte[64 * 1024]; int n; long sum = 0; long last = 0;
                while ((n = in.read(buf)) > 0) {
                    fos.write(buf, 0, n);
                    sum += n;
                    downloaded = sum;
                    long now = System.currentTimeMillis();
                    if (now - last > 300) { last = now; phase = "downloading"; }
                }
                fos.getFD().sync();
            }
            conn.disconnect(); conn = null;
            if (dest.length() < 1024 * 100) throw new IOException("更新包下载不完整");
            return dest;
        }
        if (conn != null) conn.disconnect();
        throw new IOException("下载重定向次数过多");
    }

    private static String sha256(File f) throws Exception {
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        try (InputStream in = new FileInputStream(f)) {
            byte[] buf = new byte[64 * 1024]; int n;
            while ((n = in.read(buf)) > 0) md.update(buf, 0, n);
        }
        StringBuilder sb = new StringBuilder();
        for (byte b : md.digest()) sb.append(String.format(Locale.US, "%02x", b));
        return sb.toString();
    }

    public static JSONObject downloadAndInstall(Context ctx, JSONObject p) {
        JSONObject res = new JSONObject();
        String ver = p.optString("latestVersion", p.optString("version", ""));
        version = ver;
        phase = "starting";
        downloaded = 0;
        total = p.optLong("size", 0);
        error = "";
        File dest = null;
        try {
            String primary = p.optString("downloadUrl", "");
            String github = p.optString("githubUrl", "");
            String sha = p.optString("sha256", "").toLowerCase(Locale.US);
            if (!sha.matches("[0-9a-f]{64}")) throw new IOException("更新清单缺少有效 SHA256，请刷新后重试");
            String fileName = p.optString("fileName", "Tavern-Deepseek-" + ver + "-android-arm64.apk");
            fileName = fileName.replaceAll("[^A-Za-z0-9._-]", "_");
            if (fileName.isEmpty() || !fileName.endsWith(".apk")) fileName = "Tavern-Deepseek-" + ver + "-android-arm64.apk";
            File dir = UpdateFileProvider.updateDir(ctx);
            dest = new File(dir, fileName);
            // 已下载过且校验通过则直接安装
            boolean already = dest.isFile() && dest.length() > 1024 * 100;
            if (already && !sha.isEmpty()) {
                try { if (!sha256(dest).equalsIgnoreCase(sha)) already = false; } catch (Exception e) { already = false; }
            }
            if (!already) {
                Exception last = null;
                java.util.List<String> cands = new java.util.ArrayList<>();
                if (primary != null && !primary.isEmpty()) cands.add(primary);
                if (github != null && !github.isEmpty()) {
                    cands.add(github);
                    if (github.startsWith("https://github.com/")) {
                        cands.add("https://gh-proxy.com/" + github);
                        cands.add("https://ghproxy.net/" + github);
                    }
                }
                if (cands.isEmpty()) throw new IOException("更新清单缺少下载地址");
                for (String u : cands) {
                    try {
                        phase = "downloading";
                        downloaded = 0;
                        total = p.optLong("size", 0);
                        //noinspection ResultOfMethodCallIgnored
                        if (dest.exists()) dest.delete();
                        downloadOne(u, dest, p.optLong("size", 0));
                        phase = "verifying";
                        if (!sha256(dest).equalsIgnoreCase(sha)) {
                            if (!dest.delete()) dest.deleteOnExit();
                            throw new IOException("安装包 SHA256 校验失败，正在尝试下一下载源");
                        }
                        error = "";
                        last = null;
                        break;
                    } catch (Exception e) {
                        last = e;
                        error = e.getMessage() == null ? e.toString() : e.getMessage();
                    }
                }
                if (last != null) throw last;
            }
            if (dest == null || !dest.isFile()) throw new IOException("未能下载可用的安装包");
            phase = "installing";
            installApk(ctx, dest);
            phase = "done";
            res.put("ok", true);
            res.put("path", dest.getAbsolutePath());
            res.put("message", "更新包已下载并校验，正在打开系统安装界面…");
        } catch (Throwable t) {
            phase = "error";
            error = t.getMessage() == null ? t.toString() : t.getMessage();
            try { res.put("ok", false); res.put("error", error); } catch (Exception ignored) {}
        }
        return res;
    }

    private static void installApk(Context ctx, File apk) throws Exception {
        Uri uri = UpdateFileProvider.uriFor(ctx, apk);
        Intent i = new Intent(Intent.ACTION_VIEW);
        i.setDataAndType(uri, "application/vnd.android.package-archive");
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION);
        ctx.startActivity(i);
    }
}
