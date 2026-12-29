package ru.firelamp.remote;

import android.content.Context;
import android.content.SharedPreferences;
import org.json.JSONException;
import org.json.JSONObject;
import java.util.Iterator;

/** Optional bounded counters. IDs are random values assigned locally to saved stations.
 * No URL, label, station UUID, event timestamp or ICY text is retained here. */
final class RadioMetrics {
    private static SharedPreferences preferences;
    private static JSONObject stats;
    private static boolean enabled;

    static synchronized void init(Context context) {
        if (preferences != null) return;
        preferences = context.getSharedPreferences("radio.quality", Context.MODE_PRIVATE);
        enabled = preferences.getBoolean("enabled", false);
        try { stats = new JSONObject(enabled ? preferences.getString("data", "{}") : "{}"); }
        catch (JSONException corrupt) { stats = new JSONObject(); }
    }

    static synchronized void configure(boolean keep) {
        enabled = keep;
        stats = new JSONObject();
        preferences.edit().clear().putBoolean("enabled", keep).apply();
    }

    static synchronized JSONObject append(JSONObject result) throws JSONException {
        return result.put("qualityOn", enabled).put("quality", new JSONObject(stats.toString()));
    }

    static synchronized void event(String id, boolean alternate, String kind, long delay) {
        if (!enabled || id == null || !id.matches("[a-f0-9]{24}")) return;
        String key = id + (alternate ? "b":"a");
        try {
            JSONObject row = stats.optJSONObject(key);
            if (row == null) {
                while (stats.length() >= 48) {
                    Iterator<String> it = stats.keys();
                    if (!it.hasNext()) break;
                    stats.remove(it.next());
                }
                stats.put(key, row = new JSONObject());
            }
            if ("starts".equals(kind)) {
                row.put("failed", 0);
                row.put("ms", row.optLong("ms") + Math.max(0, delay));
            }
            row.put(kind, row.optLong(kind) + 1);
            preferences.edit().putString("data", stats.toString()).apply();
        } catch (JSONException ignore) { /* Counter errors must not interrupt playback. */ }
    }
}
