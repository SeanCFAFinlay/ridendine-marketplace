package ca.ridendine.customer;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.Typeface;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.GeolocationPermissions;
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
    private static final String START_URL = "https://ridendine.ca/app";
    private static final String ALLOWED_HOST = "ridendine.ca";
    private static final String APP_VERSION = "1.0.0";
    private static final String CHANNEL_ORDER_UPDATES = "ridendine_customer_orders";
    private static final int REQ_RUNTIME_PERMS = 4001;

    private WebView webView;
    private ProgressBar progressBar;
    private LinearLayout splashOverlay;
    private TextView splashStatusText;
    private LinearLayout errorOverlay;
    private TextView errorDetailText;
    private final Handler handler = new Handler(Looper.getMainLooper());

    private boolean hasPageError = false;
    private boolean initialLoadDone = false;
    private long lastBackPressMs = 0L;
    private Runnable autoRetryRunnable;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        // Keep WebView safely inside system bars (no top clipping on Android 14 tablets)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            getWindow().setDecorFitsSystemWindows(true);
        }
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);

        createNotificationChannel();
        buildLayout();
        configureWebView();
        requestRuntimePermissions();

        webView.loadUrl(START_URL);
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            NotificationChannel ch = new NotificationChannel(
                    CHANNEL_ORDER_UPDATES,
                    "RideNDine Order & Ride Updates",
                    NotificationManager.IMPORTANCE_HIGH
            );
            ch.setDescription("Live updates when your chef accepts, prepares, or your driver arrives.");
            nm.createNotificationChannel(ch);
        }
    }

    private void requestRuntimePermissions() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return;
        java.util.List<String> needed = new java.util.ArrayList<>();
        if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
            needed.add(Manifest.permission.ACCESS_FINE_LOCATION);
        }
        if (checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
            needed.add(Manifest.permission.ACCESS_COARSE_LOCATION);
        }
        if (Build.VERSION.SDK_INT >= 33 &&
                checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            needed.add(Manifest.permission.POST_NOTIFICATIONS);
        }
        if (!needed.isEmpty()) {
            requestPermissions(needed.toArray(new String[0]), REQ_RUNTIME_PERMS);
        }
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private void buildLayout() {
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor("#181312"));

        webView = new WebView(this);
        root.addView(webView, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
        ));

        progressBar = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progressBar.setMax(100);
        progressBar.setProgressDrawable(getResources().getDrawable(android.R.drawable.progress_horizontal, getTheme()));
        progressBar.getProgressDrawable().setTint(Color.parseColor("#EA5B26"));
        FrameLayout.LayoutParams progLp = new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                dp(3),
                Gravity.TOP
        );
        root.addView(progressBar, progLp);

        // Branded warm-espresso / coral load screen
        splashOverlay = new LinearLayout(this);
        splashOverlay.setOrientation(LinearLayout.VERTICAL);
        splashOverlay.setGravity(Gravity.CENTER);
        splashOverlay.setBackgroundColor(Color.parseColor("#181312"));
        splashOverlay.setPadding(dp(32), dp(32), dp(32), dp(32));

        ImageView splashIcon = new ImageView(this);
        splashIcon.setImageResource(R.drawable.ic_launcher_foreground);
        LinearLayout.LayoutParams iconLp = new LinearLayout.LayoutParams(dp(116), dp(116));
        iconLp.bottomMargin = dp(12);
        splashOverlay.addView(splashIcon, iconLp);

        TextView brandTitle = new TextView(this);
        brandTitle.setText("RideNDine");
        brandTitle.setTextColor(Color.parseColor("#FF7A45"));
        brandTitle.setTextSize(28f);
        brandTitle.setTypeface(Typeface.DEFAULT_BOLD);
        brandTitle.setGravity(Gravity.CENTER);
        splashOverlay.addView(brandTitle);

        TextView brandSub = new TextView(this);
        brandSub.setText("Local Food • Rides • Parcel Deliveries");
        brandSub.setTextColor(Color.parseColor("#D6C7C2"));
        brandSub.setTextSize(14f);
        brandSub.setTypeface(Typeface.DEFAULT_BOLD);
        brandSub.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams subLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
        );
        subLp.topMargin = dp(6);
        splashOverlay.addView(brandSub, subLp);

        splashStatusText = new TextView(this);
        splashStatusText.setText("Finding local chefs & drivers near you...");
        splashStatusText.setTextColor(Color.WHITE);
        splashStatusText.setTextSize(14f);
        splashStatusText.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams stLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
        );
        stLp.topMargin = dp(18);
        splashOverlay.addView(splashStatusText, stLp);

        ProgressBar spinner = new ProgressBar(this);
        spinner.getIndeterminateDrawable().setTint(Color.parseColor("#EA5B26"));
        LinearLayout.LayoutParams spLp = new LinearLayout.LayoutParams(dp(34), dp(34));
        spLp.topMargin = dp(18);
        splashOverlay.addView(spinner, spLp);

        TextView verText = new TextView(this);
        verText.setText("RideNDine App v" + APP_VERSION);
        verText.setTextColor(Color.parseColor("#8A7A75"));
        verText.setTextSize(11f);
        LinearLayout.LayoutParams vLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
        );
        vLp.topMargin = dp(14);
        splashOverlay.addView(verText, vLp);

        root.addView(splashOverlay, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
        ));

        // Offline / Retry Overlay
        errorOverlay = new LinearLayout(this);
        errorOverlay.setOrientation(LinearLayout.VERTICAL);
        errorOverlay.setGravity(Gravity.CENTER);
        errorOverlay.setBackgroundColor(Color.parseColor("#181312"));
        errorOverlay.setPadding(dp(32), dp(32), dp(32), dp(32));
        errorOverlay.setVisibility(View.GONE);

        TextView errTitle = new TextView(this);
        errTitle.setText("Connection Interrupted");
        errTitle.setTextColor(Color.WHITE);
        errTitle.setTextSize(22f);
        errTitle.setTypeface(Typeface.DEFAULT_BOLD);
        errTitle.setGravity(Gravity.CENTER);
        errorOverlay.addView(errTitle);

        errorDetailText = new TextView(this);
        errorDetailText.setText("Checking Wi-Fi or mobile data and reconnecting...");
        errorDetailText.setTextColor(Color.parseColor("#D6C7C2"));
        errorDetailText.setTextSize(14f);
        errorDetailText.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams edLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
        );
        edLp.topMargin = dp(10);
        edLp.bottomMargin = dp(20);
        errorOverlay.addView(errorDetailText, edLp);

        Button retryBtn = new Button(this);
        retryBtn.setText("Reconnect Now");
        retryBtn.setTextColor(Color.WHITE);
        retryBtn.setBackgroundColor(Color.parseColor("#EA5B26"));
        retryBtn.setPadding(dp(28), dp(12), dp(28), dp(12));
        retryBtn.setOnClickListener(v -> {
            errorOverlay.setVisibility(View.GONE);
            hasPageError = false;
            webView.reload();
        });
        errorOverlay.addView(retryBtn);

        root.addView(errorOverlay, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
        ));

        setContentView(root);
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void configureWebView() {
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setGeolocationEnabled(true);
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
        settings.setUserAgentString(defaultUa + " RideNDineCustomerApp/" + APP_VERSION);

        CookieManager cookieManager = CookieManager.getInstance();
        cookieManager.setAcceptCookie(true);
        cookieManager.setAcceptThirdPartyCookies(webView, true);

        webView.addJavascriptInterface(new CustomerBridge(), "RideNDineCustomerAndroid");

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onProgressChanged(WebView view, int newProgress) {
                if (newProgress < 100) {
                    progressBar.setVisibility(View.VISIBLE);
                    progressBar.setProgress(newProgress);
                    if (!initialLoadDone && splashStatusText != null) {
                        if (newProgress < 45) {
                            splashStatusText.setText("Finding local chefs & drivers near you...");
                        } else if (newProgress < 85) {
                            splashStatusText.setText("Loading live menus & ride options...");
                        } else {
                            splashStatusText.setText("Ready to order!");
                        }
                    }
                } else {
                    progressBar.setVisibility(View.GONE);
                }
            }

            @Override
            public void onGeolocationPermissionsShowPrompt(
                    String origin,
                    GeolocationPermissions.Callback callback
            ) {
                boolean trusted = origin != null && origin.contains("ridendine.ca");
                callback.invoke(origin, trusted, true);
            }
        });

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (uri == null) return false;
                String scheme = uri.getScheme() != null ? uri.getScheme().toLowerCase() : "";
                String host = uri.getHost() != null ? uri.getHost().toLowerCase() : "";

                if ("tel".equals(scheme)
                        || "sms".equals(scheme)
                        || "mailto".equals(scheme)
                        || "geo".equals(scheme)
                        || host.contains("maps.google.com")
                        || (host.contains("google.com") && uri.getPath() != null && uri.getPath().startsWith("/maps"))) {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, uri));
                    } catch (Exception ignored) {}
                    return true;
                }

                if (host.equals(ALLOWED_HOST)
                        || host.equals("www." + ALLOWED_HOST)
                        || host.endsWith(".ridendine.ca")
                        || host.endsWith(".supabase.co")
                        || host.endsWith(".stripe.com")
                        || host.endsWith(".stripe.network")) {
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
                if (splashOverlay.getVisibility() == View.VISIBLE) {
                    splashOverlay.animate()
                            .alpha(0f)
                            .setDuration(240)
                            .withEndAction(() -> splashOverlay.setVisibility(View.GONE))
                            .start();
                }
                if (!hasPageError) {
                    errorOverlay.setVisibility(View.GONE);
                }
                CookieManager.getInstance().flush();
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request != null && request.isForMainFrame()) {
                    hasPageError = true;
                    splashOverlay.setVisibility(View.GONE);
                    String desc = (error != null && error.getDescription() != null)
                            ? error.getDescription().toString()
                            : "Unable to reach ridendine.ca";
                    errorDetailText.setText(desc + "\nRetrying automatically in 6 seconds...");
                    errorOverlay.setVisibility(View.VISIBLE);
                    scheduleAutoRetry();
                }
            }
        });
    }

    private void scheduleAutoRetry() {
        cancelAutoRetry();
        autoRetryRunnable = () -> {
            if (hasPageError && isNetworkConnected()) {
                hasPageError = false;
                errorOverlay.setVisibility(View.GONE);
                webView.reload();
            } else if (hasPageError) {
                scheduleAutoRetry();
            }
        };
        handler.postDelayed(autoRetryRunnable, 6000L);
    }

    private void cancelAutoRetry() {
        if (autoRetryRunnable != null) {
            handler.removeCallbacks(autoRetryRunnable);
            autoRetryRunnable = null;
        }
    }

    private boolean isNetworkConnected() {
        ConnectivityManager cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
        if (cm == null) return true;
        Network active = cm.getActiveNetwork();
        if (active == null) return false;
        NetworkCapabilities caps = cm.getNetworkCapabilities(active);
        return caps != null && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET);
    }

    @Override
    public boolean onKeyDown(int keyCode, KeyEvent event) {
        if (keyCode == KeyEvent.KEYCODE_BACK) {
            if (webView != null && webView.canGoBack()) {
                webView.goBack();
                return true;
            }
            long now = System.currentTimeMillis();
            if (now - lastBackPressMs < 2000L) {
                finish();
                return true;
            }
            lastBackPressMs = now;
            Toast.makeText(this, "Press back again to exit RideNDine", Toast.LENGTH_SHORT).show();
            return true;
        }
        return super.onKeyDown(keyCode, event);
    }

    @Override
    protected void onDestroy() {
        cancelAutoRetry();
        if (webView != null) {
            webView.destroy();
        }
        super.onDestroy();
    }

    private class CustomerBridge {
        @JavascriptInterface
        public String getAppVersion() {
            return APP_VERSION;
        }

        @JavascriptInterface
        public void hapticTick() {
            try {
                Vibrator v = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
                if (v != null) {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        v.vibrate(VibrationEffect.createOneShot(25, VibrationEffect.DEFAULT_AMPLITUDE));
                    } else {
                        v.vibrate(25);
                    }
                }
            } catch (Exception ignored) {}
        }

        @JavascriptInterface
        public void showOrderNotification(final String title, final String body) {
            handler.post(() -> {
                try {
                    NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                    if (nm == null) return;
                    Intent launch = new Intent(MainActivity.this, MainActivity.class);
                    launch.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
                    PendingIntent pi = PendingIntent.getActivity(
                            MainActivity.this,
                            4002,
                            launch,
                            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
                    );
                    Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                            ? new Notification.Builder(MainActivity.this, CHANNEL_ORDER_UPDATES)
                            : new Notification.Builder(MainActivity.this);
                    builder.setContentTitle(title != null && !title.isEmpty() ? title : "RideNDine Update")
                            .setContentText(body != null ? body : "Tap to track live in RideNDine")
                            .setSmallIcon(R.mipmap.ic_launcher)
                            .setContentIntent(pi)
                            .setAutoCancel(true);
                    nm.notify((int) (System.currentTimeMillis() % 100000), builder.build());
                } catch (Exception ignored) {}
            });
        }
    }
}
