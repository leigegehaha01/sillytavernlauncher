package com.tavern.launcher.mobile;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;

public class TavernService extends Service {
    private static final String CHANNEL_ID = "tavern_st_running";
    private static final int NOTIFICATION_ID = 11451;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private volatile boolean workStarted = false;
    private String notifTitle = "正在准备 SillyTavern…";
    private String notifText = "请稍候";

    public static void start(Context ctx) {
        Intent intent = new Intent(ctx, TavernService.class);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            ctx.startForegroundService(intent);
        } else {
            ctx.startService(intent);
        }
    }

    public static void stop(Context ctx) {
        ctx.stopService(new Intent(ctx, TavernService.class));
    }

    @Override
    public void onCreate() {
        super.onCreate();
        TavernManager.init(this);
        createChannel();
        startForeground(NOTIFICATION_ID, buildNotification(notifTitle, notifText));
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (!workStarted) {
            workStarted = true;
            Thread t = new Thread(new ThreadGroup("tavern-service"), () -> TavernManager.startInService(getApplicationContext(), TavernService.this), "st-service", 4L * 1024L * 1024L);
            t.start();
        }
        return START_NOT_STICKY;
    }

    private void createChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            NotificationChannel ch = new NotificationChannel(CHANNEL_ID, "SillyTavern 本地服务", NotificationManager.IMPORTANCE_LOW);
            ch.setDescription("本地 SillyTavern 运行状态与启动进度");
            ch.setShowBadge(false);
            if (nm != null) nm.createNotificationChannel(ch);
        }
    }

    private Notification buildNotification(String title, String text) {
        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) piFlags |= PendingIntent.FLAG_IMMUTABLE;
        PendingIntent pi = PendingIntent.getActivity(this, 0, openIntent, piFlags);
        Notification.Builder b;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            b = new Notification.Builder(this, CHANNEL_ID);
        } else {
            b = new Notification.Builder(this);
        }
        b.setContentTitle(title)
                .setContentText(text)
                .setSmallIcon(R.mipmap.ic_launcher)
                .setContentIntent(pi)
                .setOngoing(true)
                .setOnlyAlertOnce(true);
        return b.build();
    }

    public void updateNotification(String title, String text) {
        notifTitle = title;
        notifText = text;
        mainHandler.post(() -> {
            try {
                NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                if (nm != null) nm.notify(NOTIFICATION_ID, buildNotification(title, text));
            } catch (Exception ignored) {}
        });
    }

    @Override
    public void onDestroy() {
        try {
            TavernManager.markStoppedForService();
        } catch (Throwable ignored) {}
        super.onDestroy();
        // Node runtime 在独立 :tavern 进程中运行；销毁服务时结束该进程以彻底关闭 Node 线程，
        // 同时主界面进程保留，下次启动会创建全新的 :tavern 进程重新初始化 V8。
        try {
            android.os.Process.killProcess(android.os.Process.myPid());
        } catch (Throwable ignored) {}
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
