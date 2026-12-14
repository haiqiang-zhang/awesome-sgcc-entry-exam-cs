package io.github.haiqiangzhang.sgccpractice;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.Log;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.CookieManager;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.TextView;
import android.widget.Toast;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.IOException;
import java.nio.file.Files;
import java.util.concurrent.CompletableFuture;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import org.json.JSONObject;

public final class MainActivity extends Activity {
    private static native int startNode(String directory);
    // node::Start is supported once per process. Recreated activities reuse it.
    private static CompletableFuture<JSONObject> startup;
    private FrameLayout content;
    private WebView web;
    private TextView message;
    private static final int BACKUP = 10, EXPORT = 11;

    private static void removeTree(File dir) throws IOException {
        File[] children = dir.listFiles();
        if (children != null) for (File child : children) removeTree(child);
        Files.deleteIfExists(dir.toPath());
    }

    private static void unpack(Context context, File home) throws Exception {
        // Only replace bundled files. The sibling study/ directory survives updates.
        File site = new File(home, "site");
        String version = Long.toString(context.getPackageManager()
                .getPackageInfo(context.getPackageName(), 0).lastUpdateTime);
        if (new File(site, version).isFile()) return;
        File temp = new File(home, "unpack");
        removeTree(temp);
        Files.createDirectories(temp.toPath());
        try (ZipInputStream input = new ZipInputStream(context.getAssets().open("site.zip"))) {
            ZipEntry entry;
            while ((entry = input.getNextEntry()) != null) {
                File dest = new File(temp, entry.getName());
                if (!dest.toPath().normalize().startsWith(temp.toPath()))
                    throw new IOException("Invalid asset path");
                if (entry.isDirectory()) continue;
                Files.createDirectories(dest.getParentFile().toPath());
                Files.copy(input, dest.toPath());
            }
        }
        Files.createFile(new File(temp, version).toPath());
        removeTree(site);
        Files.move(temp.toPath(), site.toPath());
    }

