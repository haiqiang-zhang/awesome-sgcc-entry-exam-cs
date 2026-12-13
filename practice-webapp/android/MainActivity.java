package io.github.haiqiangzhang.sgccpractice;

import android.app.Activity;
import android.content.Context;
import android.net.Uri;
import android.os.Bundle;
import android.util.Log;
import android.view.Gravity;
import android.webkit.CookieManager;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.TextView;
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
    private WebView web;
    private TextView message;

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
        getWindow().getDecorView().setOnApplyWindowInsetsListener((view, insets) -> {
            view.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
                    insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            return insets.consumeSystemWindowInsets();
        });
        message = new TextView(this);
        message.setGravity(Gravity.CENTER);
        message.setText("正在加载本地题库，首次打开需要一点时间…");
        setContentView(message);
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
        CookieManager cookies = CookieManager.getInstance();
        cookies.setAcceptCookie(true);
        cookies.setCookie(origin, "sgcc_session=" + token + "; HttpOnly; Path=/; SameSite=Strict", ok -> {
            if (isDestroyed() || isFinishing()) return;
            if (!ok) {
                message.setText("无法建立本地会话，请重启应用。");
                return;
            }
            setContentView(web);
            web.loadUrl(origin + "/");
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
