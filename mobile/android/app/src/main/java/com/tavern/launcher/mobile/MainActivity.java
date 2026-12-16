package com.tavern.launcher.mobile;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Context;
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
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import org.json.JSONObject;

public class MainActivity extends Activity {
    private static final String PIXEL_TAVERN_URL = "https://chat.xstavern.com/";
    private WebView webView;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().setStatusBarColor(Color.parseColor("#120c08"));
        getWindow().setNavigationBarColor(Color.parseColor("#120c08"));
        TavernManager.init(this);

        if (Build.VERSION.SDK_INT >= 33) {
            if (checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 1001);
            }
        }

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor("#120c08"));
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.KITKAT_WATCH) {
            root.setOnApplyWindowInsetsListener((v, insets) -> {
                int top = insets.getSystemWindowInsetTop();
                int bottom = insets.getSystemWindowInsetBottom();
                v.setPadding(0, top, 0, bottom);
                return insets;
            });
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
        s.setUserAgentString(s.getUserAgentString() + " TavernLauncherMobile/3.0.0");

        webView.setWebChromeClient(new WebChromeClient());
        webView.setWebViewClient(new WebViewClient() {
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
        webView.addJavascriptInterface(new AndroidBridge(this), "AndroidBridge");
        root.addView(webView, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(root);
        webView.loadUrl("file:///android_asset/www/index.html");
    }

    void openExternal(String url) {
        try {
            Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(i);
        } catch (ActivityNotFoundException e) {
            openInApp(url);
        } catch (Exception e) {
            Toast.makeText(this, "打开失败: " + e.getMessage(), Toast.LENGTH_SHORT).show();
        }
    }

    void openInApp(String url) {
        Intent i = new Intent(this, WebActivity.class);
        i.putExtra("url", url);
        startActivity(i);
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
    protected void onDestroy() {
        if (webView != null) {
            webView.removeJavascriptInterface("AndroidBridge");
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }

    public class AndroidBridge {
        private final Context ctx;
        AndroidBridge(Context ctx) { this.ctx = ctx; }

        @JavascriptInterface
        public String call(String method, String payloadJson) {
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
                        TavernService.start(ctx);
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
                        TavernService.stop(ctx);
                        mainHandler.postDelayed(() -> {
                            try {
                                finishAffinity();
                                Process.killProcess(Process.myPid());
                            } catch (Exception ignored) {}
                        }, 250);
                        res.put("ok", true);
                        return res.toString();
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
    }
}
