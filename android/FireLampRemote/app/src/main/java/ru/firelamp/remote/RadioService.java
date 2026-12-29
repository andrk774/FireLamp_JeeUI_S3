package ru.firelamp.remote;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ServiceInfo;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.os.Looper;
import android.os.SystemClock;
import java.io.IOException;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONException;
import org.json.JSONObject;

/** User-initiated live radio only. No saved streams, boot receiver or automatic restart. */
public final class RadioService extends Service {
    private static final String CHANNEL = "internet_radio";
    private static final String STOP = "ru.firelamp.remote.STOP_RADIO";
    private static final int NOTICE = 405;
    private static final Handler MAIN = new Handler(Looper.getMainLooper());
    private static volatile Track current = new Track(new Levels(), 0, "");
    private static RadioService instance;

    static final class Levels {
        final int volume, bass, mid, treble, trim;
        Levels() { volume = 25; bass = mid = treble = trim = 0; }
        Levels(JSONObject input) throws JSONException {
            volume = number(input, "volume", 0, 100);
            trim = input.has("trim") ? number(input, "trim", -12, 6) : 0;
            bass = number(input, "bass", -12, 12);
            mid = number(input, "mid", -12, 12);
            treble = number(input, "treble", -12, 12);
        }
    }

    private static int number(JSONObject input, String key, int min, int max) throws JSONException {
        Object item = input.get(key);
        if (!(item instanceof Number)) throw new JSONException("number");
        double value = ((Number) item).doubleValue();
        if (value < min || value > max || value != Math.floor(value)) throw new JSONException("range");
        return (int) value;
    }

    private static long deadline(JSONObject input, long previous) throws JSONException {
        if (!input.has("sleepMin")) return previous;
        int minutes = number(input, "sleepMin", 0, 180);
        return minutes == 0 ? 0 : SystemClock.elapsedRealtime() + 60000L * minutes;
    }

    // Each play receives a distinct identity. Results from a previous connection cannot
    // overwrite a newer selection, even if both selections refer to the same URL.
    private static final class Track {
        final int index;
        final String name, error;
        final URL url;
        final RadioFeed.Backup backup;
        volatile RadioFeed stream;
        volatile long started, connected, playing;
        volatile boolean stopAfterTitle, buffering, retrying;
        String meter = "";
        RadioFeed.Retry retries;
        boolean lighter;
        volatile int pauses;
        final boolean catalog;
        volatile String state, title = "";
        volatile boolean eq;
        volatile Levels levels;
        volatile long until;

        Track(Levels levels, int index, String error) {
            this.levels = levels;
            this.index = index;
            this.error = error;
            url = null; backup = null;
            catalog = false;
            name = "";
            state = error.isEmpty() ? "stopped" : "error";
        }

        Track(JSONObject input) throws JSONException, IOException {
            if (!(input.get("url") instanceof String) || !(input.get("name") instanceof String))
                throw new JSONException("station");
            url = RadioFeed.endpoint(input.getString("url"));
            if (input.has("catalog") && !(input.get("catalog") instanceof Boolean))
                throw new JSONException("catalog");
            catalog = input.optBoolean("catalog", false);
            if (catalog) PublicHttp.host(url);
            if (input.has("backup") && !(input.get("backup") instanceof String))
                throw new JSONException("backup");
            meter = input.optString("meter", "");
            retries = new RadioFeed.Retry(input.has("retry") ? number(input, "retry", 0, 4) : 0,
                    input.has("interval") ? number(input, "interval", 3, 60) : 10);
            lighter = input.optBoolean("lighter", false) && input.has("backup");
            backup = new RadioFeed.Backup(url, input.has("backup") ? input.getString("backup") : null, catalog);
            String label = RadioFeed.display(input.getString("name"));
            name = label.isEmpty() ? "Интернет-радио" : label;
            index = number(input, "index", 0, 100000);
            levels = new Levels(input);
            until = deadline(input, 0);
            state = "connecting";
            error = "";
        }

        String json() { return json(null); }

        // An invalid command leaves the existing track intact. The JS bridge uses
        // ok=false to keep its previous selection and stop control in this case.
        String json(String rejection) {
            Levels l = levels;
            RadioFeed feed = stream;
            long age = SystemClock.elapsedRealtime() - connected;
            long bytes = feed == null ? 0 : feed.end;
            try {
                return RadioMetrics.append(new JSONObject()).put("ok", rejection == null).put("state", state).put("station", name)
                        .put("title", title).put("error", rejection == null ? error : rejection).put("index", index)
                        .put("connectMs", connected > 0 ? connected - started : -1)
                        .put("bufferMs", playing > 0 ? playing - connected : -1)
                        .put("pauses", pauses).put("audioBytes", bytes).put("mbPerHour", age >= 15000 ? Math.round(bytes * 3.6 / age) : 0)
                        .put("buffering", buffering).put("recovering", retrying).put("stopAfterTitle", stopAfterTitle)
                        .put("usingBackup", backup != null && backup.used()).put("volume", l.volume).put("bass", l.bass).put("mid", l.mid)
                        .put("treble", l.treble).put("eq", eq)
                        .put("sleepLeftSec", Math.max(0, until - SystemClock.elapsedRealtime() + 999) / 1000)
                        .toString();
            } catch (JSONException ignored) { return "{}"; }
        }
    }

