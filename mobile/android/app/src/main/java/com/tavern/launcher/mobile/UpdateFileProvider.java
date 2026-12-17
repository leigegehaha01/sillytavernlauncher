package com.tavern.launcher.mobile;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.net.Uri;
import android.os.Environment;
import android.os.ParcelFileDescriptor;

import java.io.File;
import java.io.FileNotFoundException;

/** 仅用于把下载到应用私有下载目录的更新 APK 以 content:// 形式提供给系统安装器读取 */
public class UpdateFileProvider extends ContentProvider {
    public static File updateDir(Context ctx) {
        File dir = null;
        try {
            File base = ctx.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
            if (base != null) dir = new File(base, "更新");
        } catch (Exception ignored) {}
        if (dir == null) dir = new File(ctx.getFilesDir(), "updates");
        if (!dir.exists()) dir.mkdirs();
        return dir;
    }

    public static Uri uriFor(Context ctx, File file) {
        return Uri.parse("content://" + ctx.getPackageName() + ".updatefileprovider/" + Uri.encode(file.getName()));
    }

    @Override
    public boolean onCreate() { return true; }

    @Override
    public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        Context ctx = getContext();
        if (ctx == null) throw new FileNotFoundException("no context");
        String name = uri.getLastPathSegment();
        if (name == null) throw new FileNotFoundException("no file");
        name = Uri.decode(name);
        if (name.contains("/") || name.contains("..")) throw new FileNotFoundException("bad name");
        File dir;
        try {
            dir = updateDir(ctx);
            File file = new File(dir, name);
            if (!file.isFile()) throw new FileNotFoundException(name);
            String dirPath = dir.getCanonicalPath();
            String filePath = file.getCanonicalPath();
            if (!filePath.startsWith(dirPath + File.separator)) throw new FileNotFoundException("bad path");
            return ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY);
        } catch (FileNotFoundException e) {
            throw e;
        } catch (Exception e) {
            throw new FileNotFoundException(e.getMessage());
        }
    }

    @Override public String getType(Uri uri) { return "application/vnd.android.package-archive"; }
    @Override public Cursor query(Uri uri, String[] projection, String selection, String[] selectionArgs, String sortOrder) { return null; }
    @Override public Uri insert(Uri uri, ContentValues values) { return null; }
    @Override public int delete(Uri uri, String selection, String[] selectionArgs) { return 0; }
    @Override public int update(Uri uri, ContentValues values, String selection, String[] selectionArgs) { return 0; }
}
