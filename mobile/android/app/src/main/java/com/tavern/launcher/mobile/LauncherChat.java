package com.tavern.launcher.mobile;

import android.content.Context;
import android.util.Log;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.channels.FileLock;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;

/** Shared by the UI and the separate Node service. Never put credentials in the revision. */
final class LauncherChat {
    private static final String REVISION = "tavernLauncherChatRevision";
    private LauncherChat() {}

    interface Operation { JSONObject run() throws Exception; }

    static synchronized JSONObject withSettingsLock(Operation operation) throws Exception {
        File root = TavernManager.getDataDir();
        if (!root.isDirectory() && !root.mkdirs() && !root.isDirectory()) throw new IOException("无法创建酒馆数据目录");
        try (FileOutputStream stream = new FileOutputStream(new File(root, ".launcher-settings.lock"), true);
             FileLock ignored = stream.getChannel().lock()) {
            return operation.run();
        }
    }

    static void activate(JSONObject settings) throws Exception {
        // ST dispatches chat and auto-connect from this top-level field, not just oai_settings.
        settings.put("main_api", "openai");
        JSONObject power = settings.optJSONObject("power_user");
        if (power == null) settings.put("power_user", power = new JSONObject());
        power.put("auto_connect", true);
        JSONObject account = settings.optJSONObject("accountStorage");
        if (account == null) settings.put("accountStorage", account = new JSONObject());
        account.put(REVISION, UUID.randomUUID().toString());
    }

    /** Only migrate recognizable old launcher configurations, once, and leave manual APIs alone. */
    static void repairLegacy(JSONObject settings, File userDir) throws Exception {
        JSONObject account = settings.optJSONObject("accountStorage");
        if (account != null && account.has(REVISION)) return;
        String main = settings.optString("main_api");
        if (!main.isEmpty() && !"koboldhorde".equals(main) && !"kobold".equals(main)
                && !"chat_completions".equals(main)) return;
        JSONObject power = settings.optJSONObject("power_user"), oai = settings.optJSONObject("oai_settings");
        if (oai == null || power == null || !power.optBoolean("auto_connect")) return;
        String source = oai.optString("chat_completion_source");
        if (!"custom".equals(source) && !"claude".equals(source) && !"makersuite".equals(source)) return;
        if ("custom".equals(source) && (oai.optString("custom_url").isEmpty() || oai.optString("custom_model").isEmpty())) return;
        File file = new File(userDir, "secrets.json");
        if (!file.isFile()) return;
        JSONArray keys = new JSONObject(PixelTavernManager.readFile(file)).optJSONArray("api_key_" + source);
        if (keys == null) return;
        for (int i = 0; i < keys.length(); i++) {
            JSONObject item = keys.optJSONObject(i);
            if (item == null || !item.optBoolean("active") || item.optString("value").isEmpty()) continue;
            String label = item.optString("label");
            if ("像素酒馆启动器".equals(label) || "酒馆启动器移动版".equals(label)) activate(settings);
            return;
        }
    }

    private static String asset(Context ctx, String name) throws IOException {
        try (InputStream in = ctx.getAssets().open("st-patches/" + name);
             ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) != -1) out.write(buf, 0, n);
            return new String(out.toByteArray(), StandardCharsets.UTF_8);
        }
    }

    static void install(Context ctx, File root) {
        if (!root.equals(TavernManager.getStDirForVersion(TavernManager.BUILTIN_VERSION))) return;
        try {
            JSONArray edits = new JSONArray(asset(ctx, "launcher-chat.json"));
            Map<File, String> original = new LinkedHashMap<>(), patched = new LinkedHashMap<>();
            for (int i = 0; i < edits.length(); i++) {
                JSONObject edit = edits.getJSONObject(i);
                File f = new File(root, edit.getString("file"));
                if (!original.containsKey(f)) original.put(f, PixelTavernManager.readFile(f));
                String text = patched.containsKey(f) ? patched.get(f) : original.get(f).replace("\r\n", "\n");
                String anchor = edit.getString("anchor"), replace = edit.getString("replace");
                if (text.contains(replace)) continue;
                if (!text.contains(anchor) || text.indexOf(anchor) != text.lastIndexOf(anchor))
                    throw new IOException("不兼容的酒馆文件 " + f.getName());
                patched.put(f, text.replace(anchor, replace));
            }
            for (String name : new String[] { "launcher-chat.mjs", "launcher-responses.mjs" }) {
                File module = new File(root, "src/" + name);
                String script = asset(ctx, name);
                if (!module.exists() || !script.equals(PixelTavernManager.readFile(module)))
                    PixelTavernManager.writeFileAtomic(module, script);
            }
            for (Map.Entry<File, String> e : patched.entrySet())
                PixelTavernManager.writeFileAtomic(e.getKey(), e.getValue());
        } catch (Exception e) {
            Log.w("LauncherChat", "保留原版酒馆设置处理逻辑: " + e.getMessage());
        }
    }
}