    private static void boot(Context context) {
        try {
            File home = context.getFilesDir();
            File ready = new File(home, "ready.json");
            Files.deleteIfExists(ready.toPath());
            unpack(context, home);
            System.loadLibrary("sgcc");
            Thread runtime = new Thread(null, () -> {
                int status = startNode(home.getAbsolutePath());
                startup.completeExceptionally(new IOException("Node exited " + status));
            }, "sgcc-runtime", 8 * 1024 * 1024);
            runtime.start();
            for (int i = 0; i < 1800 && !startup.isDone(); i++) {
                if (ready.isFile()) {
                    JSONObject session = new JSONObject(new String(Files.readAllBytes(ready.toPath()), "UTF-8"));
                    Files.delete(ready.toPath());
                    if (session.optBoolean("failed")) throw new IOException("Could not load questions");
                    startup.complete(session);
                    return;
                }
                Thread.sleep(100);
            }
            startup.completeExceptionally(new IOException("Startup timed out"));
        } catch (Throwable error) {
            startup.completeExceptionally(error);
        }
    }

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        content = new FrameLayout(this);
        content.setBackgroundColor(Color.WHITE);
        if (Build.VERSION.SDK_INT >= 30) {
            // Android 15 enforces edge-to-edge. Keep both screens inside the same
            // safe area, without replacing the system decor's insets listener.
            getWindow().setDecorFitsSystemWindows(false);
            content.setOnApplyWindowInsetsListener((view, insets) -> {
                Insets safe = insets.getInsets(WindowInsets.Type.systemBars()
                        | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                view.setPadding(safe.left, safe.top, safe.right, safe.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        message = new TextView(this);
        message.setGravity(Gravity.CENTER);
        message.setText("正在加载本地题库，首次打开需要一点时间…");
        content.addView(message);
        setContentView(content);
        if (startup == null) {
            startup = new CompletableFuture<>();
            Context context = getApplicationContext();
            new Thread(() -> boot(context), "sgcc-init").start();
        }
        startup.whenComplete((session, error) -> runOnUiThread(() -> {
            if (isDestroyed() || isFinishing()) return;
            if (error != null) {
                Log.e("SGCC", "Startup failed", error);
                message.setText("无法加载本地题库，请检查剩余存储空间并重启应用。");
                return;
            }
            showSite(session.optString("origin"), session.optString("token"));
        }));
    }

    @Override public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (!hasFocus) return;
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController bars = getWindow().getInsetsController();
            if (bars == null) return;
            int light = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                    | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            bars.setSystemBarsAppearance(light, light);
            bars.show(WindowInsets.Type.systemBars());
        } else {
            getWindow().getDecorView().setSystemUiVisibility(
                    View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        }
    }

    private void showSite(String origin, String token) {
        web = new WebView(this);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setAllowFileAccess(false);
        web.getSettings().setAllowContentAccess(false);
        web.setWebViewClient(new WebViewClient() {
            private boolean local(Uri url) {
                return "http".equals(url.getScheme()) && origin.equals("http://" + url.getEncodedAuthority());
            }
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return !local(request.getUrl());
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                if (local(request.getUrl())) return null;
                return new WebResourceResponse("text/plain", "utf-8", new ByteArrayInputStream(new byte[0]));
            }
        });
        web.setDownloadListener((url, userAgent, disposition, type, length) -> {
            boolean backup = url.equals(origin + "/api/backup");
            if (!backup && !url.equals(origin + "/api/export")) return;
            Intent picker = new Intent(Intent.ACTION_CREATE_DOCUMENT)
                    .addCategory(Intent.CATEGORY_OPENABLE)
                    .setType(backup ? "application/octet-stream" : "application/json")
                    .putExtra(Intent.EXTRA_TITLE, backup ? "sgcc-study.sqlite" : "sgcc-study.json");
            startActivityForResult(picker, backup ? BACKUP : EXPORT);
        });
        CookieManager cookies = CookieManager.getInstance();
        cookies.setAcceptCookie(true);
        cookies.setCookie(origin, "sgcc_session=" + token + "; HttpOnly; Path=/; SameSite=Strict", ok -> {
            if (isDestroyed() || isFinishing()) return;
            if (!ok) {
                message.setText("无法建立本地会话，请重启应用。");
                return;
            }
            content.removeView(message);
            content.addView(web);
            web.loadUrl(origin + "/");
        });
    }

    @Override protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        if ((code != BACKUP && code != EXPORT) || result != RESULT_OK ||
                data == null || data.getData() == null) return;
        Uri destination = data.getData();
        startup.thenAcceptAsync(session -> {
            HttpURLConnection connection = null;
            try {
                String path = code == BACKUP ? "/api/backup" : "/api/export";
                connection = (HttpURLConnection) new URL(session.optString("origin") + path).openConnection();
                connection.setInstanceFollowRedirects(false);
                connection.setRequestProperty("Cookie", "sgcc_session=" + session.optString("token"));
                if (connection.getResponseCode() != 200) throw new IOException("Export failed");
                try (InputStream in = connection.getInputStream();
                     OutputStream out = getContentResolver().openOutputStream(destination)) {
                    if (out == null) throw new IOException("No output stream");
                    byte[] buffer = new byte[65536];
                    int size;
                    while ((size = in.read(buffer)) != -1) out.write(buffer, 0, size);
                }
                runOnUiThread(() -> Toast.makeText(this, "文件已保存", Toast.LENGTH_SHORT).show());
            } catch (IOException | SecurityException error) {
                runOnUiThread(() -> Toast.makeText(this, "保存失败，请重试", Toast.LENGTH_SHORT).show());
            } finally {
                if (connection != null) connection.disconnect();
            }
        });
    }

    @Override public void onBackPressed() {
        if (web != null && web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    @Override protected void onDestroy() {
        if (web != null) web.destroy();
        super.onDestroy();
    }
}
