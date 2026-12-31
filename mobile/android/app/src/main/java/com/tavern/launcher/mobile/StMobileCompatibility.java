package com.tavern.launcher.mobile;

import android.content.Context;
import android.util.Log;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;

/** Compatibility for Node Mobile (no ICU) and Android System WebView. */
final class StMobileCompatibility {
    private static final String TAG = "StMobileCompatibility";
    private static final String ASSETS = "st-prebuilt/";
    private static final String STOCK_TOKENIZERS_SHA256 = "6bc356ddf299ec86cc11082d185ca3c3150a4713b7e7c26494b60e0d85a2a3e2";
    private static final String[] SOURCES = {
            "package.json", "server.js", "src/server-main.js", "src/middleware/webpack-serve.js",
            "webpack.config.js", "public/lib.js", "node_modules/webpack/package.json"
    };
    private static final String[] FILES = {
            "launcher-entry.js", "src/launcher-main.js", "launcher-assets/lib.js", "launcher-assets/lib.js.LICENSE.txt"
    };

    private StMobileCompatibility() {}

    static void apply(Context context, File directory) {
        shareTokenizerLoads(directory);
        // Fall back to the standard Array.sort order on runtimes without Intl.
        for (String file : new String[]{"src/util.js", "src/endpoints/stable-diffusion.js"}) {
            replace(new File(directory, file), ".sort(Intl.Collator().compare)",
                    ".sort(typeof globalThis.Intl?.Collator === 'function' ? Intl.Collator().compare : undefined)");
        }
        // Some Android WebViews have no browser TTS API. Do not register an
        // unsupported first-click voice warm-up handler on those devices.
        replace(new File(directory, "public/scripts/extensions/tts/system.js"),
                "if (isMobile()) {\n            let hasEnabledVoice = false;",
                "if (isMobile() && typeof SpeechSynthesisUtterance === 'function' && window.speechSynthesis) {\n            let hasEnabledVoice = false;");

        // A preloaded ZIP is not a git checkout. Repair only our unmodified
        // bundled manifest from earlier APKs, never a user's custom checkout.
        File extension = new File(TavernManager.getDataDir(), "default-user/extensions/JS-Slash-Runner");
        File manifest = new File(extension, "manifest.json");
        if (manifest.isFile() && !new File(extension, ".git").exists()) {
            try {
                String bundled = read(context.getAssets().open("builtin-extensions/JS-Slash-Runner/manifest.json"));
                String previous = bundled.replace("\"auto_update\": false", "\"auto_update\": true");
                if (previous.equals(read(new FileInputStream(manifest))) && !bundled.equals(previous)) {
                    TavernManager.writeFileAtomic(manifest, bundled);
                }
            } catch (IOException e) {
                Log.w(TAG, "Cannot check bundled extension manifest", e);
            }
        }
    }

    // A first chat sends several token counts in parallel. In stock ST 1.19.1
    // they each create a separate large WASM tokenizer before the first load
    // finishes. Share the in-flight promise, clearing failed loads for retry.
    private static void shareTokenizerLoads(File directory) {
        File file = new File(directory, "src/endpoints/tokenizers.js");
        if (!file.isFile()) return;
        try {
            if (!STOCK_TOKENIZERS_SHA256.equals(TavernManager.sha256File(file))) return;
            String original = read(new FileInputStream(file));
            String patched = original.replace(
                    "    async get() {\n        if (this.#instance) {\n            return this.#instance;\n        }",
                    "    #loading;\n"
                    + "    async get() {\n"
                    + "        if (this.#loading) return this.#loading;\n"
                    + "        if (this.#instance) return this.#instance;\n"
                    + "        this.#loading = this.#load();\n"
                    + "        try { return await this.#loading; }\n"
                    + "        finally { this.#loading = null; }\n"
                    + "    }\n\n"
                    + "    async #load() {")
                    .replace("            console.error('Sentencepiece tokenizer failed to load:",
                            "            this.#instance = null;\n            console.error('Sentencepiece tokenizer failed to load:");
            if (!original.equals(patched)) TavernManager.writeFileAtomic(file, patched);
        } catch (Exception e) {
            Log.w(TAG, "Cannot optimize stock tokenizer startup", e);
        }
    }

    private static String read(InputStream input) throws IOException {
        try (InputStream in = input; ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            return new String(out.toByteArray(), StandardCharsets.UTF_8);
        }
    }

    private static void replace(File file, String from, String to) {
        if (!file.isFile()) return;
        try {
            String content = read(new FileInputStream(file));
            if (!content.contains(from) || from.equals(to)) return;
            TavernManager.writeFileAtomic(file, content.replace(from, to));
        } catch (IOException e) {
            Log.w(TAG, "Failed to patch " + file.getName(), e);
        }
    }

    /** Stock ST only. A changed source, missing build or bad hash falls back to native compilation. */
    static File entryPoint(Context context, File directory) {
        File original = new File(directory, "server.js");
        if (!directory.equals(TavernManager.getStDirForVersion(TavernManager.BUILTIN_VERSION))) return original;
        try {
            JSONObject manifest = new JSONObject(read(context.getAssets().open(ASSETS + "manifest.json")));
            if (!TavernManager.BUILTIN_VERSION.equals(manifest.getString("version"))) return original;
            JSONObject sources = manifest.getJSONObject("sources");
            for (String name : SOURCES) {
                if (!sources.getString(name).equals(TavernManager.sha256File(new File(directory, name)))) {
                    Log.i(TAG, "Custom ST source, using normal compiler: " + name);
                    return original;
                }
            }
            JSONObject files = manifest.getJSONObject("files");
            for (String name : FILES) {
                File target = new File(directory, name);
                String hash = files.getString(target.getName());
                if (target.isFile() && hash.equals(TavernManager.sha256File(target))) continue;
                File parent = target.getParentFile();
                if (parent == null || (!parent.isDirectory() && !parent.mkdirs())) throw new IOException("Cannot create asset directory");
                File temp = new File(parent, target.getName() + ".installing");
                try {
                    try (InputStream in = context.getAssets().open(ASSETS + target.getName());
                         FileOutputStream out = new FileOutputStream(temp)) {
                        byte[] buffer = new byte[65536];
                        int n;
                        while ((n = in.read(buffer)) > 0) out.write(buffer, 0, n);
                        out.getFD().sync();
                    }
                    if (!hash.equals(TavernManager.sha256File(temp)) || !temp.renameTo(target)) {
                        throw new IOException("Cannot verify or install " + name);
                    }
                } finally {
                    if (temp.exists()) temp.delete();
                }
            }
            return new File(directory, "launcher-entry.js");
        } catch (Exception e) {
            Log.w(TAG, "Prebuilt library unavailable, using normal compiler: " + e.getMessage());
            return original;
        }
    }
}
