package ru.firelamp.remote;

import android.Manifest;
import android.app.Activity;
import android.content.pm.PackageManager;
import android.media.AudioFormat;
import android.media.AudioRecord;
import android.media.MediaRecorder;
import android.os.SystemClock;
import android.util.Base64;
import android.webkit.WebView;

/** Bounded foreground instrument. The latest window is replaced, never recorded to disk.
 * The native side stops independently if polling ceases or the activity leaves foreground. */
final class RadioMicrophone {
    private static final int HZ = 16000, COUNT = 1024;
    private volatile Session active;
    private volatile String state = "off";

    synchronized String command(WebView view, String op) {
        if ("stop".equals(op)) { close(); return "off"; }
        if ("read".equals(op)) {
            Session current = active;
            if (current == null) return state;
            current.seen = SystemClock.elapsedRealtime();
            return current.frame;
        }
        if (!"start".equals(op) || !(view.getContext() instanceof Activity)) return "off";
        Activity host = (Activity) view.getContext();
        if (host.checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            view.post(() -> {
                if (view.hasWindowFocus() && AssetClient.HOME.equals(view.getUrl()))
                    host.requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, 42);
            });
            return "permission";
        }
        if (active == null) {
            state = "wait";
            active = new Session();
            new Thread(active, "Local light meter").start();
        }
        return "wait";
    }

    synchronized void close() {
        state = "off";
        active = null;
    }

    private final class Session implements Runnable {
        volatile long seen = SystemClock.elapsedRealtime();
        volatile String frame = "wait";

        private AudioRecord open(int channels) {
            int layout = channels == 2 ? AudioFormat.CHANNEL_IN_STEREO : AudioFormat.CHANNEL_IN_MONO;
            int min = AudioRecord.getMinBufferSize(HZ, layout, AudioFormat.ENCODING_PCM_16BIT);
            if (min <= 0) return null;
            AudioRecord source = null;
            try {
                source = new AudioRecord(MediaRecorder.AudioSource.MIC, HZ, layout,
                        AudioFormat.ENCODING_PCM_16BIT, Math.max(2*min, COUNT*channels*4));
                if (source.getState() == AudioRecord.STATE_INITIALIZED && source.getChannelCount() == channels)
                    return source;
            } catch (RuntimeException ignored) { }
            if (source != null) source.release();
            return null;
        }

        @Override public void run() {
            long deadline = seen + 15 * 60000L;
            AudioRecord source = null;
            try {
                if (active != this) return;
                source = open(2);
                if (source == null) source = open(1);
                if (source == null || active != this) return;
                int channels = source.getChannelCount(), used = 0, seq = 0;
                byte[] buffer = new byte[COUNT * channels * 2];
                source.startRecording();
                if (source.getRecordingState() != AudioRecord.RECORDSTATE_RECORDING) return;
                while (active == this && SystemClock.elapsedRealtime() < Math.min(deadline, seen + 2000)) {
                    int got = source.read(buffer, used, buffer.length-used, AudioRecord.READ_NON_BLOCKING);
                    if (got < 0) return;
                    if (got == 0) { SystemClock.sleep(10); continue; }
                    used += got;
                    if (used == buffer.length) {
                        frame = channels + ":" + (++seq) + ":" + Base64.encodeToString(buffer, Base64.NO_WRAP);
                        used = 0;
                    }
                }
            } catch (RuntimeException unavailable) {
                // Permission can be withdrawn while the panel is open.
            } finally {
                if (source != null) source.release();
                frame = "off";
                synchronized (RadioMicrophone.this) {
                    if (active == this) {
                        state = SystemClock.elapsedRealtime() >= deadline ? "off" : "error";
                        active = null;
                    }
                }
            }
        }
    }
}
