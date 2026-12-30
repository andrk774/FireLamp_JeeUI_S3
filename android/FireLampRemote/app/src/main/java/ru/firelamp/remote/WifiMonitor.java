package ru.firelamp.remote;

import android.content.Context;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkRequest;
import android.os.SystemClock;
import java.util.HashSet;
import java.util.Set;

/** Watch every local Wi-Fi connection, even if Android uses mobile data by default. */
final class WifiMonitor extends ConnectivityManager.NetworkCallback {
    private final Set<Network> networks = new HashSet<>();
    private final long started = SystemClock.elapsedRealtime();
    private ConnectivityManager manager;
    private boolean received;

    WifiMonitor(Context app) {
        try {
            ConnectivityManager cm = app.getSystemService(ConnectivityManager.class);
            if (cm == null) return;
            // A lamp's access point need not be trusted or have Internet capability.
            NetworkRequest request = new NetworkRequest.Builder()
                    .addTransportType(NetworkCapabilities.TRANSPORT_WIFI)
                    .removeCapability(NetworkCapabilities.NET_CAPABILITY_TRUSTED)
                    .build();
            manager = cm;
            cm.registerNetworkCallback(request, this);
        } catch (RuntimeException unavailable) {
            manager = null;
        }
    }

    @Override public synchronized void onAvailable(Network network) {
        if (manager == null) return;
        networks.add(network);
        received = true;
    }

    @Override public synchronized void onLost(Network network) {
        networks.remove(network);
    }

    synchronized String state() {
        if (manager == null) return "unknown";
        // Do not block a probe while Android dispatches initial callbacks.
        if (!received && SystemClock.elapsedRealtime() - started < 1000) return "unknown";
        return networks.isEmpty() ? "offline" : "wifi";
    }

    void close() {
        ConnectivityManager cm;
        synchronized (this) {
            cm = manager;
            manager = null;
            networks.clear();
        }
        if (cm != null) {
            try { cm.unregisterNetworkCallback(this); }
            catch (RuntimeException unavailable) { /* Service already disconnected. */ }
        }
    }
}
