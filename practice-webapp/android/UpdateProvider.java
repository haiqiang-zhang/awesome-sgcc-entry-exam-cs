package io.github.haiqiangzhang.sgccpractice;

import android.app.Activity;
import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import android.provider.Settings;
import android.widget.Toast;

import java.io.File;
import java.io.FileNotFoundException;
import java.util.Arrays;
import java.util.regex.Pattern;

// Non-exported. Only grant the system installer read access to the selected APK.
public final class UpdateProvider extends ContentProvider {
    static final String ROUTE = "/native/install/";
    static final int ALLOW_INSTALL = 12;
    private static final String TYPE = "application/vnd.android.package-archive";
    private static final Pattern VERSION = Pattern.compile("[0-9]{1,3}\\.[0-9]{1,3}\\.[0-9]{1,3}");

    private static Uri uri(Context context, String version) {
        return Uri.parse("content://" + context.getPackageName() + ".updates/" + version);
    }

    private static File apk(Context context, Uri uri) throws FileNotFoundException {
        String version = uri.getLastPathSegment();
        if (version == null || !VERSION.matcher(version).matches() || !uri(context, version).equals(uri))
            throw new FileNotFoundException();
        File dir = new File(context.getFilesDir(), "updates");
        return new File(dir, "SGCC-Practice-" + version + "-Android.apk");
    }

    static boolean requestAccess(Activity activity) {
        if (activity.getPackageManager().canRequestPackageInstalls()) return true;
        try {
            activity.startActivityForResult(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:" + activity.getPackageName())), ALLOW_INSTALL);
        } catch (RuntimeException e) {
            Toast.makeText(activity, "请在系统设置中允许 SGCC 刷题安装应用。", Toast.LENGTH_LONG).show();
        }
        return false;
    }

    @SuppressWarnings("deprecation") // GET_SIGNATURES also works on Android 8.
    static void install(Activity activity, String version) {
        if (version == null || !VERSION.matcher(version).matches()) return;
        Uri uri = uri(activity, version);
        new Thread(() -> {
            try {
                PackageManager pm = activity.getPackageManager();
                PackageInfo current = pm.getPackageInfo(activity.getPackageName(), PackageManager.GET_SIGNATURES);
                PackageInfo next = pm.getPackageArchiveInfo(apk(activity, uri).getPath(), PackageManager.GET_SIGNATURES);
                if (next == null || !current.packageName.equals(next.packageName)
                        || !version.equals(next.versionName) || next.versionCode <= current.versionCode
                        || next.signatures == null || next.signatures.length == 0
                        || !Arrays.equals(current.signatures, next.signatures))
                    throw new SecurityException();
                activity.runOnUiThread(() -> {
                    if (activity.isDestroyed() || activity.isFinishing()) return;
                    try {
                        activity.startActivity(new Intent(Intent.ACTION_VIEW)
                                .setDataAndType(uri, TYPE).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION));
                    } catch (RuntimeException e) {
                        Toast.makeText(activity, "无法打开系统安装程序，请检查安装权限。", Toast.LENGTH_LONG).show();
                    }
                });
            } catch (Exception e) {
                activity.runOnUiThread(() -> Toast.makeText(activity,
                        "安装包校验失败，请重新下载。", Toast.LENGTH_LONG).show());
            }
        }, "sgcc-verify-update").start();
    }

    @Override public boolean onCreate() { return true; }
    @Override public String getType(Uri uri) { return TYPE; }
    @Override public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        if (!"r".equals(mode)) throw new FileNotFoundException();
        return ParcelFileDescriptor.open(apk(getContext(), uri), ParcelFileDescriptor.MODE_READ_ONLY);
    }
    @Override public Cursor query(Uri uri, String[] projection, String selection, String[] args, String sort) {
        try {
            File file = apk(getContext(), uri);
            String[] fields = projection == null
                    ? new String[] { OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE } : projection;
            MatrixCursor result = new MatrixCursor(fields);
            MatrixCursor.RowBuilder row = result.newRow();
            for (String field : fields)
                row.add(OpenableColumns.DISPLAY_NAME.equals(field) ? file.getName()
                        : OpenableColumns.SIZE.equals(field) ? file.length() : null);
            return result;
        } catch (FileNotFoundException e) { return null; }
    }
    @Override public Uri insert(Uri uri, ContentValues values) { throw new UnsupportedOperationException(); }
    @Override public int delete(Uri uri, String selection, String[] args) { throw new UnsupportedOperationException(); }
    @Override public int update(Uri uri, ContentValues values, String selection, String[] args) { throw new UnsupportedOperationException(); }
}
