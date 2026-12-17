package ca.ridendine.chef;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;

public class KitchenKeepAliveService extends Service {
    public static final String CHANNEL_STATUS = "ridendine_kitchen_status";
    public static final String CHANNEL_ORDERS = "ridendine_kitchen_orders";
    private static final int NOTIFICATION_ID = 1001;

    public static void ensureChannels(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;

        NotificationChannel statusCh = new NotificationChannel(
                CHANNEL_STATUS,
                "Kitchen Connection Status",
                NotificationManager.IMPORTANCE_LOW
        );
        statusCh.setDescription("Keeps RideNDine Chef connected to live orders");
        nm.createNotificationChannel(statusCh);

        NotificationChannel ordersCh = new NotificationChannel(
                CHANNEL_ORDERS,
                "New Kitchen Orders",
                NotificationManager.IMPORTANCE_HIGH
        );
        ordersCh.setDescription("High-priority alerts when a new customer order arrives");
        ordersCh.enableVibration(true);
        nm.createNotificationChannel(ordersCh);
    }

    @Override
    public void onCreate() {
        super.onCreate();
        ensureChannels(this);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        ensureChannels(this);

        Intent openApp = new Intent(this, MainActivity.class);
        openApp.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT
                | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);
        PendingIntent pendingIntent = PendingIntent.getActivity(this, 0, openApp, piFlags);

        Notification.Builder builder = (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O)
                ? new Notification.Builder(this, CHANNEL_STATUS)
                : new Notification.Builder(this);

        Notification notification = builder
                .setContentTitle("RideNDine Chef — Live Kitchen")
                .setContentText("Connected and listening for incoming orders")
                .setSmallIcon(R.mipmap.ic_launcher)
                .setContentIntent(pendingIntent)
                .setOngoing(true)
                .build();

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
            } else {
                startForeground(NOTIFICATION_ID, notification);
            }
        } catch (Exception ignored) {
            // Gracefully continue even if foreground service permission is restricted
        }

        return START_STICKY;
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
