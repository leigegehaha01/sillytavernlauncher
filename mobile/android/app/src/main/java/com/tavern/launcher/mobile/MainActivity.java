package com.tavern.launcher.mobile;

import android.Manifest;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.Process;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.RenderProcessGoneDetail;
import android.widget.FrameLayout;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class MainActivity extends RecoverableWebActivity {
    private static final String PIXEL_TAVERN_URL = "https://chat.xstavern.com/";
    private static final int REQ_VERSION_ZIP = 1003;
    private static final int REQ_MIC = 1004;
    private PermissionRequest pendingMicRequest;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final ExecutorService executor = Executors.newFixedThreadPool(4);
    // Keep service commands ordered even when market downloads saturate the worker pool.
    private final ExecutorService serviceCommands = Executors.newSingleThreadExecutor();
    private boolean openingPage;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().setStatusBarColor(Color.parseColor("#120c08"));
        getWindow().setNavigationBarColor(Color.parseColor("#120c08"));
        TavernManager.init(this);
        PixelTavernManager.init(this);
        executor.execute(() -> PixelTavernManager.ensureBuiltinExtensions());
        executor.execute(() -> {
            try { UiThemeManager.ensureDefault(MainActivity.this); } catch (Throwable ignored) {}
        });

        if (Build.VERSION.SDK_INT >= 33) {
            if (checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 1001);
            }
        }

        showPage();
    }

    @Override
    protected void createPage() {
        if ((getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0) {
            WebView.setWebContentsDebuggingEnabled(true);
        }
        webView = new WebView(this);
        webView.setBackgroundColor(Color.parseColor("#120c08"));
        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(true);
        s.setAllowContentAccess(true);
        s.setAllowFileAccessFromFileURLs(true);
        s.setAllowUniversalAccessFromFileURLs(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setUserAgentString(s.getUserAgentString() + " TavernLauncherMobile/" + BuildConfig.VERSION_NAME);

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                runOnUiThread(() -> handleWebPermissionRequest(request));
            }
            @Override
            public void onPermissionRequestCanceled(PermissionRequest request) {
                if (pendingMicRequest == request) pendingMicRequest = null;
            }
        });
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                return rendererGone(view, detail.didCrash());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String scheme = uri.getScheme();
                if (scheme != null && (scheme.equals("http") || scheme.equals("https"))) {
                    openExternal(uri.toString());
                    return true;
                }
                return false;
            }
        });
        webView.addJavascriptInterface(new AndroidBridge(webView), "AndroidBridge");
        root.addView(webView, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        webView.loadUrl("file:///android_asset/www/index.html");
    }

    static void applySystemBarInsets(FrameLayout root) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.KITKAT_WATCH) {
            root.setOnApplyWindowInsetsListener((v, insets) -> {
                int left, top, right, bottom;
                if (Build.VERSION.SDK_INT >= 30) {
                    android.graphics.Insets bars = insets.getInsets(
                            WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                    left = bars.left; top = bars.top; right = bars.right; bottom = bars.bottom;
                } else {
                    left = insets.getSystemWindowInsetLeft();
                    top = insets.getSystemWindowInsetTop();
                    right = insets.getSystemWindowInsetRight();
                    bottom = insets.getSystemWindowInsetBottom();
                }
                v.setPadding(left, top, right, bottom);
                return insets;
            });
            root.requestApplyInsets();
        }
    }

    @Override
    protected void onResume() {
        openingPage = false;
        super.onResume();
    }

    void openExternal(String url) {
        if (openingPage || isFinishing() || isDestroyed()) return;
        openingPage = true;
        try {
            Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(i);
        } catch (ActivityNotFoundException e) {
            openingPage = false;
            openInApp(url);
        } catch (Exception e) {
            openingPage = false;
            Toast.makeText(this, "打开失败: " + e.getMessage(), Toast.LENGTH_SHORT).show();
        }
    }

    void openInApp(String url) {
        if (openingPage || isFinishing() || isDestroyed()) return;
        openingPage = true;
        try {
            Intent i = new Intent(this, WebActivity.class);
            i.putExtra("url", url);
            startActivity(i);
        } catch (RuntimeException e) {
            openingPage = false;
            Toast.makeText(this, "打开失败: " + e.getMessage(), Toast.LENGTH_SHORT).show();
        }
    }

    private String errJson(String msg) {
        try { return new JSONObject().put("ok", false).put("error", msg == null ? "未知错误" : msg).toString(); }
        catch (Exception e) { return "{\"ok\":false,\"error\":\"未知错误\"}"; }
    }

    private void callJsVersionResult(String resultJson) {
        String js = "window.__versionImportResult && window.__versionImportResult(" + JSONObject.quote(resultJson == null ? "{}" : resultJson) + ")";
        mainHandler.post(() -> { if (webView != null) webView.evaluateJavascript(js, null); });
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == REQ_VERSION_ZIP) {
            if (resultCode != RESULT_OK || data == null || data.getData() == null) {
                callJsVersionResult(errJson("已取消选择文件"));
                return;
            }
            final Uri uri = data.getData();
            Toast.makeText(this, "正在导入 SillyTavern 版本 ZIP，请稍候…", Toast.LENGTH_SHORT).show();
            executor.execute(() -> {
                String r = TavernManager.installVersionZip(MainActivity.this, uri).toString();
                callJsVersionResult(r);
            });
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void clearPageCallbacks() {
        pendingMicRequest = null;
    }

    @Override
    protected void onDestroy() {
        serviceCommands.shutdown();
        executor.shutdownNow();
        super.onDestroy();
    }

    private void handleWebPermissionRequest(PermissionRequest request) {
        if (request == null) return;
        boolean wantsAudio = false;
        String[] res = request.getResources();
        if (res != null) {
            for (String r : res) if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(r)) wantsAudio = true;
        }
        if (!wantsAudio) { request.deny(); return; }
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
            request.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});
        } else {
            pendingMicRequest = request;
            requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, REQ_MIC);
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQ_MIC) {
            PermissionRequest req = pendingMicRequest;
            pendingMicRequest = null;
            if (req == null) return;
            boolean ok = grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED;
            if (ok) req.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});
            else req.deny();
        }
    }

    private String dispatch(String method, String payloadJson) {
        JSONObject payload = new JSONObject();
        try {
            if (payloadJson != null && !payloadJson.isEmpty()) payload = new JSONObject(payloadJson);
        } catch (Exception ignored) {}

        JSONObject res = new JSONObject();
        try {
            switch (method) {
                case "getStatus":
                    return TavernManager.getStatus().toString();
                case "startTavern":
                    return TavernService.start(this).toString();
                case "stopTavern":
                    TavernService.stop(this);
                    return TavernManager.getStatus().toString();
                case "openTavernBrowser":
                    if (!TavernManager.getStatus().optJSONObject("state").optBoolean("ready")) {
                        res.put("ok", false);
                        res.put("error", "SillyTavern 尚未就绪，请先启动并等待完成");
                        return res.toString();
                    }
                    mainHandler.post(() -> openExternal(TavernManager.getLocalUrl()));
                    res.put("ok", true);
                    return res.toString();
                case "openTavernInApp":
                    if (!TavernManager.getStatus().optJSONObject("state").optBoolean("ready")) {
                        res.put("ok", false);
                        res.put("error", "SillyTavern 尚未就绪，请先启动并等待完成");
                        return res.toString();
                    }
                    mainHandler.post(() -> openInApp(TavernManager.getLocalUrl()));
                    res.put("ok", true);
                    return res.toString();
                case "openPixelTavern": {
                    String mode = payload.optString("mode", "inapp");
                    if ("external".equals(mode)) {
                        mainHandler.post(() -> openExternal(PIXEL_TAVERN_URL));
                    } else {
                        mainHandler.post(() -> openInApp(PIXEL_TAVERN_URL));
                    }
                    res.put("ok", true);
                    return res.toString();
                }
                case "openUrl": {
                    String url = payload.optString("url", PIXEL_TAVERN_URL);
                    String mode = payload.optString("mode", "inapp");
                    if ("external".equals(mode)) mainHandler.post(() -> openExternal(url));
                    else mainHandler.post(() -> openInApp(url));
                    res.put("ok", true);
                    return res.toString();
                }
                case "configureApi": {
                    JSONObject r = TavernManager.configureApi(
                            payload.optString("baseUrl", ""),
                            payload.optString("apiKey", ""),
                            payload.optString("model", ""));
                    return r.toString();
                }
                case "exitApp":
                    TavernService.stop(this);
                    mainHandler.postDelayed(() -> {
                        try {
                            finishAffinity();
                            Process.killProcess(Process.myPid());
                        } catch (Exception ignored) {}
                    }, 250);
                    res.put("ok", true);
                    return res.toString();

                // ── 像素酒馆账号 ──
                case "ptLogin": {
                    JSONObject r = PixelTavernManager.login(payload.optString("username", ""), payload.optString("password", ""));
                    return r.toString();
                }
                case "ptSessionStatus": {
                    JSONObject account = PixelTavernManager.sessionStatus();
                    res.put("ok", true);
                    res.put("account", account);
                    return res.toString();
                }
                case "ptLogout":
                    return PixelTavernManager.logout().toString();

                // ── 角色卡集市 ──
                case "ptMarketList":
                    return PixelTavernManager.marketList(payload).toString();
                case "ptMarketMeta":
                    return PixelTavernManager.marketMeta(payload).toString();
                case "ptMarketDetail":
                    return PixelTavernManager.marketDetail(payload).toString();
                case "ptMarketFullCard":
                    return PixelTavernManager.marketFullCard(payload).toString();
                case "ptMarketDownloadCard":
                    return PixelTavernManager.marketDownloadCard(payload).toString();
                case "ptMarketImport":
                    return PixelTavernManager.marketImport(payload).toString();
                case "ptMarketImportedMap": {
                    res.put("ok", true);
                    res.put("map", PixelTavernManager.importedMap());
                    return res.toString();
                }
                case "ptMarketExistingCharacters": {
                    res.put("ok", true);
                    res.put("characters", PixelTavernManager.existingCharacters());
                    return res.toString();
                }
                case "ptMarketUnimport": {
                    JSONArray removed = PixelTavernManager.unimport(
                            payload.optString("slug", ""),
                            payload.optString("cardName", ""),
                            payload.optBoolean("removeWorldbook", true),
                            payload.optBoolean("removeRegex", true),
                            payload.optBoolean("removePreset", true));
                    res.put("ok", true);
                    res.put("removed", removed);
                    return res.toString();
                }
                case "ptMyResources":
                    return PixelTavernManager.listMyResources().toString();
                case "ptListPlugins":
                    return PixelTavernManager.listFeaturedPlugins().toString();
                case "ptInstallPlugin":
                    return PixelTavernManager.installFeaturedPlugin(payload.optString("id", ""), payload.optBoolean("global", false)).toString();
                case "ptRemovePlugin":
                    return PixelTavernManager.removeFeaturedPlugin(payload.optString("id", ""), payload.optString("scope", "")).toString();
                case "ptFetchImage": {
                    String dataUrl = PixelTavernManager.fetchImage(payload.optString("url", ""));
                    res.put("ok", true);
                    res.put("dataUrl", dataUrl);
                    return res.toString();
                }

                // ── API 供应商 ──
                case "ptListProviders": {
                    JSONObject store = PixelTavernManager.listProviders();
                    store.put("ok", true);
                    return store.toString();
                }
                case "ptSaveProvider":
                    return PixelTavernManager.saveProvider(payload.optJSONObject("provider") == null ? payload : payload.optJSONObject("provider")).toString();
                case "ptDeleteProvider":
                    return PixelTavernManager.deleteProvider(payload.optString("id", "")).toString();
                case "ptSetActiveProvider":
                    return PixelTavernManager.setActiveProvider(payload.optString("id", "")).toString();
                case "ptApplyProvider":
                    return PixelTavernManager.applyProvider(payload.optString("id", "")).toString();
                case "ptFetchProviderModels":
                    return PixelTavernManager.fetchProviderModels(payload).toString();
                case "ptTestProvider":
                    return PixelTavernManager.fetchProviderModels(payload).toString();

                // ── SillyTavern 多版本管理 ──
                case "getTavernVersions":
                    return TavernManager.listVersions().toString();
                case "setTavernVersion":
                    return TavernManager.setActiveVersion(payload.optString("version", "")).toString();
                case "deleteTavernVersion":
                    return TavernManager.deleteVersion(payload.optString("version", "")).toString();
                case "listOnlineTavernVersions":
                    return TavernManager.listOnlineVersions().toString();
                case "downloadTavernVersion":
                    return TavernManager.downloadOnlineVersion(payload).toString();
                case "getVersionDownloadProgress":
                    return TavernManager.getOnlineDownloadProgress().toString();
                case "checkAppUpdate":
                    return AppUpdateManager.checkUpdate(this).toString();
                case "getAppUpdateProgress":
                    return AppUpdateManager.getProgress().toString();
                case "downloadAppUpdate":
                    return AppUpdateManager.downloadAndInstall(this, payload).toString();
                case "listUiThemes":
                    return UiThemeManager.list(this).toString();
                case "applyUiTheme":
                    return UiThemeManager.apply(this, payload.optString("variantId", "")).toString();
                case "pickTavernVersionZip": {
                    mainHandler.post(() -> {
                        try {
                            Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                            i.addCategory(Intent.CATEGORY_OPENABLE);
                            i.setType("*/*");
                            i.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"application/zip", "application/x-zip-compressed", "application/octet-stream"});
                            startActivityForResult(i, REQ_VERSION_ZIP);
                        } catch (Exception e) {
                            callJsVersionResult(errJson("无法打开文件选择器: " + e.getMessage()));
                        }
                    });
                    res.put("ok", true);
                    res.put("started", true);
                    return res.toString();
                }

                default:
                    res.put("ok", false);
                    res.put("error", "未知方法: " + method);
                    return res.toString();
            }
        } catch (Throwable t) {
            try {
                res.put("ok", false);
                res.put("error", t.getMessage() == null ? t.toString() : t.getMessage());
            } catch (Exception ignored) {}
            return res.toString();
        }
    }

    public class AndroidBridge {
        private final WebView owner;
        AndroidBridge(WebView owner) { this.owner = owner; }

        @JavascriptInterface
        public String call(String method, String payloadJson) {
            return owner == webView ? dispatch(method, payloadJson) : errJson("页面已关闭");
        }

        /** 异步桥接：网络/文件类方法不阻塞 WebView UI 线程 */
        @JavascriptInterface
        public void callAsync(String method, String payloadJson, String callbackId) {
            if (owner != webView) return;
            boolean lifecycle = "startTavern".equals(method) || "stopTavern".equals(method)
                    || "getStatus".equals(method) || "exitApp".equals(method)
                    || "openTavernBrowser".equals(method) || "openTavernInApp".equals(method);
            try {
                (lifecycle ? serviceCommands : executor).execute(() -> {
                    if (owner != webView) return;
                    String result = dispatch(method, payloadJson);
                    String js = "window.__nativeAsyncResolve && window.__nativeAsyncResolve("
                            + JSONObject.quote(callbackId == null ? "" : callbackId) + ", "
                            + JSONObject.quote(result) + ")";
                    // A recreated page reuses callback IDs. Never deliver an old result to it.
                    mainHandler.post(() -> {
                        if (owner == webView) owner.evaluateJavascript(js, null);
                    });
                });
            } catch (java.util.concurrent.RejectedExecutionException ignored) {
                // Activity teardown raced a final JS callback.
            }
        }
    }
}
