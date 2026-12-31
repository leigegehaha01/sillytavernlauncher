package com.tavern.launcher.mobile;

import android.content.Context;
import android.os.Environment;
import android.util.Base64;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.zip.CRC32;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/**
 * 移动端像素酒馆能力：账号登录 / 角色卡集市 / 角色卡导入 / 多 API 供应商。
 * 全部网络与文件逻辑在 Android 原生侧完成，前端只通过 JS Bridge 调用。
 */
public final class PixelTavernManager {
    private static final String TAG = "PixelTavern";
    public static final String CHAT_BASE = "https://chat.xstavern.com";
    public static final String TAVERN_BASE = "https://deepseektavern.com";
    /** 下载 / 导入角色卡前要求像素酒馆账户余额必须大于该值（元 / balance_usd 单位） */
    public static final double MIN_MARKET_BALANCE = 3.0;

    private static String balanceLowError(double balance, double required) {
        return String.format(Locale.US, "BALANCE_LOW|%.2f|%.2f", balance, required);
    }

    /** 刷新登录会话并校验余额必须大于 3 元；余额不足返回 BALANCE_LOW|余额|要求值 */
    private static double ensureMarketBalance() throws Exception {
        JSONObject s = loadSession();
        if (s == null || s.optString("chatCookie", "").isEmpty()) {
            throw new IOException("请先登录像素酒馆账号后再下载或导入角色卡（登录入口：API → 像素酒馆账号）");
        }
        Map<String, String> h = headers("Cookie", s.optString("chatCookie", ""), "Accept", "application/json", "Referer", CHAT_BASE + "/", "Origin", CHAT_BASE);
        Resp r = http("GET", CHAT_BASE + "/api/session", h, null, 12, 2);
        JSONObject j = r.json();
        if (r.status == 401 || r.status == 403 || r.status < 200 || r.status >= 300 || !j.optBoolean("success")) {
            throw new IOException("像素酒馆登录状态已失效，请重新登录像素酒馆账号后再下载或导入角色卡");
        }
        JSONObject u = j.optJSONObject("user");
        double balance = s.optDouble("balanceUsd", 0);
        if (u != null && u.has("balance_usd")) {
            balance = u.optDouble("balance_usd", balance);
            s.put("balanceUsd", balance);
            saveSession(s);
        }
        if (balance <= MIN_MARKET_BALANCE) {
            throw new IOException(balanceLowError(balance, MIN_MARKET_BALANCE));
        }
        return balance;
    }
    private static final String UA = "TavernLauncherMobile/" + BuildConfig.VERSION_NAME;
    private static final int MAX_IMAGE_CACHE = 80;

    private static Context appContext;
    private static File filesDir;
    private static final LinkedHashMap<String, String> IMAGE_CACHE = new LinkedHashMap<String, String>(32, 0.75f, true) {
        @Override
        protected boolean removeEldestEntry(Map.Entry<String, String> eldest) {
            return size() > MAX_IMAGE_CACHE;
        }
    };

    private PixelTavernManager() {}

    public static void init(Context ctx) {
        if (appContext == null) {
            appContext = ctx.getApplicationContext();
            filesDir = appContext.getFilesDir();
        }
    }

    private static File dataDir() { return TavernManager.getDataDir(); }
    private static File userDir() { return new File(dataDir(), "default-user"); }
    private static File sessionFile() { return new File(filesDir, "pt_session.json"); }
    private static File providersFile() { return new File(filesDir, "providers.json"); }
    private static File importedFile() { return new File(filesDir, "market_imported.json"); }

    // ───────────────────────── HTTP helpers ─────────────────────────

    static class Resp {
        int status;
        Map<String, List<String>> headers = new LinkedHashMap<>();
        byte[] body = new byte[0];
        String contentType = "";
        String text() { return new String(body, StandardCharsets.UTF_8); }
        JSONObject json() {
            try { return new JSONObject(text()); } catch (Exception e) { return new JSONObject(); }
        }
        List<String> headerValues(String name) {
            List<String> out = new ArrayList<>();
            for (Map.Entry<String, List<String>> e : headers.entrySet()) {
                if (e.getKey() != null && e.getKey().equalsIgnoreCase(name) && e.getValue() != null) out.addAll(e.getValue());
            }
            return out;
        }
        String firstHeader(String name) {
            List<String> v = headerValues(name);
            return v.isEmpty() ? "" : v.get(0);
        }
    }

