package ru.firelamp.remote;

import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;
import android.os.SystemClock;

/** Only a transient event time crosses the WebView bridge. Never retain message data. */
public final class PocketAlerts extends NotificationListenerService {
    static volatile long event;
    static volatile boolean connected;
    @Override public void onListenerConnected() { connected=true; }
    @Override public void onListenerDisconnected() { connected=false; event=0; }
    @Override public void onDestroy() {
        connected=false;
        event=0;
        super.onDestroy();
    }
    @Override public void onNotificationPosted(StatusBarNotification n) {
        if (n != null && n.isClearable() && !getPackageName().equals(n.getPackageName()))
            event = SystemClock.elapsedRealtime();
    }
}
