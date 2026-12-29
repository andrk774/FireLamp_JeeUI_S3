package ru.firelamp.remote;

import android.content.Context;
import android.media.AudioAttributes;
import android.media.MediaDataSource;
import android.media.MediaPlayer;
import android.media.audiofx.Equalizer;
import android.os.Handler;
import android.os.PowerManager;
import java.io.IOException;
import java.net.URL;
import java.util.concurrent.Executor;

/** One player per station. Creation, effects and teardown run on the service's media looper. */
final class RadioPlayer {
    interface Events {
        void connected(RadioFeed stream);
        void buffering(boolean waiting);
        void ready();
        void playing(boolean eq);
        void title(String text);
        void failure(String text);
    }

    static final AudioAttributes ATTRIBUTES = new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build();

    private final Handler media, main;
    private final Events events;
    private final RadioFeed.Connection connection = new RadioFeed.Connection();
    private volatile boolean cancelled;
    private MediaPlayer player;
    private Equalizer equalizer;
    private RadioFeed feed;
    private boolean prepared, playing;
    private volatile String pendingTitle;
    private final java.util.concurrent.atomic.AtomicBoolean titlePending =
            new java.util.concurrent.atomic.AtomicBoolean();

    RadioPlayer(Handler media, Handler main, Events events) {
        this.media = media;
        this.main = main;
        this.events = events;
    }

    private void send(Runnable callback) {
        if (!cancelled) main.post(() -> { if (!cancelled) callback.run(); });
    }

    // A malformed server can send a new ICY block after every byte. Bound UI work.
    private void updateTitle(String value) {
        pendingTitle = value;
        if (titlePending.compareAndSet(false, true)) main.postDelayed(() -> {
            titlePending.set(false);
            if (!cancelled) events.title(pendingTitle);
        }, 500);
    }

    private void fail() {
        send(() -> events.failure("Поток недоступен или формат не поддерживается"));
    }

    void prepare(Context context, URL url, boolean catalog) {
        media.post(() -> {
            if (cancelled) return;
            try {
                feed = connection.open(url, this::updateTitle, catalog);
                if (cancelled) return;
                send(() -> events.connected(feed));
                player = new MediaPlayer();
                player.setAudioAttributes(ATTRIBUTES);
                player.setWakeMode(context, PowerManager.PARTIAL_WAKE_LOCK);
                player.setOnInfoListener((mp, what, extra) -> {
                    if (playing && (what == MediaPlayer.MEDIA_INFO_BUFFERING_START ||
                            what == MediaPlayer.MEDIA_INFO_BUFFERING_END))
                        send(() -> events.buffering(what == MediaPlayer.MEDIA_INFO_BUFFERING_START));
                    return false;
                });
                player.setOnErrorListener((mp, what, extra) -> { fail(); return true; });
                player.setOnCompletionListener(mp -> send(() -> events.failure("Станция прервала эфир")));
                player.setOnPreparedListener(mp -> {
                    if (cancelled) return;
                    prepared = true;
                    try {
                        int id = mp.getAudioSessionId();
                        // Session 0 is the global output mix, never apply EQ there.
                        if (id > 0) {
                            equalizer = new Equalizer(0, id);
                            if (equalizer.getNumberOfBands() < 3 || !equalizer.hasControl()) releaseEq();
                        }
                    } catch (RuntimeException unavailable) { releaseEq(); }
                    send(events::ready);
                });
                player.setDataSource(new Source(feed));
                if (!cancelled) player.prepareAsync();
            } catch (IOException | RuntimeException error) {
                // Never expose the URL, HTTP details, or signed query parameters.
                fail();
            }
        });
    }

    void update(RadioService.Levels levels, boolean audible) {
        media.post(() -> {
            if (cancelled || !prepared) return;
            try {
                if (!audible) {
                    if (playing) player.pause();
                    playing = false;
                    return;
                }
                float volume = RadioFeed.gain(levels.volume, levels.trim);
                player.setVolume(volume, volume);
                applyEffect(levels);
                if (!playing) player.start();
                playing = true;
                final boolean eq = equalizer != null;
                send(() -> events.playing(eq));
            } catch (RuntimeException failure) { fail(); }
        });
    }

    private void applyEffect(RadioService.Levels levels) {
        if (equalizer == null) return;
        try {
            short[] range = equalizer.getBandLevelRange();
            int bands = equalizer.getNumberOfBands();
            for (short i = 0; i < bands; i++) {
                // Equalizer center frequencies are in millihertz, levels in millibels.
                int hz = equalizer.getCenterFreq(i) / 1000;
                int gain = (hz < 400 || i == 0) ? levels.bass :
                        (hz > 3500 || i == bands - 1) ? levels.treble : levels.mid;
                equalizer.setBandLevel(i, (short) Math.max(range[0], Math.min(range[1], gain * 100)));
            }
            if (equalizer.setEnabled(levels.bass != 0 || levels.mid != 0 || levels.treble != 0) != 0)
                releaseEq();
        } catch (RuntimeException unavailable) { releaseEq(); }
    }

    private void releaseEq() {
        if (equalizer != null) {
            try { equalizer.release(); } catch (RuntimeException ignored) {}
            equalizer = null;
        }
    }

    void cancel(Executor disconnect) {
        if (cancelled) return;
        cancelled = true;
        // Unblock an in-flight read without waiting for a socket or a decoder on the UI thread.
        disconnect.execute(connection::close);
        media.post(() -> {
            releaseEq();
            if (player != null) {
                try { player.release(); } catch (RuntimeException ignored) {}
                player = null;
            }
            if (feed != null) {
                try { feed.close(); } catch (IOException ignored) {}
            }
        });
    }

    private static final class Source extends MediaDataSource {
        private final RadioFeed feed;
        Source(RadioFeed feed) { this.feed = feed; }
        @Override public int readAt(long position, byte[] buffer, int offset, int size) throws IOException {
            return feed.readAt(position, buffer, offset, size);
        }
        @Override public long getSize() { return -1L; }
        @Override public void close() throws IOException { feed.close(); }
    }
}