    private static Resp httpOnce(String method, String urlStr, Map<String, String> headers, byte[] body, int timeoutSec) throws IOException {
        HttpURLConnection conn = null;
        try {
            URL url = new URL(urlStr);
            conn = (HttpURLConnection) url.openConnection();
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(Math.min(20, timeoutSec) * 1000);
            conn.setReadTimeout(timeoutSec * 1000);
            conn.setRequestMethod(method);
            conn.setRequestProperty("User-Agent", UA);
            conn.setRequestProperty("Accept-Encoding", "identity");
            if (headers != null) {
                for (Map.Entry<String, String> e : headers.entrySet()) {
                    if (e.getValue() != null) conn.setRequestProperty(e.getKey(), e.getValue());
                }
            }
            if (body != null && !method.equals("GET") && !method.equals("HEAD")) {
                conn.setDoOutput(true);
                if (!(headers != null && headers.containsKey("Content-Type"))) {
                    conn.setRequestProperty("Content-Type", "application/json; charset=utf-8");
                }
                try (OutputStream os = conn.getOutputStream()) {
                    os.write(body);
                }
            }
            Resp r = new Resp();
            r.status = conn.getResponseCode();
            r.headers.putAll(conn.getHeaderFields());
            r.contentType = conn.getContentType() == null ? "" : conn.getContentType();
            InputStream is = r.status >= 200 && r.status < 400 ? conn.getInputStream() : conn.getErrorStream();
            if (is != null) {
                try (InputStream in = is; ByteArrayOutputStream bos = new ByteArrayOutputStream()) {
                    byte[] buf = new byte[16384];
                    int n;
                    while ((n = in.read(buf)) > 0) bos.write(buf, 0, n);
                    r.body = bos.toByteArray();
                } catch (IOException ignored) {}
            }
            return r;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private static Resp http(String method, String urlStr, Map<String, String> headers, byte[] body, int timeoutSec, int maxRedirects) throws IOException {
        String current = urlStr;
        String currentMethod = method;
        byte[] currentBody = body;
        for (int i = 0; i <= maxRedirects; i++) {
            Resp r = httpOnce(currentMethod, current, headers, currentBody, timeoutSec);
            if (r.status == 301 || r.status == 302 || r.status == 303 || r.status == 307 || r.status == 308) {
                String loc = r.firstHeader("Location");
                if (!loc.isEmpty()) {
                    current = new URL(new URL(current), loc).toString();
                    if (r.status == 303) { currentMethod = "GET"; currentBody = null; }
                    continue;
                }
            }
            return r;
        }
        throw new IOException("重定向次数过多");
    }

    private static Map<String, String> headers(String... kv) {
        Map<String, String> h = new LinkedHashMap<>();
        for (int i = 0; i + 1 < kv.length; i += 2) h.put(kv[i], kv[i + 1]);
        return h;
    }

    private static String urlEncode(String s) {
        try { return URLEncoder.encode(s == null ? "" : s, "UTF-8").replace("+", "%20"); }
        catch (Exception e) { return s == null ? "" : s; }
    }

    private static String cookieValue(List<String> setCookies, String prefix) {
        for (String sc : setCookies) {
            for (String part : sc.split(";")) {
                String p = part.trim();
                if (p.startsWith(prefix)) return p;
            }
        }
        return "";
    }

    // ───────────────────────── Session ─────────────────────────

    static JSONObject loadSession() {
        try {
            if (!sessionFile().exists()) return null;
            String txt = readFile(sessionFile());
            JSONObject o = new JSONObject(txt);
            return o.optString("chatCookie", "").isEmpty() ? null : o;
        } catch (Exception e) { return null; }
    }

    static void saveSession(JSONObject s) throws Exception {
        writePrivate(sessionFile(), s.toString(2));
    }

    static String maskKey(String key) {
        if (key == null || key.isEmpty()) return "";
        if (key.length() <= 10) return "****";
        return key.substring(0, 4) + "****" + key.substring(key.length() - 4);
    }

    private static JSONObject buildAccountInfo(JSONObject session) throws Exception {
        JSONObject providers = loadProviders();
        JSONArray arr = providers.optJSONArray("providers");
        String key = "";
        if (arr != null) {
            for (int i = 0; i < arr.length(); i++) {
                JSONObject p = arr.optJSONObject(i);
                if (p == null) continue;
                if ("deepseek_tavern".equals(p.optString("id"))) {
                    key = p.optString("apiKey", "");
                    break;
                }
            }
        }
        JSONObject info = new JSONObject();
        boolean hasSession = session != null;
        if (hasSession && !session.optBoolean("launcherKeyReady", true)) key = "";
        info.put("logged_in", hasSession);
        info.put("username", hasSession ? session.optString("username", "") : "");
        info.put("display_name", hasSession ? session.optString("displayName", "") : "");
        info.put("balance_usd", hasSession ? session.optDouble("balanceUsd", 0) : 0);
        info.put("expires_at", hasSession ? session.optLong("expiresAt", 0) : 0);
        info.put("has_api_key", !key.isEmpty() && !key.contains("*"));
        info.put("api_key_masked", maskKey(key));
        return info;
    }

    public static JSONObject sessionStatus() {
        try {
            JSONObject s = loadSession();
            if (s != null) {
                String cookie = s.optString("chatCookie", "");
                if (!cookie.isEmpty()) {
                    try {
                        Resp r = http("GET", CHAT_BASE + "/api/session", headers("Cookie", cookie, "Accept", "application/json"), null, 10, 3);
                        JSONObject j = r.json();
                        if (r.status >= 200 && r.status < 300 && j.optBoolean("success")) {
                            JSONObject u = j.optJSONObject("user");
                            if (u != null && u.has("balance_usd")) {
                                s.put("balanceUsd", u.optDouble("balance_usd", s.optDouble("balanceUsd", 0)));
                                JSONObject current = loadSession();
                                if (current == null || !cookie.equals(current.optString("chatCookie"))) return buildAccountInfo(current);
                                saveSession(s);
                            }
                            return buildAccountInfo(s);
                        }
                    } catch (Exception e) {
                        Log.w(TAG, "session validate failed: " + e.getMessage());
                    }
                }
            }
            return buildAccountInfo(null);
        } catch (Exception e) {
            try { return buildAccountInfo(null); } catch (Exception ignored) { return new JSONObject(); }
        }
    }

    public static JSONObject logout() throws Exception {
        //noinspection ResultOfMethodCallIgnored
        sessionFile().delete();
        return new JSONObject().put("ok", true);
    }

    // ───────────────────────── Login ─────────────────────────

    private static String extractChatCookie(Resp r) {
        List<String> sc = r.headerValues("Set-Cookie");
        String c = cookieValue(sc, "__Host-pt_session=");
        if (c.isEmpty()) c = cookieValue(sc, "pt_session=");
        if (c.isEmpty() && !sc.isEmpty()) {
            String first = sc.get(0).split(";")[0].trim();
            if (first.contains("=")) c = first;
        }
        return c;
    }

    private static String extractNamedCookie(Resp r, String name) {
        List<String> sc = r.headerValues("Set-Cookie");
        String c = cookieValue(sc, name + "=");
        if (c.isEmpty()) c = cookieValue(sc, "__Host-" + name + "=");
        if (c.startsWith("__Host-" + name + "=")) c = c.substring("__Host-".length());
        return c;
    }

    private static void findOrCreateTavernKey(JSONObject s, JSONObject resultHolder) throws Exception {
        String dsSession = s.optString("tavernSession", "");
        String uid = s.optString("tavernUid", "");
        if (dsSession.isEmpty() || uid.isEmpty()) throw new IOException("未取得酒馆专属大模型登录会话");
        String cookieHeader = "session=" + dsSession;
        Map<String, String> h = headers("Cookie", cookieHeader, "New-Api-User", uid, "Accept", "application/json");

        JSONArray tokens = listTokens(h);
        String targetId = findTokenId(tokens);
        if (targetId.isEmpty()) {
            JSONObject createBody = new JSONObject()
                    .put("name", "launch-tavern-chat")
                    .put("remain_quota", 0)
                    .put("unlimited_quota", true)
                    .put("expired_time", -1);
            Map<String, String> ch = new LinkedHashMap<>(h);
            ch.put("Content-Type", "application/json");
            Resp cr = http("POST", TAVERN_BASE + "/api/token/", ch, createBody.toString().getBytes(StandardCharsets.UTF_8), 25, 2);
            JSONObject cj = cr.json();
            if (!cj.optBoolean("success")) {
                JSONObject fallbackBody = new JSONObject()
                        .put("name", "launch-tavern-chat")
                        .put("remain_quota", 0)
                        .put("expired_time", -1);
                Resp fr = http("POST", TAVERN_BASE + "/api/token/", ch, fallbackBody.toString().getBytes(StandardCharsets.UTF_8), 25, 2);
                JSONObject fj = fr.json();
                if (!fj.optBoolean("success")) {
                    throw new IOException(fj.optString("message", cj.optString("message", "创建启动器令牌失败")));
                }
            }
            tokens = listTokens(h);
            targetId = findTokenId(tokens);
            if (targetId.isEmpty()) throw new IOException("无法在令牌列表中找到新建的 launch-tavern-chat");
        }

        String key = "";
        try {
            Map<String, String> kh = new LinkedHashMap<>(h);
            kh.put("Content-Type", "application/json");
            Resp kr = http("POST", TAVERN_BASE + "/api/token/" + urlEncode(targetId) + "/key", kh, "{}".getBytes(StandardCharsets.UTF_8), 25, 2);
            JSONObject kj = kr.json();
            if (kj.optBoolean("success")) {
                JSONObject data = kj.optJSONObject("data");
                if (data != null) key = data.optString("key", "");
            }
        } catch (Exception ignored) {}
        if (key.isEmpty()) {
            for (int i = 0; i < tokens.length(); i++) {
                JSONObject it = tokens.optJSONObject(i);
                if (it == null) continue;
                if (String.valueOf(it.opt("id")).equals(targetId)) {
                    String k = it.optString("key", "");
                    if (!k.isEmpty() && !k.contains("*") && k.length() >= 16) { key = k; break; }
                }
            }
        }
        if (key.isEmpty() || key.contains("*")) throw new IOException("获取 launch-tavern-chat 完整密钥失败");
        if (!key.startsWith("sk-")) key = "sk-" + key;
        resultHolder.put("apiKey", key);
    }

    private static JSONArray listTokens(Map<String, String> h) throws Exception {
        Resp r = http("GET", TAVERN_BASE + "/api/token/?p=1&size=100", h, null, 25, 2);
        JSONObject j = r.json();
        if (!j.optBoolean("success")) throw new IOException("获取令牌列表失败");
        Object data = j.opt("data");
        JSONArray items = new JSONArray();
        if (data instanceof JSONObject) {
            Object its = ((JSONObject) data).opt("items");
            if (its instanceof JSONArray) return (JSONArray) its;
            if (its instanceof JSONObject) {
                // unusual; ignore
            }
        } else if (data instanceof JSONArray) {
            return (JSONArray) data;
        }
        return items;
    }

    private static String findTokenId(JSONArray tokens) {
        for (int i = 0; i < tokens.length(); i++) {
            JSONObject it = tokens.optJSONObject(i);
            if (it == null) continue;
            if ("launch-tavern-chat".equals(it.optString("name")) && it.optInt("status", 1) == 1) {
                return String.valueOf(it.opt("id"));
            }
        }
        return "";
    }

    public static JSONObject login(String username, String password) throws Exception {
        if (username == null || username.trim().isEmpty() || password == null || password.isEmpty()) {
            throw new IllegalArgumentException("请输入像素酒馆账号和密码");
        }
        String user = username.trim();
        // ① 像素酒馆网页端登录
        JSONObject loginBody = new JSONObject().put("username", user).put("password", password);
        Resp cr = http("POST", CHAT_BASE + "/api/auth.php?action=login", headers("Content-Type", "application/json", "Accept", "application/json"), loginBody.toString().getBytes(StandardCharsets.UTF_8), 25, 2);
        JSONObject cj = cr.json();
        if (!(cr.status >= 200 && cr.status < 300 && cj.optBoolean("success"))) {
            String msg = cj.optString("message", "");
            if (msg.isEmpty()) msg = "像素酒馆账号或密码错误";
            throw new IOException(msg);
        }
        String chatCookie = extractChatCookie(cr);
        JSONObject u = cj.optJSONObject("user");
        String displayName = u == null ? user : u.optString("display_name", user);
        if (displayName.isEmpty()) displayName = user;
        double balance = u == null ? 0 : u.optDouble("balance_usd", 0);
        long expiresAt = cj.optLong("expiresAt", 0);

        JSONObject s = new JSONObject();
        s.put("chatCookie", chatCookie);
        s.put("username", user);
        s.put("displayName", displayName);
        s.put("balanceUsd", balance);
        s.put("expiresAt", expiresAt);

        if (chatCookie.isEmpty()) throw new IOException("像素酒馆未返回登录会话，请重新登录");
        s.put("launcherKeyReady", false);
        String note = "";
        // ② 同账号登录酒馆专属大模型并获取/创建 launch-tavern-chat 密钥
        try {
            JSONObject dlBody = new JSONObject().put("username", user).put("password", password);
            Resp dr = http("POST", TAVERN_BASE + "/api/user/login", headers("Content-Type", "application/json", "Accept", "application/json"), dlBody.toString().getBytes(StandardCharsets.UTF_8), 25, 2);
            JSONObject dj = dr.json();
            if (!dj.optBoolean("success")) throw new IOException(dj.optString("message", "酒馆专属大模型登录失败"));
            String dsCookie = extractNamedCookie(dr, "session");
            if (dsCookie.startsWith("session=")) dsCookie = dsCookie.substring("session=".length());
            JSONObject ddata = dj.optJSONObject("data");
            String uid = "";
            if (ddata != null) {
                Object idv = ddata.opt("id");
                uid = idv == null ? "" : String.valueOf(idv);
            }
            s.put("tavernSession", dsCookie);
            s.put("tavernUid", uid);
            JSONObject holder = new JSONObject();
            findOrCreateTavernKey(s, holder);
            String key = holder.optString("apiKey", "");
            if (!key.isEmpty()) {
                upsertTavernProvider(key, "deepseek-tavern-v2-pro-ooc");
                s.put("launcherKeyReady", true);
                note = "已自动获取 launch-tavern-chat 密钥并保存到「酒馆专属大模型」供应商";
            }
        } catch (Exception e) {
            note = "像素酒馆已登录，但酒馆专属大模型密钥获取失败：" + e.getMessage();
        }
        saveSession(s);
        JSONObject res = new JSONObject();
        res.put("ok", true);
        res.put("account", buildAccountInfo(s));
        res.put("message", note);
        return res;
    }

    // ───────────────────────── Providers ─────────────────────────

    private static JSONObject newProvider(String id, String name, String format, String baseUrl, String apiKey, String model) throws Exception {
        return new JSONObject()
                .put("id", id)
                .put("name", name)
                .put("format", format)
                .put("baseUrl", baseUrl)
                .put("apiKey", apiKey)
                .put("model", model)
                .put("enabled", true)
                .put("isDefault", false);
    }

    static JSONObject loadProviders() {
        try {
            if (providersFile().exists()) {
                JSONObject o = new JSONObject(readFile(providersFile()));
                if (o.optJSONArray("providers") != null) {
                    normalizeProviders(o);
                    return o;
                }
            }
        } catch (Exception ignored) {}
        JSONObject store = new JSONObject();
        try {
            JSONArray arr = new JSONArray();
            JSONObject p = newProvider("deepseek_tavern", "酒馆专属大模型", "openai", TAVERN_BASE + "/v1", "", "deepseek-tavern-v2-pro-ooc");
            p.put("isDefault", true);
            arr.put(p);
            store.put("providers", arr);
            store.put("activeId", "deepseek_tavern");
        } catch (Exception ignored) {}
        return store;
    }

    private static void normalizeProviders(JSONObject store) throws Exception {
        JSONArray arr = store.optJSONArray("providers");
        if (arr == null) { arr = new JSONArray(); store.put("providers", arr); }
        boolean hasTavern = false;
        for (int i = 0; i < arr.length(); i++) {
            JSONObject p = arr.optJSONObject(i);
            if (p == null) continue;
            if ("deepseek_tavern".equals(p.optString("id"))) hasTavern = true;
            if (p.optString("format").isEmpty()) p.put("format", "openai");
            if (p.optString("baseUrl").isEmpty() && "deepseek_tavern".equals(p.optString("id"))) p.put("baseUrl", TAVERN_BASE + "/v1");
            if (p.optString("model").isEmpty() && "deepseek_tavern".equals(p.optString("id"))) p.put("model", "deepseek-tavern-v2-pro-ooc");
            if (!p.has("enabled")) p.put("enabled", true);
            if (!p.has("isDefault")) p.put("isDefault", "deepseek_tavern".equals(p.optString("id")));
        }
        if (!hasTavern) {
            JSONObject p = newProvider("deepseek_tavern", "酒馆专属大模型", "openai", TAVERN_BASE + "/v1", "", "deepseek-tavern-v2-pro-ooc");
            p.put("isDefault", true);
            JSONArray na = new JSONArray();
            na.put(p);
            for (int i = 0; i < arr.length(); i++) na.put(arr.get(i));
            store.put("providers", na);
        }
        if (store.optString("activeId").isEmpty()) store.put("activeId", "deepseek_tavern");
    }

    static void saveProvidersStore(JSONObject store) throws Exception {
        writePrivate(providersFile(), store.toString(2));
    }

    private static JSONObject findProvider(JSONObject store, String id) {
        JSONArray arr = store.optJSONArray("providers");
        if (arr == null) return null;
        for (int i = 0; i < arr.length(); i++) {
            JSONObject p = arr.optJSONObject(i);
            if (p != null && id.equals(p.optString("id"))) return p;
        }
        return null;
    }

    static void ensureVoiceKey(File userDir) throws Exception {
        File file = new File(userDir, "secrets.json");
        if (!file.isFile()) return;
        JSONObject s = loadSession(), provider = findProvider(loadProviders(), "deepseek_tavern");
        if ((s != null && !s.optBoolean("launcherKeyReady", true)) || provider == null ||
                !(TAVERN_BASE + "/v1").equals(provider.optString("baseUrl"))) return;
        String key = provider.optString("apiKey").trim();
        if (key.isEmpty() || key.contains("*")) return;
        JSONObject secrets = new JSONObject(readFile(file));
        if (secrets.has("api_key_tavern_launcher")) return;
        ensureSecret(secrets, "api_key_tavern_launcher", key);
        writePrivate(file, secrets.toString(2));
    }

    private static void upsertTavernProvider(String apiKey, String preferredModel) throws Exception {
        JSONObject store = loadProviders();
        JSONArray arr = store.optJSONArray("providers");
        JSONObject p = findProvider(store, "deepseek_tavern");
        if (p != null) {
            p.put("apiKey", apiKey);
            p.put("baseUrl", TAVERN_BASE + "/v1");
            p.put("format", "openai");
            if (p.optString("model").isEmpty()) p.put("model", preferredModel);
            p.put("enabled", true);
            p.put("isDefault", true);
        } else {
            p = newProvider("deepseek_tavern", "酒馆专属大模型", "openai", TAVERN_BASE + "/v1", apiKey, preferredModel);
            p.put("isDefault", true);
            arr.put(p);
        }
        if (store.optString("activeId").isEmpty()) store.put("activeId", "deepseek_tavern");
        saveProvidersStore(store);
    }

    public static JSONObject listProviders() throws Exception {
        return loadProviders();
    }

    public static JSONObject saveProvider(JSONObject provider) throws Exception {
        JSONObject store = loadProviders();
        JSONArray arr = store.optJSONArray("providers");
        String id = provider.optString("id", "").trim();
        String name = provider.optString("name", "").trim();
        String format = provider.optString("format", "openai").trim();
        String baseUrl = provider.optString("baseUrl", "").trim();
        String apiKey = provider.optString("apiKey", "").trim();
        String model = provider.optString("model", "").trim();
        if (name.isEmpty()) throw new IllegalArgumentException("请填写供应商名称");
        if (baseUrl.isEmpty()) throw new IllegalArgumentException("请填写 API 地址（Base URL）");
        if (model.isEmpty()) throw new IllegalArgumentException("请填写模型名称");
        if (!"openai".equals(format) && !"responses".equals(format) && !"anthropic".equals(format) && !"google".equals(format)) format = "openai";
        while (baseUrl.endsWith("/")) baseUrl = baseUrl.substring(0, baseUrl.length() - 1);
        if (id.isEmpty()) id = "p_" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
        JSONObject existing = findProvider(store, id);
        if (existing != null) {
            if (apiKey.isEmpty() && id.equals("deepseek_tavern")) apiKey = existing.optString("apiKey", "");
            if (apiKey.isEmpty() && provider.optBoolean("keepKey", false)) apiKey = existing.optString("apiKey", "");
            existing.put("name", name);
            existing.put("format", format);
            existing.put("baseUrl", baseUrl);
            existing.put("apiKey", apiKey);
            existing.put("model", model);
            existing.put("enabled", true);
            if (!existing.has("isDefault")) existing.put("isDefault", id.equals("deepseek_tavern"));
        } else {
            JSONObject np = newProvider(id, name, format, baseUrl, apiKey, model);
            np.put("isDefault", id.equals("deepseek_tavern"));
            arr.put(np);
        }
        if (store.optString("activeId").isEmpty()) store.put("activeId", id);
        saveProvidersStore(store);
        return new JSONObject().put("ok", true).put("id", id).put("store", store);
    }

    public static JSONObject deleteProvider(String id) throws Exception {
        if ("deepseek_tavern".equals(id)) throw new IllegalArgumentException("默认的酒馆专属大模型供应商不能删除");
        JSONObject store = loadProviders();
        JSONArray arr = store.optJSONArray("providers");
        JSONArray na = new JSONArray();
        for (int i = 0; i < arr.length(); i++) {
            JSONObject p = arr.optJSONObject(i);
            if (p != null && !id.equals(p.optString("id"))) na.put(p);
        }
        store.put("providers", na);
        if (id.equals(store.optString("activeId"))) {
            String firstId = "";
            for (int i = 0; i < na.length(); i++) {
                JSONObject p = na.optJSONObject(i);
                if (p != null) { firstId = p.optString("id"); break; }
            }
            store.put("activeId", firstId);
        }
        saveProvidersStore(store);
        return new JSONObject().put("ok", true).put("store", store);
    }

    public static JSONObject setActiveProvider(String id) throws Exception {
        JSONObject store = loadProviders();
        if (findProvider(store, id) == null) throw new IllegalArgumentException("未找到该 API 供应商");
        store.put("activeId", id);
        saveProvidersStore(store);
        return new JSONObject().put("ok", true).put("store", store);
    }

    private static JSONObject resolveProvider(JSONObject payload) throws Exception {
        if (payload == null) throw new IllegalArgumentException("缺少供应商信息");
        String id = payload.optString("id", "");
        JSONObject store = loadProviders();
        if (!id.isEmpty()) {
            JSONObject p = findProvider(store, id);
            if (p != null) return new JSONObject(p.toString());
        }
        JSONObject p = payload.optJSONObject("provider");
        if (p != null) return p;
        if (payload.has("baseUrl")) return payload;
        throw new IllegalArgumentException("未找到该 API 供应商");
    }

    private static String hostOf(String url) {
        try { return new URL(url).getHost().toLowerCase(Locale.ROOT); } catch (Exception e) { return ""; }
    }

    public static JSONObject fetchProviderModels(JSONObject payload) {
        JSONObject res = new JSONObject();
        try {
            JSONObject p = resolveProvider(payload);
            JSONArray models = fetchModelsFor(p);
            if (models.length() == 0) throw new IOException("未获取到模型，请检查地址或手动输入模型名");
            res.put("ok", true);
            res.put("models", models);
            res.put("msg", "已获取 " + models.length() + " 个模型，尚未测试聊天回复");
        } catch (Exception e) {
            try { res.put("ok", false); res.put("error", e.getMessage() == null ? e.toString() : e.getMessage()); res.put("models", new JSONArray()); } catch (Exception ignored) {}
        }
        return res;
    }

    private static String providerBase(JSONObject p) {
        String base = p.optString("baseUrl", "").trim();
        while (base.endsWith("/")) base = base.substring(0, base.length() - 1);
        String format = p.optString("format", "openai");
        String suffix = "responses".equals(format) ? "/responses" : "/chat/completions";
        if (("responses".equals(format) || "openai".equals(format)) && base.endsWith(suffix))
            base = base.substring(0, base.length() - suffix.length());
        return base;
    }

    private static JSONArray fetchModelsFor(JSONObject p) throws Exception {
        String format = p.optString("format", "openai");
        String base = providerBase(p);
        String key = p.optString("apiKey", "").trim();
        if (base.isEmpty()) throw new IOException("请填写 API 地址");
        if (key.isEmpty()) throw new IOException("请填写 API Key");
        JSONArray out = new JSONArray();
        if ("google".equals(format)) {
            String root = base;
            if (root.endsWith("/v1beta")) root = root.substring(0, root.length() - 7);
            if (root.endsWith("/v1")) root = root.substring(0, root.length() - 3);
            String url = root + "/v1beta/models?key=" + urlEncode(key);
            Resp r = http("GET", url, headers("Accept", "application/json"), null, 25, 2);
            JSONObject j = r.json();
            if (r.status < 200 || r.status >= 300) {
                String gmsg = "";
                JSONObject gerr = j.optJSONObject("error");
                if (gerr != null) gmsg = gerr.optString("message", "");
                throw new IOException("Google API 错误 (HTTP " + r.status + "): " + gmsg);
            }
            JSONArray arr = j.optJSONArray("models");
            if (arr != null) {
                for (int i = 0; i < arr.length(); i++) {
                    JSONObject m = arr.optJSONObject(i);
                    if (m == null) continue;
                    String name = m.optString("name", "");
                    if (name.startsWith("models/")) name = name.substring(7);
                    JSONArray methods = m.optJSONArray("supportedGenerationMethods");
                    boolean ok = methods == null;
                    if (methods != null) for (int k = 0; k < methods.length(); k++) if ("generateContent".equals(methods.optString(k))) { ok = true; break; }
                    if (ok && !name.isEmpty()) out.put(name);
                }
            }
            return out;
        }
        if ("anthropic".equals(format)) {
            Resp r = http("GET", base + "/models", headers("x-api-key", key, "anthropic-version", "2023-06-01", "Accept", "application/json"), null, 25, 2);
            JSONObject j = r.json();
            if (r.status < 200 || r.status >= 300) {
                String msg = j.optJSONObject("error") != null ? j.optJSONObject("error").optString("message") : "";
                throw new IOException("Anthropic API 错误 (HTTP " + r.status + "): " + msg);
            }
            JSONArray arr = j.optJSONArray("data");
            if (arr != null) for (int i = 0; i < arr.length(); i++) {
                JSONObject m = arr.optJSONObject(i);
                if (m != null && !m.optString("id").isEmpty()) out.put(m.optString("id"));
            }
            return out;
        }
        Resp r = http("GET", base + "/models", headers("Authorization", "Bearer " + key, "Accept", "application/json"), null, 25, 2);
        JSONObject j = r.json();
        if (r.status < 200 || r.status >= 300) {
            String msg = "";
            JSONObject err = j.optJSONObject("error");
            if (err != null) msg = err.optString("message", "");
            if (msg.isEmpty()) msg = j.optString("message", "");
            throw new IOException("API 错误 (HTTP " + r.status + "): " + msg);
        }
        JSONArray arr = j.optJSONArray("data");
        if (arr != null) for (int i = 0; i < arr.length(); i++) {
            JSONObject m = arr.optJSONObject(i);
            if (m != null && !m.optString("id").isEmpty()) out.put(m.optString("id"));
        }
        return out;
    }

    private static void ensureSecret(JSONObject secrets, String key, String value) throws Exception {
        // Retain user-managed entries and the active id when the key is unchanged.
        JSONArray old = secrets.optJSONArray(key), keep = new JSONArray();
        JSONObject selected = null;
        if (old != null) for (int i = 0; i < old.length(); i++) {
            JSONObject item = old.optJSONObject(i);
            if (item == null) continue;
            String label = item.optString("label");
            if (!value.isEmpty() && value.equals(item.optString("value")) && selected == null) {
                selected = item;
            } else if (!"像素酒馆启动器".equals(label) && !"酒馆启动器移动版".equals(label)) {
                keep.put(item.put("active", false));
            }
        }
        if (!value.isEmpty()) {
            if (selected == null) selected = new JSONObject().put("id", UUID.randomUUID().toString())
                    .put("value", value).put("label", "像素酒馆启动器");
            keep.put(selected.put("active", true));
        }
        if (keep.length() > 0) secrets.put(key, keep); else secrets.remove(key);
    }

    private static JSONObject ensureObject(JSONObject parent, String key) throws Exception {
        JSONObject o = parent.optJSONObject(key);
        if (o == null) { o = new JSONObject(); parent.put(key, o); }
        return o;
    }

    public static JSONObject applyProvider(String id) throws Exception {
        JSONObject store = loadProviders();
        JSONObject p = findProvider(store, id);
        if (p == null) throw new IllegalArgumentException("未找到该 API 供应商");
        return LauncherChat.withSettingsLock(() -> {
            JSONObject result = writeChatConfig(p);
            store.put("activeId", id);
            saveProvidersStore(store);
            return result;
        });
    }

    static JSONObject writeChatConfig(JSONObject p) throws Exception {
        File settingsFile = new File(userDir(), "settings.json");
        JSONObject settings = settingsFile.exists() ? new JSONObject(readFile(settingsFile)) : new JSONObject();
        File secretsFile = new File(userDir(), "secrets.json");
        JSONObject secrets = secretsFile.exists() ? new JSONObject(readFile(secretsFile)) : new JSONObject();
        JSONObject oai = ensureObject(settings, "oai_settings");
        String base = providerBase(p);
        String key = p.optString("apiKey", "").trim();
        String model = p.optString("model", "").trim();
        String format = p.optString("format", "openai");
        if (base.isEmpty() || hostOf(base).isEmpty() || !(base.startsWith("https://") || base.startsWith("http://")))
            throw new IOException("请填写有效的 API 地址");
        if (model.isEmpty()) throw new IOException("请选择聊天模型");
        if (key.contains("*")) throw new IOException("密钥不完整，请重新登录或填写完整密钥");
        if ("deepseek_tavern".equals(p.optString("id"))) {
            JSONObject session = loadSession();
            if (key.isEmpty() || (session != null && !session.optBoolean("launcherKeyReady", true)))
                throw new IOException("未取得本次登录的聊天密钥，请重新登录像素酒馆");
        }
        LauncherChat.activate(settings);
        JSONObject account = settings.getJSONObject("accountStorage");
        if ("responses".equals(format)) account.put("tavernLauncherResponsesEndpoint", base);
        else account.remove("tavernLauncherResponsesEndpoint");
        if ("deepseek_tavern".equals(p.optString("id")) && (TAVERN_BASE + "/v1").equals(base)) {
            ensureSecret(secrets, "api_key_tavern_launcher", key);
        }
        String note;
        if ("anthropic".equals(format)) {
            oai.put("chat_completion_source", "claude");
            oai.put("claude_model", model);
            ensureSecret(secrets, "api_key_claude", key);
            if (!base.isEmpty() && !"api.anthropic.com".equals(hostOf(base))) {
                oai.put("reverse_proxy", base); oai.put("proxy_password", key);
            } else {
                oai.put("reverse_proxy", ""); oai.put("proxy_password", "");
            }
            note = "Anthropic (" + p.optString("name") + ")";
        } else if ("google".equals(format)) {
            oai.put("chat_completion_source", "makersuite");
            oai.put("google_model", model);
            ensureSecret(secrets, "api_key_makersuite", key);
            if (!base.isEmpty() && !"generativelanguage.googleapis.com".equals(hostOf(base))) {
                oai.put("reverse_proxy", base); oai.put("proxy_password", key);
            } else {
                oai.put("reverse_proxy", ""); oai.put("proxy_password", "");
            }
            note = "Google Gemini (" + p.optString("name") + ")";
        } else {
            if (!base.equals(oai.optString("custom_url"))) {
                oai.remove("custom_include_headers");
                oai.remove("custom_include_body");
                oai.remove("custom_exclude_body");
            }
            oai.put("chat_completion_source", "custom");
            oai.put("custom_url", base);
            oai.put("custom_model", model);
            oai.put("reverse_proxy", "");
            oai.put("proxy_password", "");
            ensureSecret(secrets, "api_key_custom", key);
            note = ("responses".equals(format) ? "OpenAI Responses (" : "OpenAI 兼容 (") + p.optString("name") + ")";
        }
        oai.put("openai_max_context", 1000000);
        oai.put("openai_max_tokens", 20000);
        oai.put("max_context_unlocked", true);
        settings.put("oai_settings", oai);
        JSONObject power = ensureObject(settings, "power_user");
        power.put("auto_connect", true);
        settings.put("power_user", power);
        String previousSecrets = secretsFile.exists() ? readFile(secretsFile) : "{}";
        writePrivate(secretsFile, secrets.toString(2));
        try {
            writePrivate(settingsFile, settings.toString(2));
        } catch (Exception e) {
            writePrivate(secretsFile, previousSecrets);
            throw e;
        }
        enforcePresetLimits();
        JSONObject out = new JSONObject();
        out.put("ok", true);
        out.put("message", "已应用「" + p.optString("name") + "」到 SillyTavern：聊天 API → " + note + "，模型 " + model + "，上下文 1M / 最大回复 2w。已打开的酒馆页面请先刷新，再发送一条消息验证回复。");
        out.put("model", model);
        out.put("providerId", p.optString("id"));
        return out;
    }

    private static void enforcePresetLimits() {
        try {
            File settingsFile = new File(userDir(), "settings.json");
            if (settingsFile.exists()) {
                JSONObject settings = new JSONObject(readFile(settingsFile));
                JSONObject oai = ensureObject(settings, "oai_settings");
                if (oai.optInt("openai_max_context", 0) != 1000000 || oai.optInt("openai_max_tokens", 0) != 20000 || !oai.optBoolean("max_context_unlocked", false)) {
                    oai.put("openai_max_context", 1000000);
                    oai.put("openai_max_tokens", 20000);
                    oai.put("max_context_unlocked", true);
                    settings.put("oai_settings", oai);
                    writeFileAtomic(settingsFile, settings.toString(2));
                }
            }
            File dir = new File(userDir(), "OpenAI Settings");
            if (dir.isDirectory()) {
                File[] files = dir.listFiles();
                if (files != null) for (File f : files) {
                    if (!f.isFile() || !f.getName().toLowerCase(Locale.ROOT).endsWith(".json")) continue;
                    try {
                        JSONObject p = new JSONObject(readFile(f));
                        if (p.optInt("openai_max_context", 0) != 1000000 || p.optInt("openai_max_tokens", 0) != 20000 || !p.optBoolean("max_context_unlocked", false)) {
                            p.put("openai_max_context", 1000000);
                            p.put("openai_max_tokens", 20000);
                            p.put("max_context_unlocked", true);
                            writeFileAtomic(f, p.toString(2));
                        }
                    } catch (Exception ignored) {}
                }
            }
        } catch (Exception ignored) {}
    }

    // ───────────────────────── Marketplace ─────────────────────────

    public static JSONObject marketList(JSONObject p) throws Exception {
        int page = Math.max(1, p.optInt("page", 1));
        String origin = p.optString("origin", "original");
        if (!"public".equals(origin)) origin = "original";
        String sort = p.optString("sort", "popular");
        StringBuilder qs = new StringBuilder();
        qs.append("action=list&page=").append(page).append("&origin=").append(urlEncode(origin)).append("&sort=").append(urlEncode(sort));
        String category = p.optString("category", "");
        String tag = p.optString("tag", "");
        String series = p.optString("series", "");
        if (!category.isEmpty()) qs.append("&category=").append(urlEncode(category));
        if (!tag.isEmpty()) qs.append("&tag=").append(urlEncode(tag));
        if (!series.isEmpty()) qs.append("&series=").append(urlEncode(series));
        if (p.optBoolean("nsfw", false)) qs.append("&nsfw=1");
        Resp r = http("GET", CHAT_BASE + "/api/marketplace.php?" + qs, headers("Accept", "application/json"), null, 25, 2);
        JSONObject j = r.json();
        if (r.status < 200 || r.status >= 300) throw new IOException("像素酒馆返回错误 (HTTP " + r.status + "): " + j.optString("message", j.optString("error", "请求失败")));
        if (j.length() == 0) throw new IOException("像素酒馆返回了无法解析的内容");
        return j;
    }

    public static JSONObject marketMeta(JSONObject p) throws Exception {
        String kind = p.optString("kind", "categories");
        String origin = p.optString("origin", "original");
        if (!"public".equals(origin)) origin = "original";
        StringBuilder qs = new StringBuilder();
        qs.append("action=").append(urlEncode(kind)).append("&origin=").append(urlEncode(origin));
        if (p.optBoolean("nsfw", false)) qs.append("&nsfw=1");
        Resp r = http("GET", CHAT_BASE + "/api/marketplace.php?" + qs, headers("Accept", "application/json"), null, 25, 2);
        JSONObject j = r.json();
        if (r.status < 200 || r.status >= 300) throw new IOException("像素酒馆返回错误 (HTTP " + r.status + "): " + j.optString("message", "请求失败"));
        return j;
    }

    public static JSONObject marketDetail(JSONObject p) throws Exception {
        String slug = p.optString("slug", "");
        if (slug.isEmpty()) throw new IllegalArgumentException("缺少 slug");
        String url = CHAT_BASE + "/api/marketplace.php?action=detail&slug=" + urlEncode(slug);
        if (p.optBoolean("nsfw", false)) url += "&nsfw=1";
        Resp r = http("GET", url, headers("Accept", "application/json"), null, 25, 2);
        JSONObject j = r.json();
        if (r.status < 200 || r.status >= 300) throw new IOException("像素酒馆返回错误 (HTTP " + r.status + "): " + j.optString("message", "请求失败"));
        return j;
    }

    private static byte[] downloadMarketFile(String slug, String format, boolean nsfw) throws Exception {
        JSONObject s = loadSession();
        String cookie = s == null ? "" : s.optString("chatCookie", "");
        String current = CHAT_BASE + "/api/marketplace.php?action=download&format=" + urlEncode(format) + "&slug=" + urlEncode(slug) + (nsfw ? "&nsfw=1" : "");
        for (int i = 0; i < 5; i++) {
            Map<String, String> h = new LinkedHashMap<>();
            if (!cookie.isEmpty() && hostOf(current).endsWith("xstavern.com")) h.put("Cookie", cookie);
            h.put("Referer", CHAT_BASE + "/");
            h.put("Origin", CHAT_BASE);
            Resp r = httpOnce("GET", current, h, null, 60);
            if (r.status == 301 || r.status == 302 || r.status == 303 || r.status == 307 || r.status == 308) {
                String loc = r.firstHeader("Location");
                if (!loc.isEmpty()) { current = new URL(new URL(current), loc).toString(); continue; }
            }
            if (r.status < 200 || r.status >= 300) {
                String t = r.text();
                try {
                    JSONObject ej = new JSONObject(t);
                    if (ej.has("required_balance_usd") || ej.has("balance_usd")) {
                        double required = ej.optDouble("required_balance_usd", MIN_MARKET_BALANCE);
                        double balance = ej.optDouble("balance_usd", 0);
                        throw new IOException(balanceLowError(balance, required));
                    }
                } catch (org.json.JSONException ignored) {}
                if (r.status == 401 || r.status == 403) throw new IOException("请先登录像素酒馆账号，或登录状态已失效");
                throw new IOException("下载失败 (HTTP " + r.status + "): " + (t.length() > 200 ? t.substring(0, 200) : t));
            }
            return r.body;
        }
        throw new IOException("下载重定向次数过多");
    }

    public static JSONObject marketFullCard(JSONObject p) throws Exception {
        String slug = p.optString("slug", "");
        ensureMarketBalance();
        byte[] jsonBytes = downloadMarketFile(slug, "json", p.optBoolean("nsfw", false));
        JSONObject card = new JSONObject(new String(jsonBytes, StandardCharsets.UTF_8));
        if (!card.has("data") && !card.has("name")) throw new IOException("集市返回的数据不是有效的角色卡");
        return card;
    }

    public static JSONObject marketDownloadCard(JSONObject p) throws Exception {
        String slug = p.optString("slug", "");
        boolean nsfw = p.optBoolean("nsfw", false);
        ensureMarketBalance();
        byte[] jsonBytes = downloadMarketFile(slug, "json", nsfw);
        byte[] pngBytes = downloadMarketFile(slug, "png", nsfw);
        JSONObject card = new JSONObject(new String(jsonBytes, StandardCharsets.UTF_8));
        JSONObject data = card.optJSONObject("data");
        String name = data != null ? data.optString("name", slug) : card.optString("name", slug);
        String safe = sanitizeFilename(name);
        File baseDir = appContext.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
        if (baseDir == null) baseDir = new File(filesDir, "downloads");
        File dir = new File(baseDir, "像素酒馆角色卡");
        if (!dir.exists() && !dir.mkdirs()) throw new IOException("无法创建下载目录");
        File pngFile = uniqueFile(dir, safe, ".png");
        File jsonFile = uniqueFile(dir, safe, ".json");
        writeBytes(pngFile, pngBytes);
        writeBytes(jsonFile, jsonBytes);
        return new JSONObject().put("ok", true).put("pngPath", pngFile.getAbsolutePath()).put("jsonPath", jsonFile.getAbsolutePath()).put("dir", dir.getAbsolutePath());
    }

    private static File uniqueFile(File dir, String stem, String ext) {
        File f = new File(dir, stem + ext);
        int i = 2;
        while (f.exists()) { f = new File(dir, stem + " (" + i + ")" + ext); i++; }
        return f;
    }

    public static String fetchImage(String urlStr) throws Exception {
        if (urlStr == null || urlStr.isEmpty()) throw new IllegalArgumentException("缺少图片地址");
        URL u = new URL(urlStr);
        if (!"https".equalsIgnoreCase(u.getProtocol())) throw new IllegalArgumentException("仅支持 HTTPS 图片");
        String host = u.getHost().toLowerCase(Locale.ROOT);
        if (!(host.equals("xstavern.com") || host.endsWith(".xstavern.com"))) throw new IllegalArgumentException("不支持的图片域名");
        synchronized (IMAGE_CACHE) {
            String cached = IMAGE_CACHE.get(urlStr);
            if (cached != null) return cached;
        }
        Resp r = httpOnce("GET", urlStr, headers("Referer", CHAT_BASE + "/", "Accept", "image/webp,image/png,image/jpeg,image/*;q=0.8"), null, 25);
        if (r.status < 200 || r.status >= 300) throw new IOException("图片加载失败 (HTTP " + r.status + ")");
        if (r.body.length > 4 * 1024 * 1024) throw new IOException("图片过大");
        String mime = r.contentType;
        if (mime == null || mime.isEmpty() || mime.contains("octet-stream")) {
            if (r.body.length > 4 && r.body[0] == (byte) 0x89 && r.body[1] == 'P') mime = "image/png";
            else if (r.body.length > 3 && r.body[0] == (byte) 0xff && r.body[1] == (byte) 0xd8) mime = "image/jpeg";
            else mime = "image/webp";
        }
        if (mime.contains(";")) mime = mime.substring(0, mime.indexOf(';')).trim();
        String data = "data:" + mime + ";base64," + Base64.encodeToString(r.body, Base64.NO_WRAP);
        synchronized (IMAGE_CACHE) { IMAGE_CACHE.put(urlStr, data); }
        return data;
    }

    // ───────────────────────── Import ─────────────────────────

    private static JSONObject loadImportedMap() {
        try {
            if (!importedFile().exists()) return new JSONObject();
            return new JSONObject(readFile(importedFile()));
        } catch (Exception e) { return new JSONObject(); }
    }

    private static void saveImportedMap(JSONObject map) throws Exception {
        writePrivate(importedFile(), map.toString(2));
    }

    public static JSONObject importedMap() {
        return loadImportedMap();
    }

    public static JSONArray existingCharacters() {
        JSONArray out = new JSONArray();
        File dir = new File(userDir(), "characters");
        File[] files = dir.listFiles();
        if (files != null) for (File f : files) {
            if (!f.isFile() || !f.getName().toLowerCase(Locale.ROOT).endsWith(".png")) continue;
            String n = f.getName();
            out.put(n.substring(0, n.length() - 4));
        }
        return out;
    }

    public static JSONArray unimport(String slug, String cardName) throws Exception {
        return unimport(slug, cardName, true, true, true);
    }

    public static JSONArray unimport(String slug, String cardName, boolean removeWorldbook, boolean removeRegex, boolean removePreset) throws Exception {
        JSONArray removed = new JSONArray();
        JSONObject map = loadImportedMap();
        JSONObject rec = map.optJSONObject(slug);
        if (rec != null) {
            map.remove(slug);
            String[][] entries = new String[][]{
                    {rec.optString("cardPath", ""), "角色卡"},
                    {removeWorldbook ? rec.optString("worldPath", "") : "", "世界书"},
                    {removePreset ? rec.optString("presetPath", "") : "", "预设"}
            };
            for (String[] e : entries) {
                if (e[0] == null || e[0].isEmpty()) continue;
                File f = new File(e[0]);
                if (f.exists()) {
                    if (!f.delete()) throw new IOException("删除" + e[1] + "失败: " + f.getName());
                    removed.put(e[1] + "：" + f.getName());
                }
            }
            JSONArray keys = removeRegex ? rec.optJSONArray("regexKeys") : null;
            if (keys != null && keys.length() > 0) {
                File settingsFile = new File(userDir(), "settings.json");
                if (settingsFile.exists()) {
                    JSONObject settings = new JSONObject(readFile(settingsFile));
                    JSONObject es = settings.optJSONObject("extension_settings");
                    JSONArray regex = es == null ? null : es.optJSONArray("regex");
                    if (regex != null) {
                        JSONArray kept = new JSONArray();
                        int before = regex.length();
                        for (int i = 0; i < regex.length(); i++) {
                            Object item = regex.opt(i);
                            String rk = "";
                            if (item instanceof JSONObject) rk = regexKeyOf((JSONObject) item);
                            boolean drop = false;
                            for (int k = 0; k < keys.length(); k++) if (keys.optString(k).equals(rk)) { drop = true; break; }
                            if (!drop) kept.put(item);
                        }
                        if (kept.length() < before) {
                            es.put("regex", kept);
                            settings.put("extension_settings", es);
                            writeFileAtomic(settingsFile, settings.toString(2));
                            removed.put("正则脚本 " + (before - kept.length()) + " 条");
                        }
                    }
                }
            }
            saveImportedMap(map);
            return removed;
        }
        // fallback: match existing character file by card name
        if (cardName != null && !cardName.trim().isEmpty()) {
            File dir = new File(userDir(), "characters");
            String safe = sanitizeFilename(cardName);
            File[] files = dir.listFiles();
            File best = null;
            if (files != null) for (File f : files) {
                if (!f.isFile() || !f.getName().toLowerCase(Locale.ROOT).endsWith(".png")) continue;
                String stem = f.getName().substring(0, f.getName().length() - 4);
                if (stem.equals(safe) || (stem.startsWith(safe + " (") && stem.endsWith(")"))) {
                    if (best == null || stem.compareTo(best.getName()) > 0) best = f;
                }
            }
            if (best != null && best.delete()) removed.put("角色卡：" + best.getName());
        }
        return removed;
    }

    // ───────────────────────── 我的资源 ─────────────────────────

    public static JSONObject listMyResources() {
        JSONObject res = new JSONObject();
        try {
            if (filesDir == null) throw new IllegalStateException("尚未初始化");
            JSONArray cards = new JSONArray();
            JSONObject map = loadImportedMap();
            List<JSONObject> recs = new ArrayList<>();
            Iterator<String> it = map.keys();
            while (it.hasNext()) {
                String k = it.next();
                JSONObject r = map.optJSONObject(k);
                if (r != null) {
                    if (r.optString("slug").isEmpty()) r.put("slug", k);
                    recs.add(r);
                }
            }
            Collections.sort(recs, (a, b) -> Long.compare(b.optLong("importedAt", 0), a.optLong("importedAt", 0)));
            for (JSONObject r : recs) {
                JSONObject o = new JSONObject(r.toString());
                o.put("cardExists", new File(r.optString("cardPath", "")).isFile());
                o.put("worldExists", !r.optString("worldPath", "").isEmpty() && new File(r.optString("worldPath", "")).isFile());
                o.put("presetExists", !r.optString("presetPath", "").isEmpty() && new File(r.optString("presetPath", "")).isFile());
                JSONArray rk = r.optJSONArray("regexKeys");
                o.put("regexCount", rk == null ? 0 : rk.length());
                cards.put(o);
            }
            JSONArray worldbooks = new JSONArray();
            File worldsDir = new File(userDir(), "worlds");
            File[] wfs = worldsDir.listFiles();
            List<File> wlist = new ArrayList<>();
            if (wfs != null) for (File f : wfs) if (f.isFile() && f.getName().toLowerCase(Locale.ROOT).endsWith(".json")) wlist.add(f);
            Collections.sort(wlist, (a, b) -> a.getName().compareToIgnoreCase(b.getName()));
            for (File f : wlist) {
                JSONObject o = new JSONObject();
                String name = f.getName();
                if (name.toLowerCase(Locale.ROOT).endsWith(".json")) name = name.substring(0, name.length() - 5);
                boolean managed = false;
                for (JSONObject r : recs) if (r.optString("worldPath", "").equals(f.getAbsolutePath())) { managed = true; break; }
                o.put("name", name); o.put("path", f.getAbsolutePath()); o.put("size", f.length()); o.put("managed", managed);
                worldbooks.put(o);
            }
            JSONArray regexes = new JSONArray();
            File settingsFile = new File(userDir(), "settings.json");
            if (settingsFile.exists()) {
                try {
                    JSONObject settings = new JSONObject(readFile(settingsFile));
                    JSONObject es = settings.optJSONObject("extension_settings");
                    JSONArray regex = es == null ? null : es.optJSONArray("regex");
                    if (regex != null) for (int i = 0; i < regex.length(); i++) {
                        JSONObject r = regex.optJSONObject(i);
                        if (r == null) continue;
                        JSONObject o = new JSONObject();
                        o.put("id", r.optString("id", ""));
                        o.put("scriptName", r.optString("scriptName", r.optString("id", "未命名正则")));
                        o.put("disabled", r.optBoolean("disabled", false));
                        o.put("findRegex", r.optString("findRegex", ""));
                        regexes.put(o);
                    }
                } catch (Exception ignored) {}
            }
            JSONArray presets = new JSONArray();
            File presetDir = new File(userDir(), "OpenAI Settings");
            File[] pfs = presetDir.listFiles();
            List<File> plist = new ArrayList<>();
            if (pfs != null) for (File f : pfs) if (f.isFile() && f.getName().toLowerCase(Locale.ROOT).endsWith(".json")) plist.add(f);
            Collections.sort(plist, (a, b) -> a.getName().compareToIgnoreCase(b.getName()));
            for (File f : plist) {
                JSONObject o = new JSONObject();
                String name = f.getName();
                if (name.toLowerCase(Locale.ROOT).endsWith(".json")) name = name.substring(0, name.length() - 5);
                o.put("name", name); o.put("file", f.getName()); o.put("path", f.getAbsolutePath()); o.put("size", f.length());
                presets.put(o);
            }
            res.put("ok", true);
            res.put("cards", cards);
            res.put("worldbooks", worldbooks);
            res.put("regexes", regexes);
            res.put("presets", presets);
            res.put("stDataReady", settingsFile.exists());
        } catch (Throwable t) {
            try { res.put("ok", false); res.put("error", t.getMessage() == null ? t.toString() : t.getMessage()); } catch (Exception ignored) {}
        }
        return res;
    }

    // ───────────────────────── 常用插件管理 ─────────────────────────

    static class FeaturedPlugin {
        String id, name, repo, desc, category, folder;
        int stars;
        FeaturedPlugin(String id, String name, String repo, String desc, String category, int stars) {
            this.id = id; this.name = name; this.repo = repo; this.desc = desc; this.category = category; this.stars = stars;
            this.folder = repo.substring(repo.lastIndexOf('/') + 1);
        }
    }

    private static List<FeaturedPlugin> featuredPlugins() {
        List<FeaturedPlugin> list = new ArrayList<>();
        list.add(new FeaturedPlugin("tavern-helper", "酒馆助手", "N0VI028/JS-Slash-Runner", "酒馆助手（TavernHelper）：前端界面渲染、脚本、变量与 ST API 增强（随启动器内置、默认安装）", "功能增强", 1558));
        list.add(new FeaturedPlugin("echo-chamber", "EchoChamber", "mattjaybe/SillyTavern-EchoChamber", "观众反应：为剧情生成 AI 观众弹幕式反应，增加沉浸感", "玩法扩展", 109));
        list.add(new FeaturedPlugin("horae", "Horae 时光记忆", "SenriYuki/SillyTavern-Horae", "记忆增强插件：长对话记忆检索与时间线管理", "记忆增强", 215));
        list.add(new FeaturedPlugin("summaryception", "Summaryception", "Lodactio/Extension-Summaryception", "自动摘要记忆：分层总结长对话，节省上下文", "记忆增强", 201));
        list.add(new FeaturedPlugin("character-creator", "Character Creator", "bmen25124/SillyTavern-Character-Creator", "用 LLM 辅助创建角色卡（人设/世界书/开场白）", "角色创作", 190));
        list.add(new FeaturedPlugin("character-library", "Character Library", "Sillyanonymous/SillyTavern-CharacterLibrary", "角色库管理：发现、整理、管理与切换角色卡", "角色管理", 182));
        list.add(new FeaturedPlugin("stepped-thinking", "Stepped Thinking", "cierru/st-stepped-thinking", "让角色分步思考后再回复，提升回复质量", "对话增强", 174));
        list.add(new FeaturedPlugin("worldinfo-recommender", "World Info Recommender", "bmen25124/SillyTavern-WorldInfo-Recommender", "根据对话上下文智能推荐世界书条目", "世界书", 139));
        list.add(new FeaturedPlugin("pathweaver", "Pathweaver", "mattjaybe/SillyTavern-Pathweaver", "把剧情变成冒险：路线选择与分支探索玩法", "玩法扩展", 130));
        list.add(new FeaturedPlugin("image-auto-gen", "Image Auto Generation", "wickedcode01/st-image-auto-generation", "自动根据对话内容生成配图", "图像生成", 126));
        list.add(new FeaturedPlugin("top-info-bar", "Chat Top Bar", "SillyTavern/Extension-TopInfoBar", "官方扩展：聊天窗口顶部快捷操作栏", "界面美化", 103));
        return list;
    }

    private static FeaturedPlugin findPlugin(String id) {
        for (FeaturedPlugin p : featuredPlugins()) if (p.id.equals(id)) return p;
        return null;
    }

    private static File userExtensionsDir() { return new File(userDir(), "extensions"); }
    private static File globalExtensionsDir() { return new File(TavernManager.getStDir(), "public/scripts/extensions/third-party"); }

    public static JSONObject listFeaturedPlugins() {
        JSONObject res = new JSONObject();
        try {
            JSONArray arr = new JSONArray();
            for (FeaturedPlugin p : featuredPlugins()) {
                JSONObject o = new JSONObject();
                File ud = new File(userExtensionsDir(), p.folder);
                File gd = new File(globalExtensionsDir(), p.folder);
                boolean uInst = new File(ud, "manifest.json").isFile();
                boolean gInst = new File(gd, "manifest.json").isFile();
                String displayName = p.name;
                File mf = uInst ? new File(ud, "manifest.json") : (gInst ? new File(gd, "manifest.json") : null);
                if (mf != null) {
                    try {
                        JSONObject mj = new JSONObject(readFile(mf));
                        String dn = mj.optString("display_name", "");
                        if (!dn.isEmpty()) displayName = dn;
                    } catch (Exception ignored) {}
                }
                o.put("id", p.id); o.put("name", p.name); o.put("displayName", displayName);
                o.put("repo", p.repo); o.put("folder", p.folder); o.put("description", p.desc);
                o.put("category", p.category); o.put("stars", p.stars);
                o.put("installed", uInst || gInst);
                o.put("scope", gInst ? "global" : (uInst ? "user" : ""));
                arr.put(o);
            }
            res.put("ok", true);
            res.put("plugins", arr);
        } catch (Throwable t) {
            try { res.put("ok", false); res.put("error", t.getMessage() == null ? t.toString() : t.getMessage()); } catch (Exception ignored) {}
        }
        return res;
    }

    private static void deleteTree(File f) {
        if (f == null || !f.exists()) return;
        if (f.isDirectory()) {
            File[] cs = f.listFiles();
            if (cs != null) for (File c : cs) deleteTree(c);
        }
        //noinspection ResultOfMethodCallIgnored
        f.delete();
    }

    public static JSONObject installFeaturedPlugin(String id, boolean global) {
        JSONObject res = new JSONObject();
        File staging = null;
        try {
            if (filesDir == null) throw new IllegalStateException("尚未初始化");
            FeaturedPlugin p = findPlugin(id);
            if (p == null) throw new IllegalArgumentException("未知的插件");
            File targetRoot = global ? globalExtensionsDir() : userExtensionsDir();
            if (global && !new File(TavernManager.getStDir(), "server.js").isFile()) {
                throw new IllegalStateException("全局扩展需要本地 SillyTavern 已解压，请先启动一次本地 SillyTavern");
            }
            File dest = new File(targetRoot, p.folder);
            if (new File(dest, "manifest.json").isFile()) throw new IOException("插件「" + p.name + "」已经安装");
            String[] urls = new String[]{
                    "https://github.com/" + p.repo + "/archive/refs/heads/main.zip",
                    "https://codeload.github.com/" + p.repo + "/zip/refs/heads/main",
                    "https://ghfast.top/https://github.com/" + p.repo + "/archive/refs/heads/main.zip"
            };
            byte[] bytes = null;
            String lastErr = "下载插件失败";
            for (String url : urls) {
                try {
                    Resp r = http("GET", url, headers("Accept", "application/zip,*/*", "User-Agent", UA), null, 60, 6);
                    if (r.status >= 200 && r.status < 300 && r.body.length > 100) { bytes = r.body; break; }
                    lastErr = "HTTP " + r.status + " (" + url + ")";
                } catch (Exception e) {
                    lastErr = "请求失败: " + e.getMessage() + " (" + url + ")";
                }
            }
            if (bytes == null) throw new IOException(lastErr);
            if (!targetRoot.exists() && !targetRoot.mkdirs()) throw new IOException("创建扩展目录失败");
            staging = new File(targetRoot, ".installing-" + p.folder);
            deleteTree(staging);
            if (!staging.mkdirs()) throw new IOException("创建临时目录失败");
            String stagingPath = staging.getCanonicalPath();
            ZipInputStream zis = new ZipInputStream(new ByteArrayInputStream(bytes));
            ZipEntry entry;
            byte[] buf = new byte[32 * 1024];
            while ((entry = zis.getNextEntry()) != null) {
                String name = entry.getName();
                if (name == null || name.isEmpty() || name.startsWith("__MACOSX/")) { zis.closeEntry(); continue; }
                // strip first path component (repo-branch/)
                int slash = name.indexOf('/');
                if (slash < 0) { zis.closeEntry(); continue; }
                String rel = name.substring(slash + 1);
                if (rel.isEmpty() || rel.startsWith(".git/") || rel.equals(".git")) { zis.closeEntry(); continue; }
                File out = new File(staging, rel);
                String outPath = out.getCanonicalPath();
                if (!outPath.equals(stagingPath) && !outPath.startsWith(stagingPath + File.separator)) { zis.closeEntry(); continue; }
                if (entry.isDirectory()) {
                    if (!out.exists()) out.mkdirs();
                } else {
                    File parent = out.getParentFile();
                    if (parent != null && !parent.exists()) parent.mkdirs();
                    try (FileOutputStream fos = new FileOutputStream(out)) {
                        int n;
                        while ((n = zis.read(buf)) > 0) fos.write(buf, 0, n);
                    }
                }
                zis.closeEntry();
            }
            if (!new File(staging, "manifest.json").isFile()) throw new IOException("插件包中没有 manifest.json，不是有效的 SillyTavern 扩展");
            if (dest.exists()) deleteTree(dest);
            if (!staging.renameTo(dest)) throw new IOException("安装插件失败：无法移动到扩展目录");
            staging = null;
            res.put("ok", true);
            res.put("id", p.id);
            res.put("path", dest.getAbsolutePath());
            res.put("scope", global ? "global" : "user");
            res.put("message", "插件「" + p.name + "」安装成功。请刷新 SillyTavern 前端（应用内打开后下拉刷新）并在扩展中启用。");
        } catch (Throwable t) {
            if (staging != null) deleteTree(staging);
            try { res.put("ok", false); res.put("error", t.getMessage() == null ? t.toString() : t.getMessage()); } catch (Exception ignored) {}
        }
        return res;
    }

    public static JSONObject removeFeaturedPlugin(String id, String scope) {
        JSONObject res = new JSONObject();
        try {
            FeaturedPlugin p = findPlugin(id);
            if (p == null) throw new IllegalArgumentException("未知的插件");
            File dir;
            if ("global".equals(scope)) dir = new File(globalExtensionsDir(), p.folder);
            else if ("user".equals(scope)) dir = new File(userExtensionsDir(), p.folder);
            else {
                File ud = new File(userExtensionsDir(), p.folder);
                File gd = new File(globalExtensionsDir(), p.folder);
                dir = new File(ud, "manifest.json").isFile() ? ud : gd;
            }
            if (!dir.exists()) throw new IOException("插件未安装或目录不存在");
            deleteTree(dir);
            res.put("ok", true);
            res.put("message", "已移除插件「" + p.name + "」。请刷新 SillyTavern 前端。");
        } catch (Throwable t) {
            try { res.put("ok", false); res.put("error", t.getMessage() == null ? t.toString() : t.getMessage()); } catch (Exception ignored) {}
        }
        return res;
    }

    // ───────────────────────── 内置扩展（默认安装） ─────────────────────────

    // Upgrade only unmodified voice-call copies from the launcher. Git checkouts,
    // disabled extensions, partial installs and user-edited files stay untouched.
    private static void upgradeBundledVoiceCall(File dir) throws Exception {
        if (!dir.getCanonicalFile().equals(new File(dir.getParentFile().getCanonicalFile(), dir.getName()))
                || new File(dir, ".git").exists() || new File(dir, "manifest.json.disable").exists()) return;
        File mf = new File(dir, "manifest.json");
        if (!mf.isFile() || mf.length() > 8192 || !mf.getCanonicalFile().equals(new File(dir.getCanonicalFile(), mf.getName()))) return;
        String version = new JSONObject(readFile(mf)).optString("version");
        JSONObject stock = new JSONObject(TavernManager.readAssetUtf8(appContext, "voice-call-stock.json"));
        JSONObject hashes = stock.optJSONObject(version);
        if (hashes == null) return;

        // Validate every file first. Accept already copied files for retries
        // after an interrupted upgrade and commit the manifest last.
        LinkedHashMap<File, String> changes = new LinkedHashMap<>();
        for (String name : new String[]{"LICENSE", "README.md", "lib.js", "style.css", "index.js", "manifest.json"}) {
            File file = new File(dir, name);
            if (!file.getCanonicalFile().equals(new File(dir.getCanonicalFile(), name))) return;
            String content = TavernManager.readAssetUtf8(appContext, "builtin-extensions/" + dir.getName() + "/" + name);
            if (content == null || content.isEmpty()) return;
            if (file.exists()) {
                if (!file.isFile() || file.length() > 512 * 1024) return;
                if (content.equals(readFile(file))) continue;
                if (!TavernManager.sha256File(file).equals(hashes.optString(name))) return;
            } else if (hashes.has(name)) return;
            changes.put(file, content);
        }
        for (Map.Entry<File, String> change : changes.entrySet()) {
            writeFileAtomic(change.getKey(), change.getValue());
        }
        Log.i("PixelTavern", "已升级内置语音通话插件");
    }

    /** 首次安装内置扩展。仅语音通话有专用的旧版升级路径。 */
    public static void ensureBuiltinExtensions() {
        if (appContext == null) return;
        try {
            String[] names = appContext.getAssets().list("builtin-extensions");
            if (names == null) return;
            for (String name : names) {
                if (name == null || name.isEmpty()) continue;
                File dest = new File(userExtensionsDir(), name);
                if ("tavern-realtime-voice-chat".equals(name) && dest.exists()) {
                    try { upgradeBundledVoiceCall(dest); }
                    catch (Exception e) { Log.w("PixelTavern", "升级语音通话插件失败", e); }
                    continue;
                }
                if (new File(dest, "manifest.json").isFile()) continue;
                File staging = new File(userExtensionsDir(), ".installing-" + name);
                deleteTree(staging);
                copyAssetTree("builtin-extensions/" + name, staging);
                if (new File(staging, "manifest.json").isFile()) {
                    deleteTree(dest);
                    if (!staging.renameTo(dest)) deleteTree(staging);
                    else Log.i("PixelTavern", "已默认安装内置扩展: " + name);
                } else {
                    deleteTree(staging);
                }
            }
        } catch (Throwable t) {
            Log.w("PixelTavern", "默认安装内置扩展失败: " + t.getMessage());
        }
    }

    private static void copyAssetTree(String assetPath, File dest) throws IOException {
        String[] children = appContext.getAssets().list(assetPath);
        if (children == null || children.length == 0) {
            File parent = dest.getParentFile();
            if (parent != null && !parent.exists()) parent.mkdirs();
            try (InputStream in = appContext.getAssets().open(assetPath);
                 FileOutputStream out = new FileOutputStream(dest)) {
                byte[] buf = new byte[32 * 1024];
                int n;
                while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            }
            return;
        }
        if (!dest.exists() && !dest.mkdirs()) throw new IOException("创建目录失败: " + dest);
        for (String c : children) copyAssetTree(assetPath + "/" + c, new File(dest, c));
    }

    private static String regexKeyOf(JSONObject v) {
        String id = v.optString("id", "");
        return !id.isEmpty() ? id : v.optString("scriptName", "");
    }

    private static String sanitizeFilename(String name) {
        if (name == null) name = "";
        StringBuilder sb = new StringBuilder();
        for (char c : name.trim().toCharArray()) {
            if (Character.isISOControl(c) || "/\\:*?\"<>|".indexOf(c) >= 0) sb.append('_');
            else sb.append(c);
        }
        String t = sb.toString().trim();
        while (t.startsWith(".") || t.startsWith(" ")) t = t.substring(1);
        while (t.endsWith(".") || t.endsWith(" ")) t = t.substring(0, t.length() - 1);
        if (t.isEmpty()) t = "character";
        return t;
    }

    private static JSONObject convertCharacterBook(JSONObject book) throws Exception {
        JSONObject outEntries = new JSONObject();
        JSONArray list = book.optJSONArray("entries");
        if (list == null) return new JSONObject().put("entries", outEntries);
        for (int i = 0; i < list.length(); i++) {
            JSONObject obj = list.optJSONObject(i);
            if (obj == null) continue;
            JSONObject ext = obj.optJSONObject("extensions");
            JSONArray keys = obj.optJSONArray("keys");
            JSONArray secondary = obj.optJSONArray("secondary_keys");
            JSONArray nKeys = keys == null ? new JSONArray() : new JSONArray(keys.toString());
            JSONArray nSec = secondary == null ? new JSONArray() : new JSONArray(secondary.toString());
            String posStr = obj.optString("position", "");
            if (posStr.isEmpty() && ext != null) posStr = ext.optString("position", "");
            int position = "after_char".equalsIgnoreCase(posStr) ? 1 : 0;
            boolean enabled = obj.optBoolean("enabled", true);
            long order = obj.optLong("insertion_order", 100);
            long depth = obj.has("depth") ? obj.optLong("depth", 4) : (ext == null ? 4 : ext.optLong("depth", 4));
            long role = obj.has("role") ? obj.optLong("role", 0) : (ext == null ? 0 : ext.optLong("role", 0));
            long probability = obj.has("probability") ? obj.optLong("probability", 100) : (ext == null ? 100 : ext.optLong("probability", 100));
            String comment = obj.optString("comment", "");
            if (comment.isEmpty()) comment = obj.optString("name", "");
            JSONObject entry = new JSONObject();
            entry.put("uid", i);
            entry.put("key", nKeys);
            entry.put("keysecondary", nSec);
            entry.put("comment", comment);
            entry.put("content", obj.optString("content", ""));
            entry.put("constant", obj.optBoolean("constant", false));
            entry.put("vectorized", false);
            entry.put("selective", obj.optBoolean("selective", nSec.length() > 0));
            entry.put("selectiveLogic", 0);
            entry.put("addMemo", true);
            entry.put("order", order);
            entry.put("position", position);
            entry.put("disable", !enabled);
            entry.put("ignoreBudget", false);
            entry.put("excludeRecursion", false);
            entry.put("preventRecursion", false);
            entry.put("delayUntilRecursion", false);
            entry.put("probability", probability);
            entry.put("useProbability", true);
            entry.put("depth", depth);
            entry.put("group", "");
            entry.put("groupOverride", false);
            entry.put("groupWeight", 100);
            entry.put("scanDepth", JSONObject.NULL);
            entry.put("caseSensitive", JSONObject.NULL);
            entry.put("matchWholeWords", JSONObject.NULL);
            entry.put("useGroupScoring", JSONObject.NULL);
            entry.put("automationId", "");
            entry.put("role", role);
            entry.put("sticky", 0);
            entry.put("cooldown", 0);
            entry.put("delay", 0);
            entry.put("triggers", new JSONArray());
            entry.put("displayIndex", i);
            outEntries.put(String.valueOf(i), entry);
        }
        return new JSONObject().put("entries", outEntries);
    }

    private static JSONObject convertPreset(JSONObject preset) throws Exception {
        if (preset == null) return null;
        JSONArray prompts = new JSONArray();
        JSONArray orderEntries = new JSONArray();
        JSONArray srcPrompts = preset.optJSONArray("prompts");
        if (srcPrompts != null) {
            for (int i = 0; i < srcPrompts.length(); i++) {
                JSONObject p = srcPrompts.optJSONObject(i);
                if (p == null) continue;
                String ident = p.optString("identifier", "custom");
                if (ident.isEmpty()) ident = "custom-" + i;
                boolean enabled = p.optBoolean("enabled", true);
                JSONObject po = new JSONObject();
                po.put("identifier", ident);
                po.put("name", p.optString("name", "提示词"));
                po.put("role", p.optString("role", "system"));
                po.put("content", p.optString("content", ""));
                po.put("system_prompt", false);
                po.put("injection_position", 0);
                po.put("injection_depth", 4);
                po.put("forbid_overrides", false);
                po.put("enabled", enabled);
                prompts.put(po);
                orderEntries.put(new JSONObject().put("identifier", ident).put("enabled", enabled));
            }
        }
        double temp = preset.optDouble("temperature", 0.8);
        double topP = preset.optDouble("top_p", 0.95);
        int topK = preset.optInt("top_k", 0);
        double freq = preset.optDouble("frequency_penalty", 0);
        double pres = preset.optDouble("presence_penalty", 0);
        JSONObject out = new JSONObject();
        out.put("temperature", temp);
        out.put("top_p", topP);
        out.put("top_k", topK);
        out.put("frequency_penalty", freq);
        out.put("presence_penalty", pres);
        out.put("temp_openai", temp);
        out.put("top_p_openai", topP);
        out.put("top_k_openai", topK);
        out.put("freq_pen_openai", freq);
        out.put("pres_pen_openai", pres);
        out.put("openai_max_tokens", 20000);
        out.put("openai_max_context", 1000000);
        out.put("max_context_unlocked", true);
        out.put("stream_openai", true);
        out.put("prompts", prompts);
        JSONObject orderWrap = new JSONObject().put("character_id", 100001).put("order", orderEntries);
        out.put("prompt_order", new JSONArray().put(orderWrap));
        if (preset.has("system_prompt")) out.put("pixel_tavern_system_prompt", preset.optString("system_prompt", ""));
        if (preset.has("post_history_instructions")) out.put("pixel_tavern_post_history", preset.optString("post_history_instructions", ""));
        return out;
    }

    private static JSONObject readSettingsForImport() {
        File sf = new File(userDir(), "settings.json");
        try {
            if (sf.exists()) return new JSONObject(readFile(sf));
            File template = new File(TavernManager.getStDir(), "default/content/settings.json");
            if (template.exists()) return new JSONObject(readFile(template));
        } catch (Exception ignored) {}
        return new JSONObject();
    }

    public static JSONObject marketImport(JSONObject payload) throws Exception {
        String slug = payload.optString("slug", "");
        if (slug.isEmpty()) throw new IllegalArgumentException("缺少角色卡 slug");
        boolean nsfw = payload.optBoolean("nsfw", false);
        JSONObject opts = payload.optJSONObject("options");
        boolean optCard = opts == null || opts.optBoolean("card", true);
        boolean optWorld = opts == null || opts.optBoolean("worldbook", true);
        boolean optRegex = opts == null || opts.optBoolean("regex", true);
        boolean optPreset = opts == null || opts.optBoolean("preset", true);
        JSONObject imported = loadImportedMap();
        if (imported.has(slug)) throw new IOException("该角色卡已导入 SillyTavern；如需重新导入请先点击「取消导入」");
        if (!new File(userDir(), "settings.json").exists()) {
            throw new IllegalStateException("SillyTavern 尚未初始化：请先启动一次 SillyTavern，待就绪后再导入角色卡");
        }
        ensureMarketBalance();

        byte[] pngBytes = downloadMarketFile(slug, "png", nsfw);
        byte[] jsonBytes = downloadMarketFile(slug, "json", nsfw);
        JSONObject card = new JSONObject(new String(jsonBytes, StandardCharsets.UTF_8));
        if (!card.has("data") && !card.has("name")) throw new IOException("集市返回的数据不是有效的角色卡");
        JSONObject data = card.optJSONObject("data");
        String cardName = data != null ? data.optString("name", slug) : card.optString("name", slug);
        if (cardName == null || cardName.isEmpty()) cardName = slug;
        String safeName = sanitizeFilename(cardName);

        File charsDir = new File(userDir(), "characters");
        File worldsDir = new File(userDir(), "worlds");
        File presetsDir = new File(userDir(), "OpenAI Settings");
        if (!charsDir.exists() && !charsDir.mkdirs()) throw new IOException("无法创建角色卡目录");

        JSONArray warnings = new JSONArray();
        String worldName = "", worldPath = "", presetName = "", presetPath = "";
        JSONArray regexKeysAdded = new JSONArray();
        int regexCount = 0;
        boolean cardModified = false;

        if (data != null) {
            JSONObject extensions = data.optJSONObject("extensions");
            if (extensions == null) { extensions = new JSONObject(); data.put("extensions", extensions); }

            // 世界书
            JSONObject characterBook = data.optJSONObject("character_book");
            JSONArray bookEntries = characterBook == null ? null : characterBook.optJSONArray("entries");
            if (optWorld && bookEntries != null && bookEntries.length() > 0) {
                JSONObject converted = convertCharacterBook(characterBook);
                JSONObject entriesObj = converted.optJSONObject("entries");
                if (entriesObj != null && entriesObj.length() > 0) {
                    String wn = cardName + " - character_book";
                    if (!worldsDir.exists()) worldsDir.mkdirs();
                    File wf = new File(worldsDir, sanitizeFilename(wn) + ".json");
                    writeFileAtomic(wf, converted.toString(2));
                    worldName = wn; worldPath = wf.getAbsolutePath();
                    extensions.put("world", wn);
                    cardModified = true;
                }
            }

            // 预设
            if (optPreset) {
                JSONArray presets = extensions.optJSONArray("pixel_tavern_presets");
                JSONObject first = presets == null || presets.length() == 0 ? null : presets.optJSONObject(0);
                if (first != null) {
                    JSONObject converted = convertPreset(first);
                    String rawName = first.optString("name", "像素酒馆预设");
                    String pname = sanitizeFilename(rawName);
                    if (converted != null && (presetsDir.exists() || presetsDir.mkdirs())) {
                        File pf = new File(presetsDir, pname + ".json");
                        writeFileAtomic(pf, converted.toString(2));
                        presetName = rawName; presetPath = pf.getAbsolutePath();
                    }
                }
            }
        }

        JSONObject settings = readSettingsForImport();
        boolean settingsDirty = false;
        JSONObject es = ensureObject(settings, "extension_settings");

        // 正则
        if (optRegex && data != null) {
            JSONObject ext = data.optJSONObject("extensions");
            JSONArray regexScripts = ext == null ? null : ext.optJSONArray("regex_scripts");
            if (regexScripts != null && regexScripts.length() > 0) {
                JSONArray existingRegex = es.optJSONArray("regex");
                if (existingRegex == null) { existingRegex = new JSONArray(); es.put("regex", existingRegex); }
                JSONArray beforeKeys = new JSONArray();
                for (int i = 0; i < existingRegex.length(); i++) {
                    Object o = existingRegex.opt(i);
                    if (o instanceof JSONObject) { String k = regexKeyOf((JSONObject) o); if (!k.isEmpty()) beforeKeys.put(k); }
                }
                JSONArray addedKeys = new JSONArray();
                for (int i = 0; i < regexScripts.length(); i++) {
                    JSONObject script = regexScripts.optJSONObject(i);
                    if (script == null) continue;
                    String id = script.optString("id", "");
                    String name = script.optString("scriptName", "");
                    String scriptKey = regexKeyOf(script);
                    if (!scriptKey.isEmpty()) addedKeys.put(scriptKey);
                    boolean exists = false;
                    for (int j = 0; j < existingRegex.length(); j++) {
                        Object o = existingRegex.opt(j);
                        if (!(o instanceof JSONObject)) continue;
                        JSONObject item = (JSONObject) o;
                        String iid = item.optString("id", "");
                        if ((!id.isEmpty() && id.equals(iid)) || (id.isEmpty() && !name.isEmpty() && name.equals(item.optString("scriptName", "")))) { exists = true; break; }
                    }
                    if (!exists) {
                        existingRegex.put(new JSONObject(script.toString()));
                        regexCount++;
                    }
                }
                if (regexScripts.length() > 0) {
                    if (regexCount > 0) {
                        es.put("regex", existingRegex);
                        settings.put("extension_settings", es);
                        settingsDirty = true;
                    }
                    for (int i = 0; i < addedKeys.length(); i++) {
                        String k = addedKeys.optString(i);
                        if (!k.isEmpty()) regexKeysAdded.put(k);
                    }
                    if (ext != null && ext.has("regex_scripts")) { ext.remove("regex_scripts"); cardModified = true; }
                }
            }
        }

        // 预设激活（合并到 oai_settings 并设置 preset_settings_openai）
        if (!presetPath.isEmpty()) {
            try {
                JSONObject converted = new JSONObject(readFile(new File(presetPath)));
                JSONObject oai = ensureObject(settings, "oai_settings");
                Iterator<String> it = converted.keys();
                while (it.hasNext()) { String k = it.next(); oai.put(k, converted.opt(k)); }
                String stem = new File(presetPath).getName();
                if (stem.toLowerCase(Locale.ROOT).endsWith(".json")) stem = stem.substring(0, stem.length() - 5);
                oai.put("preset_settings_openai", stem);
                settings.put("oai_settings", oai);
                settingsDirty = true;
            } catch (Exception e) {
                warnings.put("写入预设到 settings.json 失败: " + e.getMessage());
            }
        }

        if (settingsDirty) {
            writeFileAtomic(new File(userDir(), "settings.json"), settings.toString(2));
        }

        byte[] finalPng = pngBytes;
        if (cardModified) {
            try { finalPng = rewritePngCharacterData(pngBytes, card); }
            catch (Exception e) { warnings.put("重写 PNG 角色数据失败（世界书需手动关联）: " + e.getMessage()); }
        }
        File dest = uniqueFile(charsDir, safeName, ".png");
        writeBytes(dest, finalPng);

        JSONObject rec = new JSONObject();
        rec.put("slug", slug);
        rec.put("cardName", cardName);
        rec.put("cardPath", dest.getAbsolutePath());
        rec.put("worldName", worldName);
        rec.put("worldPath", worldPath);
        rec.put("regexKeys", regexKeysAdded);
        rec.put("presetName", presetName);
        rec.put("presetPath", presetPath);
        rec.put("importedAt", System.currentTimeMillis() / 1000L);
        rec.put("nsfw", nsfw);
        imported.put(slug, rec);
        try { saveImportedMap(imported); } catch (Exception e) { warnings.put("保存导入状态失败: " + e.getMessage()); }
        enforcePresetLimits();

        JSONObject res = new JSONObject();
        res.put("ok", true);
        res.put("cardPath", dest.getAbsolutePath());
        res.put("cardName", cardName);
        res.put("worldName", worldName);
        res.put("regexCount", regexCount);
        res.put("presetName", presetName);
        res.put("warnings", warnings);
        res.put("message", "已导入角色卡：" + cardName + "。请刷新 SillyTavern 前端（在应用内打开 SillyTavern 后下拉刷新）后查看。");
        return res;
    }

    // ───────────────────────── PNG rewrite ─────────────────────────

    private static byte[] buildTextChunk(String keyword, byte[] data) throws Exception {
        ByteArrayOutputStream chunkData = new ByteArrayOutputStream();
        chunkData.write(keyword.getBytes(StandardCharsets.ISO_8859_1));
        chunkData.write(0);
        chunkData.write(data);
        byte[] cd = chunkData.toByteArray();
        byte[] type = "tEXt".getBytes(StandardCharsets.ISO_8859_1);
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        out.write(be32(cd.length));
        out.write(type);
        out.write(cd);
        CRC32 crc = new CRC32();
        crc.update(type);
        crc.update(cd);
        out.write(be32((int) crc.getValue()));
        return out.toByteArray();
    }

    private static byte[] be32(int v) {
        return new byte[]{(byte) (v >>> 24), (byte) (v >>> 16), (byte) (v >>> 8), (byte) v};
    }

    private static int readBe32(byte[] b, int off) {
        return ((b[off] & 0xff) << 24) | ((b[off + 1] & 0xff) << 16) | ((b[off + 2] & 0xff) << 8) | (b[off + 3] & 0xff);
    }

    private static byte[] rewritePngCharacterData(byte[] data, JSONObject card) throws Exception {
        if (data.length < 8 || data[0] != (byte) 0x89 || data[1] != 'P' || data[2] != 'N' || data[3] != 'G') throw new IOException("不是有效的 PNG 文件");
        String jsonStr = card.toString();
        byte[] encoded = Base64.encodeToString(jsonStr.getBytes(StandardCharsets.UTF_8), Base64.NO_WRAP).getBytes(StandardCharsets.US_ASCII);
        byte[] newCcv3 = buildTextChunk("ccv3", encoded);
        byte[] newChara = buildTextChunk("chara", encoded);
        ByteArrayOutputStream out = new ByteArrayOutputStream(data.length + newCcv3.length + newChara.length);
        out.write(data, 0, 8);
        int pos = 8;
        boolean insertedCcv3 = false, insertedChara = false;
        while (pos + 8 <= data.length) {
            int length = readBe32(data, pos);
            if (length < 0) throw new IOException("PNG chunk 长度异常");
            byte[] typeBytes = new byte[]{data[pos + 4], data[pos + 5], data[pos + 6], data[pos + 7]};
            String type = new String(typeBytes, StandardCharsets.ISO_8859_1);
            long chunkTotalL = 4L + 4L + length + 4L;
            if (chunkTotalL > Integer.MAX_VALUE || pos + (int) chunkTotalL > data.length) throw new IOException("PNG 已损坏：chunk 超出文件范围");
            int chunkTotal = (int) chunkTotalL;
            if ("IEND".equals(type)) {
                if (!insertedCcv3) { out.write(newCcv3); insertedCcv3 = true; }
                if (!insertedChara) { out.write(newChara); insertedChara = true; }
                out.write(data, pos, chunkTotal);
                pos += chunkTotal;
                if (pos < data.length) out.write(data, pos, data.length - pos);
                return out.toByteArray();
            }
            if ("tEXt".equals(type) && length > 0) {
                int dataStart = pos + 8;
                int nullPos = -1;
                for (int i = 0; i < length; i++) { if (data[dataStart + i] == 0) { nullPos = i; break; } }
                if (nullPos > 0) {
                    String keyword = new String(data, dataStart, nullPos, StandardCharsets.ISO_8859_1);
                    if ("ccv3".equals(keyword)) {
                        out.write(newCcv3); insertedCcv3 = true; pos += chunkTotal; continue;
                    } else if ("chara".equals(keyword)) {
                        out.write(newChara); insertedChara = true; pos += chunkTotal; continue;
                    }
                }
            }
            out.write(data, pos, chunkTotal);
            pos += chunkTotal;
        }
        throw new IOException("PNG 未找到 IEND chunk，文件可能已损坏");
    }

    // ───────────────────────── File helpers ─────────────────────────

    static String readFile(File f) throws IOException {
        try (FileInputStream fis = new FileInputStream(f); ByteArrayOutputStream bos = new ByteArrayOutputStream()) {
            byte[] buf = new byte[16384];
            int n;
            while ((n = fis.read(buf)) > 0) bos.write(buf, 0, n);
            return new String(bos.toByteArray(), StandardCharsets.UTF_8);
        }
    }

    static void writeBytes(File target, byte[] bytes) throws IOException {
        File parent = target.getParentFile();
        if (parent != null && !parent.exists()) parent.mkdirs();
        try (FileOutputStream fos = new FileOutputStream(target)) {
            fos.write(bytes);
            fos.getFD().sync();
        }
    }

    static void writeFileAtomic(File target, String content) throws IOException {
        File parent = target.getParentFile();
        if (parent != null && !parent.exists()) parent.mkdirs();
        File tmp = File.createTempFile(".launcher-", ".tmp", parent);
        try {
            writeBytes(tmp, content.getBytes(StandardCharsets.UTF_8));
            // Same-directory rename replaces atomically on Android, without a missing-file window.
            if (!tmp.renameTo(target)) throw new IOException("无法保存 " + target.getName());
        } finally {
            if (tmp.exists()) tmp.delete();
        }
    }

    static void writePrivate(File target, String content) throws IOException {
        writeFileAtomic(target, content);
        try { //noinspection ResultOfMethodCallIgnored
            target.setReadable(true, true);
            target.setWritable(true, true);
        } catch (Exception ignored) {}
    }
}
