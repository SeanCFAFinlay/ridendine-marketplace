package ca.ridendine.chef;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.Typeface;
import android.media.AudioManager;
import android.media.Ringtone;
import android.media.RingtoneManager;
import android.media.ToneGenerator;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.os.BatteryManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

public class MainActivity extends Activity {
    private static final String START_URL = "https://chef.ridendine.ca/dashboard/kitchen?tablet=1";
    private static final String ALLOWED_HOST = "chef.ridendine.ca";
    private static final String APP_VERSION = "1.2.0";

    private WebView webView;
    private ProgressBar progressBar;
    private LinearLayout splashOverlay;
    private TextView splashStatusText;
    private LinearLayout errorOverlay;
    private TextView errorDetailText;
    private final Handler handler = new Handler(Looper.getMainLooper());

    private boolean hasPageError = false;
    private boolean initialLoadDone = false;
    private boolean isOnline = true;
    private int batteryPct = -1;
    private boolean isCharging = false;
    private long lastBackPressMs = 0L;
    private Runnable autoRetryRunnable;

    private ConnectivityManager connectivityManager;
    private ConnectivityManager.NetworkCallback networkCallback;
    private BroadcastReceiver batteryReceiver;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        // Keep kitchen tablet screen awake during service
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        // Keep layout safely inside system insets so top bar is never clipped by status bar
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            getWindow().setDecorFitsSystemWindows(true);
        }

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor("#FAF6F1"));

        webView = new WebView(this);
        webView.setLayoutParams(new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
        ));
        root.addView(webView);

        // Top loading progress bar
        progressBar = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        FrameLayout.LayoutParams pbParams = new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                dp(4)
        );
        pbParams.gravity = Gravity.TOP;
        progressBar.setLayoutParams(pbParams);
        progressBar.setMax(100);
        progressBar.setVisibility(View.GONE);
        root.addView(progressBar);

        // Branded initial load screen with RideNDine logo + live connection progress
        splashOverlay = buildSplashOverlay();
        root.addView(splashOverlay);

        // High-contrast offline / reconnect overlay for kitchen Wi-Fi drops
        errorOverlay = buildErrorOverlay();
        errorOverlay.setVisibility(View.GONE);
        root.addView(errorOverlay);

        setContentView(root);
        applyImmersiveMode();
        initDeviceMonitors();
        configureWebView();

        if (savedInstanceState != null) {
            webView.restoreState(savedInstanceState);
            splashOverlay.setVisibility(View.GONE);
            initialLoadDone = true;
        } else {
            webView.loadUrl(START_URL);
        }
    }

    private void initDeviceMonitors() {
        // 1. Battery & charging monitor
        batteryReceiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                if (intent == null) return;
                int level = intent.getIntExtra(BatteryManager.EXTRA_LEVEL, -1);
                int scale = intent.getIntExtra(BatteryManager.EXTRA_SCALE, -1);
                int status = intent.getIntExtra(BatteryManager.EXTRA_STATUS, -1);
                if (level >= 0 && scale > 0) {
                    batteryPct = Math.round((level * 100f) / scale);
                }
                isCharging = (status == BatteryManager.BATTERY_STATUS_CHARGING
                        || status == BatteryManager.BATTERY_STATUS_FULL);
                pushDeviceStatusToWeb();
            }
        };
        registerReceiver(batteryReceiver, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));

        // 2. Network / Wi-Fi monitor with automatic reconnect
        connectivityManager = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
        if (connectivityManager != null) {
            isOnline = checkCurrentOnline();
            networkCallback = new ConnectivityManager.NetworkCallback() {
                @Override
                public void onAvailable(Network network) {
                    runOnUiThread(() -> {
                        boolean wasOffline = !isOnline;
                        isOnline = true;
                        pushDeviceStatusToWeb();
                        if (wasOffline || hasPageError) {
                            reloadKitchen();
                        }
                    });
                }

                @Override
                public void onLost(Network network) {
                    runOnUiThread(() -> {
                        isOnline = checkCurrentOnline();
                        pushDeviceStatusToWeb();
                    });
                }
            };
            try {
                connectivityManager.registerDefaultNetworkCallback(networkCallback);
            } catch (Exception ignored) {}
        }
    }

    private boolean checkCurrentOnline() {
        if (connectivityManager == null) return true;
        try {
            Network active = connectivityManager.getActiveNetwork();
            if (active == null) return false;
            NetworkCapabilities caps = connectivityManager.getNetworkCapabilities(active);
            return caps != null && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET);
        } catch (Exception e) {
            return true;
        }
    }

    private String buildDeviceStatusJson() {
        return "{\"batteryPct\":" + batteryPct
                + ",\"isCharging\":" + isCharging
                + ",\"isOnline\":" + isOnline
                + ",\"appVersion\":\"" + APP_VERSION + "\"}";
    }

    private void pushDeviceStatusToWeb() {
        if (webView == null || !initialLoadDone) return;
        String json = buildDeviceStatusJson();
        webView.evaluateJavascript(
                "window.dispatchEvent(new CustomEvent('ridendine:device',{detail:" + json + "}));",
                null
        );
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void configureWebView() {
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(true);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setSupportZoom(false);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setJavaScriptCanOpenWindowsAutomatically(true);
        settings.setSupportMultipleWindows(false);

        String defaultUa = settings.getUserAgentString();
        settings.setUserAgentString(defaultUa + " RideNDineChefTablet/" + APP_VERSION);

        CookieManager cookieManager = CookieManager.getInstance();
        cookieManager.setAcceptCookie(true);
        cookieManager.setAcceptThirdPartyCookies(webView, true);

        // Native bridge for kitchen alerts, device status, printing, and tablet detection
        webView.addJavascriptInterface(new KitchenBridge(), "RideNDineAndroid");

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onProgressChanged(WebView view, int newProgress) {
                if (newProgress < 100) {
                    progressBar.setVisibility(View.VISIBLE);
                    progressBar.setProgress(newProgress);
                    if (!initialLoadDone && splashStatusText != null) {
                        if (newProgress < 40) {
                            splashStatusText.setText("Connecting to RideNDine...");
                        } else if (newProgress < 85) {
                            splashStatusText.setText("Syncing Kitchen & Live Orders...");
                        } else {
                            splashStatusText.setText("Almost ready...");
                        }
                    }
                } else {
                    progressBar.setVisibility(View.GONE);
                }
            }
        });

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (uri == null) return false;
                String scheme = uri.getScheme();
                if ("tel".equalsIgnoreCase(scheme) || "mailto".equalsIgnoreCase(scheme)) {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, uri));
                    } catch (Exception ignored) {}
                    return true;
                }
                String host = uri.getHost();
                if (host != null && (host.equalsIgnoreCase(ALLOWED_HOST)
                        || host.endsWith(".ridendine.ca")
                        || host.endsWith(".supabase.co")
                        || host.endsWith(".stripe.com"))) {
                    return false;
                }
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, uri));
                } catch (Exception ignored) {}
                return true;
            }

            @Override
            public void onPageStarted(WebView view, String url, Bitmap favicon) {
                hasPageError = false;
                cancelAutoRetry();
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                initialLoadDone = true;
                // Fade out branded splash smoothly
                if (splashOverlay.getVisibility() == View.VISIBLE) {
                    splashOverlay.animate()
                            .alpha(0f)
                            .setDuration(260)
                            .withEndAction(() -> splashOverlay.setVisibility(View.GONE))
                            .start();
                }
                if (!hasPageError) {
                    errorOverlay.setVisibility(View.GONE);
                }
                // Hook window.print() so thermal/Android printing works natively
                view.evaluateJavascript(
                        "(function(){if(!window.__rndPrintPatched){window.__rndPrintPatched=true;"
                                + "window.print=function(){if(window.RideNDineAndroid){window.RideNDineAndroid.printPage();}};}})();",
                        null
                );
                pushDeviceStatusToWeb();
                CookieManager.getInstance().flush();
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request != null && request.isForMainFrame()) {
                    hasPageError = true;
                    splashOverlay.setVisibility(View.GONE);
                    String desc = (error != null && error.getDescription() != null)
                            ? error.getDescription().toString()
                            : "Unable to reach chef.ridendine.ca";
                    showOfflineOverlay(desc);
                }
            }
        });
    }

    private LinearLayout buildSplashOverlay() {
        LinearLayout layout = new LinearLayout(this);
        layout.setOrientation(LinearLayout.VERTICAL);
        layout.setGravity(Gravity.CENTER);
        layout.setBackgroundColor(Color.parseColor("#18181B"));
        int pad = dp(24);
        layout.setPadding(pad, pad, pad, pad);
        layout.setLayoutParams(new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
        ));

        ImageView logo = new ImageView(this);
        logo.setImageResource(R.drawable.ic_launcher_foreground);
        LinearLayout.LayoutParams logoParams = new LinearLayout.LayoutParams(dp(124), dp(124));
        logoParams.bottomMargin = dp(10);
        logo.setLayoutParams(logoParams);
        layout.addView(logo);

        TextView brand = new TextView(this);
        brand.setText("RideNDine Chef");
        brand.setTypeface(Typeface.DEFAULT_BOLD);
        brand.setTextColor(Color.parseColor("#EA5B26"));
        brand.setTextSize(28);
        brand.setGravity(Gravity.CENTER);
        layout.addView(brand);

        splashStatusText = new TextView(this);
        splashStatusText.setText("Connecting to RideNDine...");
        splashStatusText.setTextColor(Color.parseColor("#E4E4E7"));
        splashStatusText.setTextSize(16);
        splashStatusText.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams subParams = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
        );
        subParams.topMargin = dp(8);
        subParams.bottomMargin = dp(18);
        splashStatusText.setLayoutParams(subParams);
        layout.addView(splashStatusText);

        ProgressBar spinner = new ProgressBar(this);
        layout.addView(spinner);

        TextView version = new TextView(this);
        version.setText("Kitchen Tablet App v" + APP_VERSION);
        version.setTextColor(Color.parseColor("#71717A"));
        version.setTextSize(12);
        version.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams verParams = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
        );
        verParams.topMargin = dp(16);
        version.setLayoutParams(verParams);
        layout.addView(version);

        return layout;
    }

    private LinearLayout buildErrorOverlay() {
        LinearLayout layout = new LinearLayout(this);
        layout.setOrientation(LinearLayout.VERTICAL);
        layout.setGravity(Gravity.CENTER);
        layout.setBackgroundColor(Color.parseColor("#18181B"));
        int pad = dp(24);
        layout.setPadding(pad, pad, pad, pad);
        layout.setLayoutParams(new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
        ));

        TextView title = new TextView(this);
        title.setText("Kitchen Connection Lost");
        title.setTypeface(Typeface.DEFAULT_BOLD);
        title.setTextColor(Color.WHITE);
        title.setTextSize(24);
        title.setGravity(Gravity.CENTER);
        layout.addView(title);

        errorDetailText = new TextView(this);
        errorDetailText.setText("Check kitchen Wi-Fi and tap Retry.");
        errorDetailText.setTextColor(Color.parseColor("#CBD5E1"));
        errorDetailText.setTextSize(16);
        errorDetailText.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams detailParams = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
        );
        detailParams.topMargin = dp(8);
        detailParams.bottomMargin = dp(20);
        errorDetailText.setLayoutParams(detailParams);
        layout.addView(errorDetailText);

        Button retryBtn = new Button(this);
        retryBtn.setText("Retry Now");
        retryBtn.setTextColor(Color.WHITE);
        retryBtn.setTextSize(18);
        retryBtn.setBackgroundColor(Color.parseColor("#EA5B26"));
        retryBtn.setPadding(dp(32), dp(14), dp(32), dp(14));
        retryBtn.setOnClickListener(v -> reloadKitchen());
        layout.addView(retryBtn);

        return layout;
    }

    private void showOfflineOverlay(String reason) {
        errorDetailText.setText(reason + "\nAuto-retrying when Wi-Fi reconnects...");
        errorOverlay.setVisibility(View.VISIBLE);
        scheduleAutoRetry();
    }

    private void scheduleAutoRetry() {
        cancelAutoRetry();
        autoRetryRunnable = this::reloadKitchen;
        handler.postDelayed(autoRetryRunnable, 10_000);
    }

    private void cancelAutoRetry() {
        if (autoRetryRunnable != null) {
            handler.removeCallbacks(autoRetryRunnable);
            autoRetryRunnable = null;
        }
    }

    private void reloadKitchen() {
        cancelAutoRetry();
        String current = webView.getUrl();
        if (current == null || current.isEmpty() || current.startsWith("about:")) {
            webView.loadUrl(START_URL);
        } else {
            webView.reload();
        }
    }

    @SuppressWarnings("deprecation")
    private void applyImmersiveMode() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            WindowInsetsController controller = getWindow().getInsetsController();
            if (controller != null) {
                controller.hide(WindowInsets.Type.statusBars() | WindowInsets.Type.navigationBars());
                controller.setSystemBarsBehavior(
                        WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                );
            }
        } else {
            View decorView = getWindow().getDecorView();
            decorView.setSystemUiVisibility(
                    View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                            | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                            | View.SYSTEM_UI_FLAG_FULLSCREEN
            );
        }
    }

    @SuppressWarnings("deprecation")
    private void playNativeKitchenAlert() {
        // Short double-vibration if tablet has vibrator
        try {
            Vibrator vibrator = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
            if (vibrator != null && vibrator.hasVibrator()) {
                long[] pattern = new long[]{0, 180, 100, 180};
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    vibrator.vibrate(VibrationEffect.createWaveform(pattern, -1));
                } else {
                    vibrator.vibrate(pattern, -1);
                }
            }
        } catch (Exception ignored) {}

        // Loud notification ringtone + dual-tone fallback
        try {
            Uri notification = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
            if (notification != null) {
                Ringtone ringtone = RingtoneManager.getRingtone(getApplicationContext(), notification);
                if (ringtone != null) {
                    ringtone.play();
                    return;
                }
            }
        } catch (Exception ignored) {}

        try {
            ToneGenerator tg = new ToneGenerator(AudioManager.STREAM_NOTIFICATION, 100);
            tg.startTone(ToneGenerator.TONE_PROP_BEEP2, 350);
            handler.postDelayed(tg::release, 500);
        } catch (Exception ignored) {}
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            applyImmersiveMode();
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        applyImmersiveMode();
        pushDeviceStatusToWeb();
        if (initialLoadDone && hasPageError) {
            reloadKitchen();
        }
    }

    @Override
    public boolean onKeyDown(int keyCode, KeyEvent event) {
        if (keyCode == KeyEvent.KEYCODE_BACK) {
            if (webView != null && webView.canGoBack()) {
                webView.goBack();
                return true;
            }
            long now = System.currentTimeMillis();
            if (now - lastBackPressMs < 2500L) {
                return super.onKeyDown(keyCode, event);
            }
            lastBackPressMs = now;
            Toast.makeText(this, "Press Back again to exit RideNDine Chef", Toast.LENGTH_SHORT).show();
            return true;
        }
        return super.onKeyDown(keyCode, event);
    }

    @Override
    protected void onPause() {
        super.onPause();
        CookieManager.getInstance().flush();
    }

    @Override
    protected void onDestroy() {
        cancelAutoRetry();
        if (batteryReceiver != null) {
            try {
                unregisterReceiver(batteryReceiver);
            } catch (Exception ignored) {}
        }
        if (connectivityManager != null && networkCallback != null) {
            try {
                connectivityManager.unregisterNetworkCallback(networkCallback);
            } catch (Exception ignored) {}
        }
        if (webView != null) {
            webView.destroy();
        }
        super.onDestroy();
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        if (webView != null) {
            webView.saveState(outState);
        }
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private class KitchenBridge {
        @JavascriptInterface
        public boolean isTabletApp() {
            return true;
        }

        @JavascriptInterface
        public String getDeviceStatus() {
            return buildDeviceStatusJson();
        }

        @JavascriptInterface
        public void playOrderAlert() {
            runOnUiThread(() -> playNativeKitchenAlert());
        }

        @JavascriptInterface
        public void printPage() {
            runOnUiThread(() -> {
                PrintManager printManager = (PrintManager) getSystemService(Context.PRINT_SERVICE);
                if (printManager == null || webView == null) return;
                PrintDocumentAdapter adapter = webView.createPrintDocumentAdapter("RideNDine-Kitchen-Ticket");
                PrintAttributes attrs = new PrintAttributes.Builder()
                        .setMediaSize(PrintAttributes.MediaSize.ISO_A6)
                        .build();
                printManager.print("RideNDine Kitchen Ticket", adapter, attrs);
            });
        }
    }
}
