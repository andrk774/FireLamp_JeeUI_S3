package ru.firelamp.remote;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.util.Base64;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.net.URL;
import java.util.Set;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.ScheduledThreadPoolExecutor;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import javax.net.ssl.HttpsURLConnection;

/** Independent, bounded workers. Slow artwork cannot delay catalog lookup or lamp control. */
final class CatalogBridge {
    interface Callback { void reply(String id, int status, String value); }
    private final Callback callback;
    private final ThreadPoolExecutor lists = pool(2, 6), logos = pool(3, 18);
    private final ScheduledThreadPoolExecutor deadlines = new ScheduledThreadPoolExecutor(1);
    private final Set<Task> pending = ConcurrentHashMap.newKeySet();
    private volatile boolean closed;

    CatalogBridge(Callback callback) {
        this.callback = callback;
        deadlines.setRemoveOnCancelPolicy(true);
    }

    private static ThreadPoolExecutor pool(int size, int queue) {
        ThreadPoolExecutor pool = new ThreadPoolExecutor(size, size, 10, TimeUnit.SECONDS,
                new ArrayBlockingQueue<>(queue));
        pool.allowCoreThreadTimeOut(true);
        return pool;
    }

    void request(String id, String url, boolean logo) {
        if (closed || id == null || id.length() > 256) return;
        if (url == null || url.length() > 4096) { callback.reply(id, 400, ""); return; }
        Task task = new Task(id, url, logo);
        pending.add(task);
        try {
            task.timeout = deadlines.schedule(() -> task.finish(0, ""), 10, TimeUnit.SECONDS);
            task.executor.execute(task);
        } catch (RejectedExecutionException full) {
            task.finish(429, "");
        }
    }

    private final class Task implements Runnable {
        final String id, raw;
        final boolean logo;
        final ThreadPoolExecutor executor;
        final PublicHttp connection = new PublicHttp();
        volatile HttpsURLConnection directory;
        final AtomicBoolean done = new AtomicBoolean();
        volatile ScheduledFuture<?> timeout;

        Task(String id, String raw, boolean logo) {
            this.id = id;
            this.raw = raw;
            this.logo = logo;
            executor = logo ? logos : lists;
        }

        @Override public void run() {
            if (closed || done.get()) return;
            URL url = null;
            try {
                if (logo) url = CatalogApi.endpoint(raw, true);
                else directory = CatalogApi.open(raw);
            }
            catch (IOException | RuntimeException invalid) { finish(400, ""); return; }
            try {
                if (closed || done.get()) return;
                PublicHttp.Response response = logo ? connection.get(url, PublicHttp.Kind.LOGO)
                        : new PublicHttp.Response(directory);
                if (response.status != 200) { finish(response.status, ""); return; }
                finish(200, logo ? thumbnail(CatalogApi.logo(response)) : CatalogApi.json(response));
            } catch (IOException | RuntimeException unavailable) {
                finish(0, "");
            } finally {
                connection.close();
                if (directory != null) directory.disconnect();
            }
        }

        void finish(int status, String value) {
            if (!done.compareAndSet(false, true)) return;
            pending.remove(this);
            if (timeout != null) timeout.cancel(false);
            executor.remove(this);
            connection.close();
            if (!closed) callback.reply(id, status, value);
            // Do not block Activity teardown on a platform TLS operation.
            if (!closed && status == 0 && directory != null) directory.disconnect();
        }
    }

    // Decode just one small frame. Only a fresh PNG with no metadata reaches the WebView.
    private static String thumbnail(byte[] bytes) throws IOException {
        BitmapFactory.Options opts = new BitmapFactory.Options();
        opts.inJustDecodeBounds = true;
        BitmapFactory.decodeByteArray(bytes, 0, bytes.length, opts);
        if (opts.outWidth < 1 || opts.outWidth > 1024 || opts.outHeight < 1 || opts.outHeight > 1024)
            throw new IOException();
        opts.inJustDecodeBounds = false;
        opts.inSampleSize = 1;
        while (Math.max(opts.outWidth, opts.outHeight) > 128 * opts.inSampleSize) opts.inSampleSize *= 2;
        Bitmap image = BitmapFactory.decodeByteArray(bytes, 0, bytes.length, opts);
        if (image == null) throw new IOException();
        try {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            if (!image.compress(Bitmap.CompressFormat.PNG, 100, out) || out.size() > CatalogApi.MAX_LOGO)
                throw new IOException();
            return "data:image/png;base64," + Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP);
        } finally { image.recycle(); }
    }

    void close() {
        closed = true;
        lists.shutdownNow();
        logos.shutdownNow();
        deadlines.shutdownNow();
        for (Task task : pending) task.finish(0, "");
    }
}
