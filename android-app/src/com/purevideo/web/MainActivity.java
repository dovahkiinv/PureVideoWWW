package com.purevideo.web;

import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.ConsoleMessage;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.ValueCallback;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

/**
 * Cienki wrapper na stronę PureVideo.
 *
 * Aplikacja ładuje zdalną stronę (dzięki temu aktualizacje są widoczne bez
 * nowego APK), a na Android TV otwiera ją w trybie telewizyjnym (?tv=1).
 * Odtwarzanie HLS obsługuje hls.js w WebView (MSE), więc nie potrzebujemy
 * natywnego odtwarzacza.
 */
public class MainActivity extends Activity {

    private static final String BASE_URL = "https://dovahkiinv.github.io/PureVideoWWW/";
    private static final String HOST = "dovahkiinv.github.io";

    private WebView webView;
    private FrameLayout rootLayout;
    private View fullscreenView;
    private WebChromeClient.CustomViewCallback fullscreenCallback;

    // diagnostyka: ostatnie komunikaty konsoli JS + informacja o WebView
    private final StringBuilder consoleLog = new StringBuilder();
    private boolean diagnosticsShown = false;
    private String currentUrl;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        requestWindowFeature(Window.FEATURE_NO_TITLE);
        getWindow().setFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON,
                WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        rootLayout = new FrameLayout(this);
        rootLayout.setBackgroundColor(Color.BLACK);

        webView = new WebView(this);
        webView.setBackgroundColor(Color.BLACK);
        rootLayout.addView(webView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(rootLayout);

        configureWebView();
        hideSystemBars();
        webView.loadUrl(startUrl());
    }

    private boolean isTelevision() {
        PackageManager pm = getPackageManager();
        return pm.hasSystemFeature(PackageManager.FEATURE_LEANBACK)
                || pm.hasSystemFeature("android.hardware.type.television")
                || pm.hasSystemFeature(PackageManager.FEATURE_TELEVISION);
    }

    private String startUrl() {
        return isTelevision() ? BASE_URL + "?tv=1" : BASE_URL;
    }

