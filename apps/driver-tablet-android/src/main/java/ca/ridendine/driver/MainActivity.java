package ca.ridendine.driver;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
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
import android.provider.MediaStore;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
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
    private static final String START_URL = "https://driver.ridendine.ca/";
    private static final String ALLOWED_HOST = "driver.ridendine.ca";
    private static final String APP_VERSION = "1.1.0";
    private static final int REQ_RUNTIME_PERMS = 3001;
    private static final int REQ_FILE_CHOOSER = 3002;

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

    private ValueCallback<Uri[]> filePathCallback;
    private Uri pendingCameraUri;

    private ConnectivityManager connectivityManager;
    private ConnectivityManager.NetworkCallback networkCallback;
    private BroadcastReceiver batteryReceiver;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        DriverKeepAliveService.ensureChannels(this);

        // Keep driver tablet screen awake in the vehicle
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        // Keep WebView safely inside visible system insets so top bar is never clipped
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            getWindow().setDecorFitsSystemWindows(true);
        }

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor("#0B1220"));

        webView = new WebView(this);
        webView.setLayoutParams(new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
        ));
        root.addView(webView);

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

        splashOverlay = buildSplashOverlay();
        root.addView(splashOverlay);

        errorOverlay = buildErrorOverlay();
        errorOverlay.setVisibility(View.GONE);
        root.addView(errorOverlay);

        setContentView(root);
        applyImmersiveMode();
        requestDriverPermissionsIfNeeded();
        startKeepAliveService();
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

    private void requestDriverPermissionsIfNeeded() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return;
        boolean needFine = checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED;
        boolean needCam = checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED;
        boolean needNotif = Build.VERSION.SDK_INT >= 33
                && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED;
        if (needFine || needCam || needNotif) {
            java.util.ArrayList<String> perms = new java.util.ArrayList<>();
            if (needFine) {
                perms.add(Manifest.permission.ACCESS_FINE_LOCATION);
                perms.add(Manifest.permission.ACCESS_COARSE_LOCATION);
            }
            if (needCam) perms.add(Manifest.permission.CAMERA);
            if (needNotif) perms.add(Manifest.permission.POST_NOTIFICATIONS);
            requestPermissions(perms.toArray(new String[0]), REQ_RUNTIME_PERMS);
        }
    }

    private void startKeepAliveService() {
        try {
            Intent svc = new Intent(this, DriverKeepAliveService.class);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                startForegroundService(svc);
            } else {
                startService(svc);
            }
        } catch (Exception ignored) {}
    }

    private void initDeviceMonitors() {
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
                            reloadDriver();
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
                "window.dispatchEvent(new CustomEvent('ridendine:driver-device',{detail:" + json + "}));",
                null
        );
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
        settings.setUserAgentString(defaultUa + " RideNDineDriverTablet/" + APP_VERSION);

        CookieManager cookieManager = CookieManager.getInstance();
        cookieManager.setAcceptCookie(true);
        cookieManager.setAcceptThirdPartyCookies(webView, true);

        webView.addJavascriptInterface(new DriverBridge(), "RideNDineDriverAndroid");

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onProgressChanged(WebView view, int newProgress) {
                if (newProgress < 100) {
                    progressBar.setVisibility(View.VISIBLE);
                    progressBar.setProgress(newProgress);
                    if (!initialLoadDone && splashStatusText != null) {
                        if (newProgress < 40) {
                            splashStatusText.setText("Connecting to Dispatch & GPS...");
                        } else if (newProgress < 85) {
                            splashStatusText.setText("Loading Rides, Food & Deliveries...");
                        } else {
                            splashStatusText.setText("Ready for shift...");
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
                // Auto-grant GPS geolocation for RideNDine Driver portal
                boolean trusted = origin != null && origin.contains("ridendine.ca");
                callback.invoke(origin, trusted, true);
            }

            @Override
            public boolean onShowFileChooser(
                    WebView webView,
                    ValueCallback<Uri[]> callback,
                    FileChooserParams fileChooserParams
            ) {
                if (filePathCallback != null) {
                    filePathCallback.onReceiveValue(null);
                }
                filePathCallback = callback;
                pendingCameraUri = null;

                Intent contentIntent = new Intent(Intent.ACTION_GET_CONTENT);
                contentIntent.addCategory(Intent.CATEGORY_OPENABLE);
                contentIntent.setType("image/*");

                boolean captureRequested = fileChooserParams != null && fileChooserParams.isCaptureEnabled();
                Intent cameraIntent = null;
                try {
                    ContentValues values = new ContentValues();
                    values.put(MediaStore.Images.Media.TITLE, "RideNDine_Proof_" + System.currentTimeMillis());
                    values.put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg");
                    pendingCameraUri = getContentResolver().insert(
                            MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values
                    );
                    if (pendingCameraUri != null) {
                        cameraIntent = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
                        cameraIntent.putExtra(MediaStore.EXTRA_OUTPUT, pendingCameraUri);
                        cameraIntent.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    }
                } catch (Exception ignored) {}

                try {
                    // Direct 1-tap camera launch when driver taps "Take Photo" (capture="environment")
                    if (captureRequested && cameraIntent != null && cameraIntent.resolveActivity(getPackageManager()) != null) {
                        startActivityForResult(cameraIntent, REQ_FILE_CHOOSER);
                        return true;
                    }
                    Intent chooser = Intent.createChooser(contentIntent, "Select Proof Photo");
                    if (cameraIntent != null) {
                        chooser.putExtra(Intent.EXTRA_INITIAL_INTENTS, new Intent[]{cameraIntent});
                    }
                    startActivityForResult(chooser, REQ_FILE_CHOOSER);
                    return true;
                } catch (Exception e) {
                    filePathCallback = null;
                    return false;
                }
            }
        });

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (uri == null) return false;
                String scheme = uri.getScheme() != null ? uri.getScheme().toLowerCase() : "";
                String host = uri.getHost() != null ? uri.getHost().toLowerCase() : "";

                // Open Maps navigation, Phone calls, and SMS natively (with browser fallback if Maps/Waze app isn't installed)
                if ("tel".equals(scheme)
                        || "sms".equals(scheme)
                        || "mailto".equals(scheme)
                        || "geo".equals(scheme)
                        || "google.navigation".equals(scheme)
                        || "waze".equals(scheme)
                        || host.contains("maps.google.com")
                        || host.contains("maps.apple.com")
                        || (host.contains("google.com") && uri.getPath() != null && uri.getPath().startsWith("/maps"))
                        || host.contains("waze.com")) {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, uri));
                    } catch (Exception ex) {
                        try {
                            if ("google.navigation".equals(scheme)) {
                                String ssp = uri.getSchemeSpecificPart();
                                String dest = ssp != null && ssp.startsWith("q=") ? ssp.substring(2) : (ssp != null ? ssp : "");
                                Uri fallback = Uri.parse("https://www.google.com/maps/dir/?api=1&destination=" + Uri.encode(dest) + "&travelmode=driving");
                                startActivity(new Intent(Intent.ACTION_VIEW, fallback));
                            } else if ("waze".equals(scheme)) {
                                String q = uri.getQuery();
                                Uri fallback = Uri.parse("https://waze.com/ul" + (q != null ? "?" + q : ""));
                                startActivity(new Intent(Intent.ACTION_VIEW, fallback));
                            }
                        } catch (Exception ignored2) {}
                    }
                    return true;
                }

                if (host.equals(ALLOWED_HOST)
                        || host.endsWith(".ridendine.ca")
                        || host.endsWith(".supabase.co")
                        || host.endsWith(".stripe.com")) {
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
                            .setDuration(260)
                            .withEndAction(() -> splashOverlay.setVisibility(View.GONE))
                            .start();
                }
                if (!hasPageError) {
                    errorOverlay.setVisibility(View.GONE);
                }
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
                            : "Unable to reach driver.ridendine.ca";
                    showOfflineOverlay(desc);
                }
            }
        });
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQ_FILE_CHOOSER && filePathCallback != null) {
            Uri[] results = null;
            if (resultCode == RESULT_OK) {
                if (data != null && data.getData() != null) {
                    results = new Uri[]{data.getData()};
                } else if (pendingCameraUri != null) {
                    results = new Uri[]{pendingCameraUri};
                }
            }
            filePathCallback.onReceiveValue(results);
            filePathCallback = null;
            pendingCameraUri = null;
        }
    }

    private LinearLayout buildSplashOverlay() {
        LinearLayout layout = new LinearLayout(this);
        layout.setOrientation(LinearLayout.VERTICAL);
        layout.setGravity(Gravity.CENTER);
        layout.setBackgroundColor(Color.parseColor("#0B1220"));
        int pad = dp(24);
        layout.setPadding(pad, pad, pad, pad);
        layout.setLayoutParams(new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
        ));

        ImageView logo = new ImageView(this);
        logo.setImageResource(R.drawable.ic_launcher_foreground);
        LinearLayout.LayoutParams logoParams = new LinearLayout.LayoutParams(dp(128), dp(128));
        logoParams.bottomMargin = dp(10);
        logo.setLayoutParams(logoParams);
        layout.addView(logo);

        TextView brand = new TextView(this);
        brand.setText("RideNDine Driver");
        brand.setTypeface(Typeface.DEFAULT_BOLD);
        brand.setTextColor(Color.parseColor("#2DD4BF"));
        brand.setTextSize(28);
        brand.setGravity(Gravity.CENTER);
        layout.addView(brand);

        TextView tagline = new TextView(this);
        tagline.setText("Rides • Food • Parcel Deliveries");
        tagline.setTypeface(Typeface.DEFAULT_BOLD);
        tagline.setTextColor(Color.parseColor("#94A3B8"));
        tagline.setTextSize(14);
        tagline.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams tagParams = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
        );
        tagParams.topMargin = dp(4);
        tagline.setLayoutParams(tagParams);
        layout.addView(tagline);

        splashStatusText = new TextView(this);
        splashStatusText.setText("Connecting to Dispatch & GPS...");
        splashStatusText.setTextColor(Color.parseColor("#E2E8F0"));
        splashStatusText.setTextSize(15);
        splashStatusText.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams subParams = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
        );
        subParams.topMargin = dp(12);
        subParams.bottomMargin = dp(16);
        splashStatusText.setLayoutParams(subParams);
        layout.addView(splashStatusText);

        ProgressBar spinner = new ProgressBar(this);
        layout.addView(spinner);

        TextView version = new TextView(this);
        version.setText("Driver App v" + APP_VERSION);
        version.setTextColor(Color.parseColor("#64748B"));
        version.setTextSize(12);
        version.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams verParams = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
        );
        verParams.topMargin = dp(14);
        version.setLayoutParams(verParams);
        layout.addView(version);

        return layout;
    }

    private LinearLayout buildErrorOverlay() {
        LinearLayout layout = new LinearLayout(this);
        layout.setOrientation(LinearLayout.VERTICAL);
        layout.setGravity(Gravity.CENTER);
        layout.setBackgroundColor(Color.parseColor("#0B1220"));
        int pad = dp(24);
        layout.setPadding(pad, pad, pad, pad);
        layout.setLayoutParams(new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
        ));

        TextView title = new TextView(this);
        title.setText("Dispatch Connection Lost");
        title.setTypeface(Typeface.DEFAULT_BOLD);
        title.setTextColor(Color.WHITE);
        title.setTextSize(24);
        title.setGravity(Gravity.CENTER);
        layout.addView(title);

        errorDetailText = new TextView(this);
        errorDetailText.setText("Check mobile data or Wi-Fi and tap Retry.");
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
        retryBtn.setBackgroundColor(Color.parseColor("#0D9488"));
        retryBtn.setPadding(dp(32), dp(14), dp(32), dp(14));
        retryBtn.setOnClickListener(v -> reloadDriver());
        layout.addView(retryBtn);

        return layout;
    }

    private void showOfflineOverlay(String reason) {
        errorDetailText.setText(reason + "\nAuto-retrying when signal returns...");
        errorOverlay.setVisibility(View.VISIBLE);
        scheduleAutoRetry();
    }

    private void scheduleAutoRetry() {
        cancelAutoRetry();
        autoRetryRunnable = this::reloadDriver;
        handler.postDelayed(autoRetryRunnable, 10_000);
    }

    private void cancelAutoRetry() {
        if (autoRetryRunnable != null) {
            handler.removeCallbacks(autoRetryRunnable);
            autoRetryRunnable = null;
        }
    }

    private void reloadDriver() {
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
    private void playNativeDriverAlert() {
        try {
            Vibrator vibrator = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
            if (vibrator != null && vibrator.hasVibrator()) {
                long[] pattern = new long[]{0, 220, 100, 220, 100, 220};
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    vibrator.vibrate(VibrationEffect.createWaveform(pattern, -1));
                } else {
                    vibrator.vibrate(pattern, -1);
                }
            }
        } catch (Exception ignored) {}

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
            tg.startTone(ToneGenerator.TONE_PROP_BEEP2, 400);
            handler.postDelayed(tg::release, 550);
        } catch (Exception ignored) {}
    }

    private void postOfferNotification(String title, String summary) {
        try {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            Intent openApp = new Intent(this, MainActivity.class);
            openApp.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            int piFlags = PendingIntent.FLAG_UPDATE_CURRENT
                    | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);
            PendingIntent pendingIntent = PendingIntent.getActivity(this, 20, openApp, piFlags);

            Notification.Builder builder = (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O)
                    ? new Notification.Builder(this, DriverKeepAliveService.CHANNEL_OFFERS)
                    : new Notification.Builder(this);

            Notification n = builder
                    .setContentTitle(title)
                    .setContentText(summary)
                    .setSmallIcon(R.mipmap.ic_launcher)
                    .setContentIntent(pendingIntent)
                    .setAutoCancel(true)
                    .build();
            nm.notify((int) (System.currentTimeMillis() % 100000), n);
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
            reloadDriver();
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
            Toast.makeText(this, "Press Back again to exit RideNDine Driver", Toast.LENGTH_SHORT).show();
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

    private class DriverBridge {
        @JavascriptInterface
        public boolean isDriverTabletApp() {
            return true;
        }

        @JavascriptInterface
        public String getDeviceStatus() {
            return buildDeviceStatusJson();
        }

        @JavascriptInterface
        public void playOfferAlert() {
            runOnUiThread(() -> playNativeDriverAlert());
        }

        @JavascriptInterface
        public void showNewOfferNotification(String title, String summary) {
            runOnUiThread(() -> postOfferNotification(title, summary));
        }

        @JavascriptInterface
        public void openNavigation(String destination) {
            runOnUiThread(() -> {
                try {
                    Uri navUri = Uri.parse("google.navigation:q=" + Uri.encode(destination));
                    Intent mapIntent = new Intent(Intent.ACTION_VIEW, navUri);
                    startActivity(mapIntent);
                } catch (Exception e) {
                    try {
                        Uri webUri = Uri.parse("https://www.google.com/maps/dir/?api=1&destination=" + Uri.encode(destination));
                        startActivity(new Intent(Intent.ACTION_VIEW, webUri));
                    } catch (Exception ignored) {}
                }
            });
        }
    }
}
