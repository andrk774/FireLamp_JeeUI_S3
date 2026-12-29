package ru.firelamp.wrist;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.SystemClock;

import java.security.SecureRandom;

final class Access {
    private static Access instance;
    static synchronized Access get(Context context) {
        if (instance == null) instance = new Access(context.getApplicationContext());
        return instance;
    }

    final SharedPreferences preferences;
    private volatile Gateway.Target active;
    final LampHttp lamp = new LampHttp();
    final Gateway gateway;

    private Access(Context context) {
        preferences = context.getSharedPreferences("authorized", Context.MODE_PRIVATE);
        String host = preferences.getString("ip", null);
        String node = preferences.getString("watch", null);
        if (Protocol.local(host) && node != null && !node.isEmpty()) {
            active = new Gateway.Target(host, node);
        }
        gateway = new Gateway(() -> active, lamp, SystemClock::elapsedRealtime, new SecureRandom()::nextLong);
    }

    Gateway.Target current() { return active; }

    boolean grant(String ip, String peer) {
        Gateway.Target choice = new Gateway.Target(ip, peer);
        if (!preferences.edit().clear().putString("ip", ip).putString("watch", peer).commit()) return false;
        active = choice;
        return true;
    }

    boolean revoke() {
        active = null;
        return preferences.edit().clear().commit();
    }
}
