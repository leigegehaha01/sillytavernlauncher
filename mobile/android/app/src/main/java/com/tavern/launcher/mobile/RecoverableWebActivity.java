package com.tavern.launcher.mobile;

import android.app.Activity;
import android.graphics.Color;
import android.os.SystemClock;
import android.util.Log;
import android.view.Gravity;
import android.view.ViewGroup;
import android.webkit.WebView;
import android.widget.Button;
import android.widget.FrameLayout;

/**
 * Launcher and ST may share one WebView renderer. Every attached WebView
 * must acknowledge its loss, or Android terminates the whole UI process.
 */
abstract class RecoverableWebActivity extends Activity {
    protected FrameLayout root;
    protected volatile WebView webView;
    private boolean resumed;
    private boolean pendingRecovery;
    private long recoveredAt;

    protected final void showPage() {
        root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor("#120c08"));
        MainActivity.applySystemBarInsets(root);
        setContentView(root);
        createPage();
    }

    protected abstract void createPage();
    protected abstract void clearPageCallbacks();

    protected final boolean rendererGone(WebView view, boolean crashed) {
        if (view != webView) return true;
        Log.w("TavernWebView", getClass().getSimpleName() + (crashed ? " renderer crashed" : " renderer reclaimed"));
        disposePage(true);
        if (isFinishing() || isDestroyed()) return true;
        // Don't loop indefinitely if the same page repeatedly crashes WebView.
        if (recoveredAt > 0 && SystemClock.elapsedRealtime() - recoveredAt < 15_000) {
            Button retry = new Button(this);
            retry.setText("页面进程已停止，点此重新打开");
            retry.setOnClickListener(v -> {
                root.removeView(retry);
                pendingRecovery = true;
                recoverIfVisible();
            });
            root.addView(retry, new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.CENTER));
        } else {
            pendingRecovery = true;
            // Let the other affected WebViews detach before recreating any of them.
            root.post(this::recoverIfVisible);
        }
        return true;
    }

    private void recoverIfVisible() {
        if (!pendingRecovery || !resumed || isFinishing() || isDestroyed()) return;
        pendingRecovery = false;
        recoveredAt = SystemClock.elapsedRealtime();
        createPage();
    }

    private void disposePage(boolean rendererGone) {
        WebView old = webView;
        if (old == null) return;
        webView = null;
        clearPageCallbacks();
        root.removeView(old);
        if (!rendererGone) old.stopLoading();
        old.destroy();
    }

    @Override
    protected void onResume() {
        super.onResume();
        resumed = true;
        recoverIfVisible();
    }

    @Override
    protected void onPause() {
        resumed = false;
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        pendingRecovery = false;
        disposePage(false);
        super.onDestroy();
    }
}
