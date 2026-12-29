package ru.firelamp.remote;

import android.graphics.ImageFormat;
import android.graphics.SurfaceTexture;
import android.hardware.Camera;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.SystemClock;

import java.io.IOException;
import java.util.List;

/** All camera calls and callback buffers live on a single worker looper. */
@SuppressWarnings("deprecation")
final class TvCamera {
    interface Listener {
        void frame(byte[] nv21, int width, int height, int clockwise);
        void firstFrame(int width, int height);
        void unavailable(String message);
    }

    private final HandlerThread thread = new HandlerThread("FireLamp camera");
    private final Handler worker;
    private volatile int generation;
    private volatile long lastFrame;
    private Camera current;

    TvCamera() {
        thread.start();
        worker = new Handler(thread.getLooper());
    }

    long lastFrameTime() { return lastFrame; }

    private static Camera.Size select(List<Camera.Size> sizes) throws IOException {
        Camera.Size best = null;
        double bestScore = Double.MAX_VALUE;
        // Avoid decoding multi-megapixel previews for a narrow strip of samples.
        if (sizes != null) for (Camera.Size s : sizes) {
            if (s.width < 160 || s.height < 120 || (s.width & 1) != 0 || (s.height & 1) != 0
                    || (long) s.width * s.height > 1920 * 1080) continue;
            double score = Math.abs(Math.log((double) s.width * s.height / (640 * 360)))
                    + 3 * Math.abs((double) s.width / s.height - 16.0 / 9);
            if (score < bestScore) { best = s; bestScore = score; }
        }
        if (best == null) throw new IOException();
        return best;
    }

    void open(SurfaceTexture output, int displayDegrees, boolean lock, Listener listener) {
        final int ticket = ++generation;
        worker.post(() -> {
            release();
            lastFrame = 0;
            if (ticket != generation) return;
            try {
                Camera.CameraInfo info = new Camera.CameraInfo();
                int id = -1;
                for (int i = 0; i < Camera.getNumberOfCameras(); i++) {
                    Camera.getCameraInfo(i, info);
                    if (info.facing == Camera.CameraInfo.CAMERA_FACING_BACK) { id = i; break; }
                }
                if (id == -1) {
                    listener.unavailable("Задняя камера не найдена");
                    return;
                }
                int angle = (info.orientation - displayDegrees + 360) % 360;
                Camera camera = current = Camera.open(id);
                if (ticket != generation) { release(); return; }
                Camera.Parameters params = camera.getParameters();
                Camera.Size size = select(params.getSupportedPreviewSizes());
                params.setPreviewSize(size.width, size.height);
                params.setPreviewFormat(ImageFormat.NV21);
                List<String> focus = params.getSupportedFocusModes();
                if (focus != null && focus.contains(Camera.Parameters.FOCUS_MODE_CONTINUOUS_VIDEO))
                    params.setFocusMode(Camera.Parameters.FOCUS_MODE_CONTINUOUS_VIDEO);
                camera.setParameters(params);
                Camera.Parameters actual = camera.getParameters();
                int width = actual.getPreviewSize().width, height = actual.getPreviewSize().height;
                if (actual.getPreviewFormat() != ImageFormat.NV21 ||
                        width != size.width || height != size.height) throw new IOException();
                camera.setDisplayOrientation(angle);
                camera.setPreviewTexture(output);
                camera.setErrorCallback((err, source) -> {
                    if (source == current && ticket == generation) {
                        release();
                        listener.unavailable("Потеряна связь с камерой");
                    }
                });
                camera.setPreviewCallbackWithBuffer((bytes, source) -> {
                    if (ticket != generation || source != current) return;
                    try {
                        if (bytes == null || bytes.length < width * height * 3 / 2)
                            throw new IllegalStateException();
                        listener.frame(bytes, width, height, angle);
                        boolean first = lastFrame == 0;
                        lastFrame = SystemClock.elapsedRealtime();
                        if (first) listener.firstFrame(angle % 180 == 0 ? width : height,
                                                       angle % 180 == 0 ? height : width);
                        if (ticket == generation) source.addCallbackBuffer(bytes);
                    } catch (RuntimeException invalid) {
                        release();
                        if (ticket == generation) listener.unavailable("Не удалось обработать кадр");
                    }
                });
                for (int i = 0; i < 3; i++) camera.addCallbackBuffer(new byte[width * height * 3 / 2]);
                if (ticket == generation) {
                    camera.startPreview();
                    if(lock)worker.postDelayed(()->{
                        if(ticket!=generation || current==null)return;
                        try {
                            Camera.Parameters frozen=current.getParameters();
                            if(frozen.isAutoExposureLockSupported())frozen.setAutoExposureLock(true);
                            if(frozen.isAutoWhiteBalanceLockSupported())frozen.setAutoWhiteBalanceLock(true);
                            current.setParameters(frozen);
                        } catch(RuntimeException unsupported) { /* Keep automatic exposure. */ }
                    },2500);
                }
                else release();
            } catch (IOException | RuntimeException failure) {
                release();
                if (ticket == generation)
                    listener.unavailable("Камера недоступна. Проверьте разрешение и другие приложения.");
            }
        });
    }

    private void release() {
        Camera c = current;
        current = null;
        if (c == null) return;
        try { c.setPreviewCallbackWithBuffer(null); } catch (RuntimeException ignored) {}
        try { c.stopPreview(); } catch (RuntimeException ignored) {}
        try { c.release(); } catch (RuntimeException ignored) {}
    }

    void stop() {
        ++generation;
        worker.post(this::release);
    }

    void disposeTexture(SurfaceTexture texture) {
        if (!worker.post(texture::release)) texture.release();
    }

    void close(Runnable after) {
        ++generation;
        worker.post(() -> { release(); after.run(); });
        thread.quitSafely();
    }
}