    @SuppressWarnings("deprecation")
    private void configureWebView() {
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setUserAgentString(settings.getUserAgentString() + " PureVideoApp/1.0"
                + (isTelevision() ? " AndroidTV" : ""));
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.KITKAT) {
            WebView.setWebContentsDebuggingEnabled(true);
        }

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (uri != null && HOST.equals(uri.getHost())) return false;
                openExternally(uri);
                return true;
            }

            @Override
            @SuppressWarnings("deprecation")
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                Uri uri = Uri.parse(url);
                if (uri != null && HOST.equals(uri.getHost())) return false;
                openExternally(uri);
                return true;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                currentUrl = url;
                // Dajemy stronie kilka sekund; jeśli React nie zamontował nic,
                // pokazujemy natywną diagnostykę (działa nawet przy błędzie JS).
                view.postDelayed(new Runnable() {
                    @Override
                    public void run() {
                        checkRendered(url);
                    }
                }, 5000);
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onShowCustomView(View view, CustomViewCallback callback) {
                if (fullscreenView != null) {
                    callback.onCustomViewHidden();
                    return;
                }
                fullscreenView = view;
                fullscreenCallback = callback;
                rootLayout.addView(view, new FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
                webView.setVisibility(View.GONE);
                hideSystemBars();
            }

            @Override
            public void onHideCustomView() {
                if (fullscreenView == null) return;
                rootLayout.removeView(fullscreenView);
                fullscreenView = null;
                webView.setVisibility(View.VISIBLE);
                if (fullscreenCallback != null) {
                    fullscreenCallback.onCustomViewHidden();
                    fullscreenCallback = null;
                }
            }

            @Override
            public View getVideoLoadingProgressView() {
                return null;
            }

            @Override
            public boolean onConsoleMessage(ConsoleMessage message) {
                if (message == null) return false;
                if (consoleLog.length() > 4000) consoleLog.setLength(0);
                consoleLog.append('[').append(message.messageLevel()).append("] ")
                        .append(message.message()).append('\n');
                return true;
            }
        });
    }

    private void openExternally(Uri uri) {
        if (uri == null) return;
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, uri));
        } catch (Exception ignored) {
            // brak przeglądarki — zostajemy w aplikacji
        }
    }

    private void checkRendered(String url) {
        if (webView == null || diagnosticsShown) return;
        webView.evaluateJavascript(
                "(function(){var r=document.getElementById('root');" +
                        "return r?String(r.children.length):'-1';})()",
                new ValueCallback<String>() {
                    @Override
                    public void onReceiveValue(String value) {
                        String cleaned = value == null ? "-1" : value.replace("\"", "").trim();
                        if (!"0".equals(cleaned) && !"-1".equals(cleaned)) return;
                        if (currentUrl == null) currentUrl = url;
                        showNativeDiagnostics("root children = " + cleaned);
                    }
                });
    }

    private void showNativeDiagnostics(String reason) {
        if (diagnosticsShown || rootLayout == null) return;
        diagnosticsShown = true;

        ScrollView scroll = new ScrollView(this);
        LinearLayout panel = new LinearLayout(this);
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setBackgroundColor(Color.parseColor("#0C0C0E"));
        int pad = (int) (16 * getResources().getDisplayMetrics().density);
        panel.setPadding(pad, pad, pad, pad);

        TextView title = new TextView(this);
        title.setText("Diagnostyka PureVideo");
        title.setTextColor(Color.WHITE);
        title.setTextSize(18f);
        panel.addView(title);

        TextView info = new TextView(this);
        String ua;
        try {
            ua = WebSettings.getDefaultUserAgent(this);
        } catch (Exception error) {
            ua = "?";
        }
        info.setText("Android SDK: " + Build.VERSION.SDK_INT + "\n"
                + "TV: " + isTelevision() + "\n"
                + "powód: " + reason + "\n"
                + "URL: " + (currentUrl == null ? startUrl() : currentUrl) + "\n\n"
                + "WebView UA:\n" + ua + "\n\n"
                + "konsola JS:\n" + (consoleLog.length() == 0 ? "(pusta)" : consoleLog.toString()));
        info.setTextColor(Color.parseColor("#DDDDDD"));
        info.setTextSize(11f);
        info.setPadding(0, pad / 2, 0, pad / 2);
        panel.addView(info);

        LinearLayout actions = new LinearLayout(this);
        actions.setOrientation(LinearLayout.HORIZONTAL);

        Button reload = new Button(this);
        reload.setText("Odśwież");
        reload.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                reloadPage(false);
            }
        });
        actions.addView(reload);

        Button legacy = new Button(this);
        legacy.setText("Tryb zgodności");
        legacy.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                reloadPage(true);
            }
        });
        actions.addView(legacy);

        panel.addView(actions);
        scroll.addView(panel);
        rootLayout.addView(scroll, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    }

    private void reloadPage(boolean forceLegacy) {
        diagnosticsShown = false;
        consoleLog.setLength(0);
        rootLayout.removeAllViews();
        rootLayout.addView(webView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        webView.setVisibility(View.VISIBLE);
        String url = startUrl();
        if (forceLegacy) {
            url = url + (url.contains("?") ? "&" : "?") + "legacy=1";
        }
        webView.loadUrl(url);
    }

    private void hideSystemBars() {
        View decor = getWindow().getDecorView();
        decor.setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                        | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
    }

    @Override
    public boolean onKeyDown(int keyCode, KeyEvent event) {
        if (keyCode == KeyEvent.KEYCODE_BACK) {
            if (fullscreenView != null) {
                webView.evaluateJavascript(
                        "(function(){var b=document.querySelector('.pv-player-close,video');"
                                + "var e=new KeyboardEvent('keydown',{key:'Escape',bubbles:true});document.dispatchEvent(e);})()",
                        null);
                return true;
            }
            if (webView.canGoBack()) {
                webView.goBack();
                return true;
            }
        }
        return super.onKeyDown(keyCode, event);
    }

    @Override
    protected void onPause() {
        super.onPause();
        webView.onPause();
        webView.pauseTimers();
    }

    @Override
    protected void onResume() {
        super.onResume();
        webView.resumeTimers();
        webView.onResume();
        hideSystemBars();
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            rootLayout.removeView(webView);
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
