package com.tavern.launcher.mobile;

import android.content.Context;
import android.content.SharedPreferences;
import android.content.res.AssetManager;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStreamWriter;
import java.nio.charset.StandardCharsets;

/** UI 美化包：读取 APK 内置主题，默认加载「星夜漫游」，写入 SillyTavern 数据目录。 */
final class UiThemeManager {
    private static final String ASSET_ROOT = "www/ui-themes/";
    private static final String PREFS = "ui_themes";
    private static final String KEY_VARIANT = "variant_id";

    private UiThemeManager() {}

    private static SharedPreferences prefs(Context ctx) {
        return ctx.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private static String readAsset(Context ctx, String path) throws IOException {
        AssetManager am = ctx.getAssets();
        try (InputStream in = am.open(ASSET_ROOT + path)) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            return new String(out.toByteArray(), StandardCharsets.UTF_8);
        }
    }

    private static String readFile(File file) throws IOException {
        try (FileInputStream in = new FileInputStream(file)) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            return new String(out.toByteArray(), StandardCharsets.UTF_8);
        }
    }

    private static void writeFile(File file, String text) throws IOException {
        File parent = file.getParentFile();
        if (parent != null && !parent.exists()) parent.mkdirs();
        File tmp = new File(parent, file.getName() + ".ui-theme.tmp");
        try (OutputStreamWriter w = new OutputStreamWriter(new FileOutputStream(tmp), StandardCharsets.UTF_8)) {
            w.write(text);
        }
        if (tmp.renameTo(file)) return;
        // 某些文件系统不允许 rename 覆盖已存在文件，退化为删除后重命名，最后兜底直接写入
        if (file.exists()) {
            //noinspection ResultOfMethodCallIgnored
            file.delete();
        }
        if (tmp.renameTo(file)) return;
        try (OutputStreamWriter w = new OutputStreamWriter(new FileOutputStream(file), StandardCharsets.UTF_8)) {
            w.write(text);
        }
        //noinspection ResultOfMethodCallIgnored
        tmp.delete();
    }

    /** 旧版启动器可能只写入了 power_user 的最小 settings.json，用 ST 默认模板补齐其余配置。 */
    private static void seedDefaultsIfMinimal(JSONObject settings) {
        try {
            // The account can be linked before the first extraction. Fill missing
            // defaults but keep the chosen model, account storage and custom theme.
            if (settings.has("firstRun") || settings.has("username") || settings.has("currentVersion")) return;
            File template = new File(TavernManager.getStDir(), "default/content/settings.json");
            if (!template.exists()) return;
            JSONObject def = new JSONObject(readFile(template));
            java.util.Iterator<String> it = def.keys();
            while (it.hasNext()) {
                String k = it.next();
                if (!settings.has(k)) {
                    settings.put(k, def.get(k));
                } else if (settings.optJSONObject(k) != null && def.optJSONObject(k) != null) {
                    JSONObject current = settings.getJSONObject(k), defaults = def.getJSONObject(k);
                    java.util.Iterator<String> sub = defaults.keys();
                    while (sub.hasNext()) {
                        String field = sub.next();
                        if (!current.has(field)) current.put(field, defaults.get(field));
                    }
                }
            }
        } catch (Throwable ignored) {}
    }

    private static JSONObject readManifest(Context ctx) throws Exception {
        return new JSONObject(readAsset(ctx, "manifest.json"));
    }

    private static JSONObject findVariant(JSONObject manifest, String variantId) throws Exception {
        JSONArray packs = manifest.optJSONArray("packs");
        if (packs == null) return null;
        for (int i = 0; i < packs.length(); i++) {
            JSONObject pack = packs.optJSONObject(i);
            if (pack == null) continue;
            JSONArray vars = pack.optJSONArray("variants");
            if (vars == null) continue;
            for (int j = 0; j < vars.length(); j++) {
                JSONObject v = vars.optJSONObject(j);
                if (v != null && variantId.equals(v.optString("id"))) {
                    JSONObject out = new JSONObject();
                    out.put("pack", pack);
                    out.put("variant", v);
                    return out;
                }
            }
        }
        return null;
    }

    private static JSONObject applyInner(Context ctx, JSONObject manifest, String variantId) throws Exception {
        return LauncherChat.withSettingsLock(() -> applyLocked(ctx, manifest, variantId));
    }

    private static JSONObject applyLocked(Context ctx, JSONObject manifest, String variantId) throws Exception {
        JSONObject found = findVariant(manifest, variantId);
        if (found == null) throw new IOException("未找到 UI 主题: " + variantId);
        JSONObject pack = found.getJSONObject("pack");
        JSONObject variant = found.getJSONObject("variant");

        File userDir = new File(TavernManager.getDataDir(), "default-user");
        File themesDir = new File(userDir, "themes");
        if (!themesDir.exists() && !themesDir.mkdirs()) throw new IOException("无法创建主题目录");

        // 安装全部内置主题，便于在酒馆主题列表中切换
        JSONArray packs = manifest.optJSONArray("packs");
        if (packs != null) {
            for (int i = 0; i < packs.length(); i++) {
                JSONObject p = packs.optJSONObject(i);
                if (p == null) continue;
                JSONArray vars = p.optJSONArray("variants");
                if (vars == null) continue;
                for (int j = 0; j < vars.length(); j++) {
                    JSONObject v = vars.optJSONObject(j);
                    if (v == null) continue;
                    String id = v.optString("id");
                    String file = v.optString("themeFile");
                    if (id.isEmpty() || file.isEmpty()) continue;
                    String content = readAsset(ctx, file);
                    if ("pixel_tavern".equals(id)) {
                        writeFile(new File(themesDir, "像素酒馆.json"), content);
                        File old = new File(themesDir, "launcher_pixel_tavern.json");
                        if (old.exists()) old.delete();
                    } else {
                        writeFile(new File(themesDir, "launcher_" + id + ".json"), content);
                    }
                }
            }
        }

        String selectedText = readAsset(ctx, variant.optString("themeFile"));
        JSONObject selected = new JSONObject(selectedText);
        String themeName = selected.optString("name", variant.optString("themeName", ""));
        if (themeName.isEmpty()) themeName = variant.optString("themeName", "");

        // 更新 settings.json：与 SillyTavern 前端 applyTheme 保持一致，把主题全部字段写入 power_user。
        // ST 1.19 页面加载时只读取 power_user 中的色值 / custom_css 等字段，不会根据 theme 名反查主题文件。
        File settingsFile = new File(userDir, "settings.json");
        JSONObject settings = settingsFile.exists() ? new JSONObject(readFile(settingsFile)) : new JSONObject();
        seedDefaultsIfMinimal(settings);
        LauncherChat.repairLegacy(settings, userDir);
        PixelTavernManager.ensureVoiceKey(userDir);
        JSONObject powerUser = settings.optJSONObject("power_user");
        if (powerUser == null) powerUser = new JSONObject();
        java.util.Iterator<String> themeKeys = selected.keys();
        while (themeKeys.hasNext()) {
            String k = themeKeys.next();
            if ("name".equals(k)) continue;
            powerUser.put(k, selected.get(k));
        }
        powerUser.put("theme", themeName);
        settings.put("power_user", powerUser);
        PixelTavernManager.writeFileAtomic(settingsFile, settings.toString(2));

        prefs(ctx).edit().putString(KEY_VARIANT, variantId).commit();

        JSONObject res = new JSONObject();
        res.put("ok", true);
        res.put("activeVariant", variantId);
        res.put("activePack", pack.optString("id", ""));
        res.put("themeName", themeName);
        res.put("message", "已应用「" + pack.optString("name", "") + " · " + variant.optString("label", "") + "」，重启或刷新 SillyTavern 后生效");
        return res;
    }

    /** App 启动时同步：首次默认加载「星夜漫游」，之后同步上次选择。 */
    static JSONObject ensureDefault(Context ctx) {
        try {
            JSONObject manifest = readManifest(ctx);
            String saved = prefs(ctx).getString(KEY_VARIANT, "");
            String defaultVariant = manifest.optString("defaultVariant", "xingye");
            String variantId = (saved != null && !saved.isEmpty() && findVariant(manifest, saved) != null) ? saved : defaultVariant;
            return applyInner(ctx, manifest, variantId);
        } catch (Throwable t) {
            try {
                JSONObject res = new JSONObject();
                res.put("ok", false);
                res.put("error", t.getMessage() == null ? t.toString() : t.getMessage());
                return res;
            } catch (Exception ignored) { return new JSONObject(); }
        }
    }

    static JSONObject list(Context ctx) {
        try {
            JSONObject manifest = readManifest(ctx);
            String defaultVariant = manifest.optString("defaultVariant", "xingye");
            String active = prefs(ctx).getString(KEY_VARIANT, "");
            JSONObject found = (active == null || active.isEmpty()) ? null : findVariant(manifest, active);
            if (found == null) active = defaultVariant;

            JSONObject res = new JSONObject();
            res.put("ok", true);
            res.put("defaultPack", manifest.optString("defaultPack", "xingye"));
            res.put("defaultVariant", defaultVariant);
            res.put("activeVariant", active);
            JSONObject activeFound = findVariant(manifest, active);
            res.put("activeThemeName", activeFound == null ? "" : activeFound.getJSONObject("variant").optString("themeName", ""));

            JSONArray outPacks = new JSONArray();
            JSONArray packs = manifest.optJSONArray("packs");
            if (packs != null) {
                for (int i = 0; i < packs.length(); i++) {
                    JSONObject p = packs.optJSONObject(i);
                    if (p == null) continue;
                    JSONObject out = new JSONObject();
                    out.put("id", p.optString("id"));
                    out.put("name", p.optString("name"));
                    out.put("preview", "ui-themes/" + p.optString("preview"));
                    JSONArray vars = p.optJSONArray("variants");
                    JSONArray outVars = new JSONArray();
                    if (vars != null) {
                        for (int j = 0; j < vars.length(); j++) {
                            JSONObject v = vars.optJSONObject(j);
                            if (v == null) continue;
                            JSONObject ov = new JSONObject();
                            ov.put("id", v.optString("id"));
                            ov.put("label", v.optString("label"));
                            ov.put("themeName", v.optString("themeName"));
                            outVars.put(ov);
                        }
                    }
                    out.put("variants", outVars);
                    outPacks.put(out);
                }
            }
            res.put("packs", outPacks);
            return res;
        } catch (Throwable t) {
            try {
                JSONObject res = new JSONObject();
                res.put("ok", false);
                res.put("error", t.getMessage() == null ? t.toString() : t.getMessage());
                return res;
            } catch (Exception ignored) { return new JSONObject(); }
        }
    }

    static JSONObject apply(Context ctx, String variantId) {
        try {
            JSONObject manifest = readManifest(ctx);
            if (variantId == null || variantId.isEmpty()) {
                throw new IOException("缺少主题 ID");
            }
            return applyInner(ctx, manifest, variantId);
        } catch (Throwable t) {
            try {
                JSONObject res = new JSONObject();
                res.put("ok", false);
                res.put("error", t.getMessage() == null ? t.toString() : t.getMessage());
                return res;
            } catch (Exception ignored) { return new JSONObject(); }
        }
    }
}