    static synchronized String command(Context context, String raw, boolean visible) {
        RadioMetrics.init(context);
        Track previous = current;
        try {
            if (raw == null || raw.length() > 2048) throw new JSONException("size");
            JSONObject input = new JSONObject(raw);
            switch (input.getString("op")) {
                case "status": return previous.json();
                case "diagnostics":
                    if (!visible || !(input.opt("enabled") instanceof Boolean))
                        return previous.json("Откройте настройки радио");
                    RadioMetrics.configure(input.getBoolean("enabled"));
                    return previous.json();
                case "stop":
                    current = new Track(previous.levels, previous.index, "");
                    MAIN.post(() -> {
                        if (instance != null && current.url == null) instance.finishPlayback();
                    });
                    break;
                case "finishSong":
                    if (previous.url == null || !"playing".equals(previous.state))
                        return previous.json("Сначала запустите станцию");
                    previous.stopAfterTitle = !previous.stopAfterTitle;
                    if (previous.stopAfterTitle && previous.until == 0) {
                        previous.until = SystemClock.elapsedRealtime() + 30 * 60000L;
                        MAIN.post(() -> {
                            if (instance != null && instance.owns(previous)) instance.setTimer();
                        });
                    }
                    break;
                case "settings":
                    Levels levels = new Levels(input);
                    long until = deadline(input, previous.until);
                    previous.levels = levels;
                    if (previous.url != null) {
                        previous.until = until;
                        if (until == 0) previous.stopAfterTitle = false;
                    }
                    MAIN.post(() -> {
                        if (instance != null && instance.owns(previous)) instance.applySettings();
                    });
                    break;
                case "play":
                    if (!visible) return previous.json("Откройте приложение для запуска");
                    Track next = new Track(input);
                    try {
                        // The address stays in process memory, never in an Intent or notification.
                        if (context.startForegroundService(new Intent(context, RadioService.class)) == null)
                            return previous.json("Служба радио недоступна");
                    } catch (RuntimeException denied) {
                        return previous.json("Система запретила запуск радио");
                    }
                    current = next;
                    break;
                default: throw new JSONException("operation");
            }
            return current.json();
        } catch (JSONException | IOException | IllegalArgumentException invalid) {
            return previous.json("Проверьте адрес и параметры радиостанции");
        }
    }

    private final HandlerThread thread = new HandlerThread("Radio playback");
    private final ExecutorService disconnect = Executors.newSingleThreadExecutor();
    private Handler media;
    private AudioManager audio;
    private AudioFocusRequest focus;
    private MediaSession session;
    private RadioPlayer player;
    private Track owned;
    private int lastStartId;
    private boolean audible;
    private final Runnable timeout = () -> failStream(owned, "Истекло время подключения к станции");
    private final Runnable reconnect = () -> {
        if (owns(owned)) {
            if (owned.until != 0 && owned.until <= SystemClock.elapsedRealtime()) end("");
            else startStream(owned);
        }
    };
    private final Runnable focusTimeout = () -> end("");
    private final Runnable sleep = () -> end("");
    private final Runnable notifyChanges = () -> {
        if (owns(owned)) getSystemService(NotificationManager.class).notify(NOTICE, notification(owned));
    };

    private final BroadcastReceiver headphones = new BroadcastReceiver() {
        @Override public void onReceive(Context context, Intent intent) {
            if (AudioManager.ACTION_AUDIO_BECOMING_NOISY.equals(intent.getAction())) end("");
        }
    };

