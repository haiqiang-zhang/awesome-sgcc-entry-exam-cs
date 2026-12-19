package io.github.haiqiangzhang.sgccpractice;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Insets;
import android.graphics.Matrix;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.Log;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.CookieManager;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.ImageView;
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
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import org.json.JSONObject;

public final class MainActivity extends Activity {
    private static native int startNode(String directory);
    // node::Start is supported once per process. Recreated activities reuse it.
    private static CompletableFuture<JSONObject> startup;
    private static final Pattern QUESTION_LINK =
            Pattern.compile("sgcc-practice://question/(q-[0-9]{6,32})");
    private String pendingQuestion;
    private String pendingUpdate;
    private boolean pageReady;
    private FrameLayout content;
    private WebView web;
    private View loading;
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

    private void showLoading() {
        loading = getLayoutInflater().inflate(R.layout.launch, content, false);
        ImageView landscape = loading.findViewById(R.id.launch_landscape);
        // The towers are on the right. Fit the sky below the text, even
        // when the screen rotates, without stretching the illustration.
        landscape.addOnLayoutChangeListener((view, left, top, right, bottom, oldL, oldT, oldR, oldB) -> {
            int width = right - left, height = bottom - top;
            // A narrow strip of scaled-down towers is distracting in split screen.
            if (height < 64 * getResources().getDisplayMetrics().density) {
                landscape.setVisibility(View.INVISIBLE);
                return;
            }
            landscape.setVisibility(View.VISIBLE);
            int w = landscape.getDrawable().getIntrinsicWidth();
            int h = landscape.getDrawable().getIntrinsicHeight();
            float scale = Math.min(width * 1.5f / w, (float) height / h);
            Matrix matrix = new Matrix();
            matrix.setScale(scale, scale);
            matrix.postTranslate(width - w * scale, height - h * scale);
            landscape.setImageMatrix(matrix);
        });
        content.addView(loading);
    }

    private void showError(String reason) {
        loading.findViewById(R.id.launch_progress).setVisibility(View.GONE);
        TextView status = loading.findViewById(R.id.launch_status);
        status.setText(reason);
    }

    // Keep a single launch screen through HTML parsing and React startup.
    // Always release the cover if a slow page stays on its own loader.
    private void revealWhenReady() {
        if (loading == null || isDestroyed() || isFinishing()) return;
        web.evaluateJavascript("!document.querySelector('.launch-screen')", ready -> {
            if (loading == null || isDestroyed() || isFinishing()) return;
            if ("true".equals(ready)) {
                web.postVisualStateCallback(0, new WebView.VisualStateCallback() {
                    @Override public void onComplete(long requestId) { revealSite(); }
                });
            } else {
                web.postDelayed(this::revealWhenReady, 80);
            }
        });
    }

    private void revealSite() {
        if (loading == null || isDestroyed() || isFinishing()) return;
        View cover = loading;
        loading = null;
        cover.animate().alpha(0f).setDuration(160)
                .withEndAction(() -> content.removeView(cover)).start();
    }

    private void receiveLink(Intent intent) {
        if (intent == null || !Intent.ACTION_VIEW.equals(intent.getAction())
                || (intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return;
        // Validate the entire raw URI, including links sent via an explicit intent.
        // Never navigate the authenticated WebView to data supplied by the caller.
        String raw = intent.getDataString();
        if (raw == null) return;
        Matcher match = QUESTION_LINK.matcher(raw);
        if (!match.matches()) return;
        pendingQuestion = match.group(1);
        dispatchQuestion();
    }

    private void dispatchQuestion() {
        if (!pageReady || pendingQuestion == null) return;
        String id = pendingQuestion;
        pendingQuestion = null;
        // The app can ask before leaving an exam or discarding edits. Only use
        // the hash fallback during startup, before the router has mounted.
        web.evaluateJavascript("if (typeof window.openSgccQuestion === 'function') {"
                + "window.openSgccQuestion('" + id + "');"
                + "} else if (!location.hash) { location.hash = '#/practice?id=" + id + "'; }", null);
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        receiveLink(intent);
    }

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        if (state == null) receiveLink(getIntent());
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
        showLoading();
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
                showError("无法加载本地题库，请检查剩余存储空间并重启应用。");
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
                Uri url = request.getUrl();
                if (local(url) && url.getPath().startsWith(UpdateProvider.ROUTE)) {
                    if (request.isForMainFrame() && request.hasGesture()
                            && view.getUrl() != null && local(Uri.parse(view.getUrl()))) {
                        String version = url.getPath().substring(UpdateProvider.ROUTE.length());
                        if (UpdateProvider.requestAccess(MainActivity.this))
                            UpdateProvider.install(MainActivity.this, version);
                        else pendingUpdate = version;
                    }
                    return true;
                }
                if (local(url)) return false;
                // Authentication happens only in the system browser. Never pass
                // the local WebView's cookie or an arbitrary external URL to it.
                if (request.isForMainFrame() && (
                        url.toString().startsWith("https://auth.openai.com/api/accounts/authorize?")
                        || url.toString().equals("https://chatgpt.com/settings/usage"))) {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, url).addCategory(Intent.CATEGORY_BROWSABLE));
                    } catch (ActivityNotFoundException error) {
                        Toast.makeText(MainActivity.this, "未找到可用的浏览器", Toast.LENGTH_LONG).show();
                    }
                }
                return true;
            }
            @Override public void onPageCommitVisible(WebView view, String url) {
                if (loading == null || !local(Uri.parse(url))) return;
                view.postDelayed(MainActivity.this::revealSite, 5000);
                revealWhenReady();
            }
            @Override public void onPageFinished(WebView view, String url) {
                if (!local(Uri.parse(url))) return;
                pageReady = true;
                dispatchQuestion();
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
                showError("无法建立本地会话，请重启应用。");
                return;
            }
            // Keep the animated loader visible until the WebView can paint.
            content.addView(web, 0);
            String hash = pendingQuestion == null ? "" : "#/practice?id=" + pendingQuestion;
            pendingQuestion = null;
            web.loadUrl(origin + "/" + hash);
        });
    }

    @Override protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        if (code == UpdateProvider.ALLOW_INSTALL) {
            if (getPackageManager().canRequestPackageInstalls())
                UpdateProvider.install(this, pendingUpdate);
            else
                Toast.makeText(this, "未授予安装权限，稍后可在设置中重试。", Toast.LENGTH_LONG).show();
            pendingUpdate = null;
            return;
        }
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