    @Override public void onCreate() {
        super.onCreate();
        instance = this;
        thread.start();
        media = new Handler(thread.getLooper());
        audio = getSystemService(AudioManager.class);
        NotificationChannel channel = new NotificationChannel(CHANNEL, "Интернет-радио",
                NotificationManager.IMPORTANCE_LOW);
        channel.setSound(null, null);
        getSystemService(NotificationManager.class).createNotificationChannel(channel);
        session = new MediaSession(this, "FireLamp Radio");
        session.setCallback(new MediaSession.Callback() {
            @Override public void onStop() { end(""); }
            // A live station has no seekable pause position. Release it on a headset pause.
            @Override public void onPause() { end(""); }
        }, MAIN);
        IntentFilter filter = new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY);
        if (Build.VERSION.SDK_INT >= 33) registerReceiver(headphones, filter, Context.RECEIVER_NOT_EXPORTED);
        else registerReceiver(headphones, filter);
    }

    @Override public IBinder onBind(Intent intent) { return null; }

    private boolean owns(Track track) { return track != null && track == owned && track == current; }

    @Override public int onStartCommand(Intent intent, int flags, int id) {
        lastStartId = id;
        if (intent != null && STOP.equals(intent.getAction())) {
            end("");
            return START_NOT_STICKY;
        }
        // startForegroundService may dispatch this callback before command() has returned.
        final Track track;
        synchronized (RadioService.class) { track = current; }
        if (owns(track)) return START_NOT_STICKY;
        release();
        owned = track;
        try {
            Notification notice = notification(track);
            if (Build.VERSION.SDK_INT >= 29)
                startForeground(NOTICE, notice, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
            else startForeground(NOTICE, notice);
        } catch (RuntimeException denied) {
            end("Система запретила фоновое воспроизведение");
            return START_NOT_STICKY;
        }
        if (track.url == null) {
            finishPlayback();
            return START_NOT_STICKY;
        }
        startStream(track);
        return START_NOT_STICKY;
    }

    // Do not fall back on a stop, lost focus or sleep. Keep the original deadline
    // across all attempts and discard pending callbacks on the old player.
    private void failStream(Track track, String message) {
        if (!owns(track)) return;
        if (focus != null && !audible) { end(message); return; }
        RadioMetrics.event(track.meter, track.backup.used(), "failed", 0);
        // An explicit backup is tried immediately. Extra attempts are optional and bounded.
        int delay = track.backup.advance() ? 0 : track.retries.nextDelay();
        if (delay < 0) { end(message); return; }
        if (track.until != 0 && track.until <= SystemClock.elapsedRealtime()) {
            end("");
            return;
        }
        release();
        track.connected = track.playing = 0;
        track.stream = null;
        track.pauses = 0;
        track.title = "";
        track.state = "connecting";
        track.eq = false;
        track.buffering = false;
        track.retrying = true;
        owned = track;
        setTimer();
        MAIN.postDelayed(reconnect, delay);
        refreshNotification();
    }

    private void startStream(final Track track) {
        session.setActive(true);
        track.started = SystemClock.elapsedRealtime();
        player = new RadioPlayer(media, MAIN, new RadioPlayer.Events() {
            @Override public void connected(RadioFeed stream) {
                if (!owns(track)) return;
                track.connected = SystemClock.elapsedRealtime();
                track.stream = stream;
            }
            @Override public void buffering(boolean waiting) {
                if (!owns(track) || !audible || waiting == track.buffering) return;
                track.buffering = waiting;
                if (!waiting) return;
                RadioMetrics.event(track.meter, track.backup.used(), "pauses", 0);
                ++track.pauses;
                if (track.lighter && !track.backup.used() && track.pauses >= 3)
                    failStream(track, "Частые остановки потока");
            }
            @Override public void ready() {
                if (owns(track)) requestFocus(track);
            }
            @Override public void playing(boolean available) {
                if (!owns(track) || !audible) return;
                MAIN.removeCallbacks(timeout);
                if (track.playing == 0) {
                    track.playing = SystemClock.elapsedRealtime();
                    RadioMetrics.event(track.meter, track.backup.used(), "starts", track.playing - track.started);
                }
                track.retrying = false;
                track.eq = available;
                track.state = "playing";
                refreshNotification();
            }
            @Override public void title(String title) {
                if (owns(track)) {
                    if (track.stopAfterTitle && !track.title.isEmpty() && !title.equals(track.title) && !title.isEmpty()) {
                        end("");
                        return;
                    }
                    track.title = title;
                    refreshNotification();
                }
            }
            @Override public void failure(String message) {
                failStream(track, message);
            }
        });
        MAIN.postDelayed(timeout, 30000);
        setTimer();
        player.prepare(getApplicationContext(), track.backup.select(track.url), track.catalog);
    }

    private void requestFocus(Track track) {
        final RadioPlayer source = player;
        focus = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                .setAudioAttributes(RadioPlayer.ATTRIBUTES)
                .setWillPauseWhenDucked(true)
                .setOnAudioFocusChangeListener(change -> {
                    if (!owns(track) || source != player) return;
                    switch (change) {
                        case AudioManager.AUDIOFOCUS_GAIN:
                            audible = true;
                            MAIN.removeCallbacks(focusTimeout);
                            player.update(track.levels, true);
                            break;
                        case AudioManager.AUDIOFOCUS_LOSS_TRANSIENT:
                        case AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK:
                            audible = false;
                            track.state = "connecting";
                            player.update(track.levels, false);
                            MAIN.removeCallbacks(timeout);
                            MAIN.removeCallbacks(focusTimeout);
                            MAIN.postDelayed(focusTimeout, 90000);
                            refreshNotification();
                            break;
                        default: end("");
                    }
                }, MAIN).build();
        boolean granted;
        try {
            granted = audio.requestAudioFocus(focus) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED;
        } catch (RuntimeException denied) {
            granted = false;
        }
        if (!granted) {
            focus = null;
            end("Сейчас звук занят другим приложением");
            return;
        }
        audible = true;
        player.update(track.levels, true);
    }

    private void applySettings() {
        if (player != null) player.update(owned.levels, audible);
        setTimer();
    }

    private void setTimer() {
        MAIN.removeCallbacks(sleep);
        if (owned.until != 0) MAIN.postDelayed(sleep,
                Math.max(0, owned.until - SystemClock.elapsedRealtime()));
    }

    private void refreshNotification() {
        MAIN.removeCallbacks(notifyChanges);
        MAIN.postDelayed(notifyChanges, 300);
    }

    private Notification notification(Track track) {
        boolean live = "playing".equals(track.state), paused = focus != null && !audible;
        String subtitle = paused ? "Пауза" : live ?
                (track.title.isEmpty() ? "Прямой эфир" : track.title) : "Подключение…";
        session.setMetadata(new MediaMetadata.Builder()
                .putString(MediaMetadata.METADATA_KEY_TITLE, track.name)
                .putString(MediaMetadata.METADATA_KEY_ARTIST, subtitle).build());
        session.setPlaybackState(new PlaybackState.Builder()
                .setActions(PlaybackState.ACTION_STOP | PlaybackState.ACTION_PAUSE)
                .setState(paused ? PlaybackState.STATE_PAUSED : live ?
                        PlaybackState.STATE_PLAYING : PlaybackState.STATE_CONNECTING,
                        PlaybackState.PLAYBACK_POSITION_UNKNOWN, live ? 1 : 0).build());
        PendingIntent open = PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP), PendingIntent.FLAG_IMMUTABLE);
        PendingIntent stop = PendingIntent.getService(this, 1, new Intent(this, RadioService.class)
                .setAction(STOP), PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder builder = new Notification.Builder(this, CHANNEL);
        if (Build.VERSION.SDK_INT >= 31)
            builder.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE);
        return builder
                .setSmallIcon(android.R.drawable.ic_media_play).setContentTitle(track.name)
                .setContentText(subtitle).setContentIntent(open)
                .setVisibility(Notification.VISIBILITY_PRIVATE)
                .setOnlyAlertOnce(true).setShowWhen(false).setOngoing(true)
                .setCategory(Notification.CATEGORY_TRANSPORT)
                .setStyle(new Notification.MediaStyle().setMediaSession(session.getSessionToken())
                        .setShowActionsInCompactView(0))
                .addAction(new Notification.Action.Builder(
                        android.graphics.drawable.Icon.createWithResource(this, android.R.drawable.ic_media_pause),
                        "Стоп", stop).build()).build();
    }

    private void end(String reason) {
        synchronized (RadioService.class) {
            if (current.url != null && !owns(owned)) return;
            if (owns(owned)) current = new Track(owned.levels, owned.index, reason);
        }
        finishPlayback();
    }

    private void finishPlayback() {
        release();
        stopForeground(STOP_FOREGROUND_REMOVE);
        // A new play request can already be queued while the old player is stopping.
        if (lastStartId != 0) stopSelfResult(lastStartId);
    }

    private void release() {
        MAIN.removeCallbacks(reconnect);
        MAIN.removeCallbacks(timeout);
        MAIN.removeCallbacks(focusTimeout);
        MAIN.removeCallbacks(sleep);
        MAIN.removeCallbacks(notifyChanges);
        owned = null;
        audible = false;
        if (player != null) { player.cancel(disconnect); player = null; }
        if (focus != null) {
            try { audio.abandonAudioFocusRequest(focus); } catch (RuntimeException ignored) {}
            focus = null;
        }
        session.setActive(false);
    }

    @Override public void onDestroy() {
        if (instance == this) instance = null;
        synchronized (RadioService.class) {
            if (owns(owned)) current = new Track(owned.levels, owned.index, "");
        }
        release();
        unregisterReceiver(headphones);
        session.release();
        disconnect.shutdown();
        thread.quitSafely();
        super.onDestroy();
    }
}
