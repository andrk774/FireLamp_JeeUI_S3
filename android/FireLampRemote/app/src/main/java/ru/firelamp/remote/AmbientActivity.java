package ru.firelamp.remote;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.ColorStateList;
import android.graphics.RectF;
import android.graphics.SurfaceTexture;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.hardware.display.DisplayManager;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.provider.Settings;
import android.view.Gravity;
import android.view.Surface;
import android.view.TextureView;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.IOException;

/** Foreground-only TV illumination. Neither frames nor camera permission are needed by the main UI. */
@SuppressWarnings("deprecation")
public final class AmbientActivity extends Activity implements TextureView.SurfaceTextureListener,
        DisplayManager.DisplayListener, TvStream.Listener {
    private static final int REQUEST_CAMERA = 22;
    private static final int NIGHT = 0xff10151c, CARD = 0xff212d39, MINT = 0xff63e6bb,
            PAPER = 0xfff2f8f9, MUTED = 0xffb8c6d2, ALERT = 0xffffb790;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final TvCamera camera = new TvCamera();
    private TvStream stream;
    private boolean demo, foreground, asked, requesting, ready, opening;
    private int session, degrees, previewWidth, previewHeight;
    private long openedAt;
    private FrameLayout stage, picture;
    private TextureView surface;
    private TvFrameView frame;
    private TextView hint, notice, heading;
    private boolean interrupted;
    private TvOptics optics;
    private boolean lockCamera;
    private long thermalCheck;
    private Button toggle, reset, retry;
    private DisplayManager displays;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        getWindow().setBackgroundDrawableResource(android.R.color.black);
        displays = (DisplayManager) getSystemService(DISPLAY_SERVICE);
        asked = state != null && state.getBoolean("asked");
        int h = 30, v = 18, corner = 0, level = 25, smooth = 60, fps = 12;
        boolean reverse = false;
        String base = getIntent().getStringExtra("base");
        demo = base == null || base.isEmpty();
        try {
            String raw = getIntent().getStringExtra("settings");
            JSONObject config = raw == null || raw.isEmpty() ? new JSONObject() : new JSONObject(raw);
            h = config.optInt("h", h);
            v = config.optInt("v", v);
            corner = config.optInt("start", corner);
            reverse = config.optBoolean("reverse", reverse);
            level = config.optInt("level", level);
            smooth = config.optInt("smooth", smooth);
            fps = config.optInt("fps", fps);
            int[] corners=new int[8],depth=new int[4],gain=new int[3];
            for(int i=0;i<8;i++)corners[i]=config.optInt("corner"+i,0);
            for(int i=0;i<4;i++)depth[i]=config.optInt("depth"+i,8);
            for(int i=0;i<3;i++)gain[i]=config.optInt("gain"+i,100);
            lockCamera=config.optBoolean("lockCamera",false);
            optics=new TvOptics(new int[]{h,v,config.optInt("bottom",h),config.optInt("leftSide",v)},
                    depth,corners,gain,config.optInt("gap",0),config.optInt("sampling",0),
                    config.optInt("floor",0),config.optInt("logo",0),config.optInt("filters",0));
            String host = demo ? "" : LocalHttp.base(base).getHost();
            stream = new TvStream(host, demo, this, (ip, socket) -> LocalNetwork.bind(this, ip, socket));
            stream.configure(new TvStream.Config(optics,corner,reverse,level,smooth,fps));
        } catch (IOException | JSONException | IllegalArgumentException invalid) {
            if (stream != null) stream.close();
            stream = null;
            h = 30; v = 18; corner = 0; reverse = false; optics=new TvOptics(h,v);
            level = 25; fps = 12;
        }
        buildLayout(h, v, corner, reverse, level, fps, state == null ? null : state.getFloatArray("crop"));
        if (stream == null) {
            heading.setText("Подсветка ТВ");
            problem("Проверьте адрес лампы и параметры ленты.", null, null);
        }
    }

    private int dp(int size) { return Math.round(getResources().getDisplayMetrics().density * size); }

    private TextView label(String text, int size, int color, boolean bold) {
        TextView view = new TextView(this);
        view.setText(text);
        view.setTextSize(size);
        view.setTextColor(color);
        view.setTypeface(Typeface.create(bold ? "sans-serif-medium" : "sans-serif", Typeface.NORMAL));
        view.setIncludeFontPadding(false);
        return view;
    }

    private void style(Button view, int color, int ink) {
        GradientDrawable shape = new GradientDrawable();
        shape.setCornerRadius(dp(15));
        shape.setColor(color);
        view.setBackground(new RippleDrawable(ColorStateList.valueOf(0x26ffffff), shape, null));
        view.setTextColor(ink);
    }

    private Button button(String text, View.OnClickListener listener) {
        Button view = new Button(this);
        view.setText(text);
        view.setTextSize(14);
        view.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        view.setAllCaps(false);
        view.setGravity(Gravity.CENTER);
        view.setMinHeight(0);
        view.setMinimumHeight(0);
        view.setMinWidth(0);
        view.setMinimumWidth(0);
        view.setPadding(dp(8), 0, dp(8), 0);
        view.setOnClickListener(listener);
        style(view, CARD, PAPER);
        return view;
    }

    private void buildLayout(int h, int v, int corner, boolean reverse, int level, int fps, float[] saved) {
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(NIGHT);
        root.setOnApplyWindowInsetsListener((view, insets) -> {
            view.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
                    insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            return insets;
        });
        stage = new FrameLayout(this);
        stage.setBackgroundColor(0xff080d12);
        stage.addOnLayoutChangeListener((view, l, t, r, b, oldL, oldT, oldR, oldB) -> resize());
        root.addView(stage, new LinearLayout.LayoutParams(-1, 0, 1f));
        picture = new FrameLayout(this);
        stage.addView(picture, new FrameLayout.LayoutParams(-1, -1, Gravity.CENTER));
        surface = new TextureView(this);
        surface.setAlpha(0f);
        surface.setSurfaceTextureListener(this);
        picture.addView(surface);
        frame = new TvFrameView(this, optics, corner, reverse, saved);
        frame.setVisibility(View.GONE);
        picture.addView(frame);
        LinearLayout center = new LinearLayout(this);
        center.setOrientation(LinearLayout.VERTICAL);
        center.setGravity(Gravity.CENTER);
        center.setPadding(dp(24), dp(4), dp(24), dp(4));
        stage.addView(center, new FrameLayout.LayoutParams(-1, -2, Gravity.CENTER));
        notice = label("Запуск камеры…", 17, PAPER, true);
        notice.setGravity(Gravity.CENTER);
        center.addView(notice);
        retry = button("", null);
        retry.setVisibility(View.GONE);
        LinearLayout.LayoutParams tryBox = new LinearLayout.LayoutParams(-2, dp(48));
        tryBox.topMargin = dp(14);
        center.addView(retry, tryBox);

        LinearLayout dock = new LinearLayout(this);
        dock.setPadding(dp(12), dp(8), dp(12), dp(8));
        dock.setGravity(Gravity.CENTER_VERTICAL);
        root.addView(dock, new LinearLayout.LayoutParams(-1, -2));
        dock.addView(button("Назад", v1 -> finish()), new LinearLayout.LayoutParams(-2, dp(48)));
        LinearLayout info = new LinearLayout(this);
        info.setOrientation(LinearLayout.VERTICAL);
        info.setPadding(dp(12), 0, dp(8), 0);
        heading = label((demo ? "Демо" : "ТВ") + "  ·  " + optics.size + " LED  ·  "
                + level + "%  ·  " + fps + " кадр/с", 14, MINT, true);
        heading.setMaxLines(1);
        heading.setEllipsize(android.text.TextUtils.TruncateAt.END);
        info.addView(heading);
        hint = label("Кадры остаются на телефоне", 12, MUTED, false);
        hint.setPadding(0, dp(3), 0, 0);
        hint.setMaxLines(2);
        hint.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        info.addView(hint);
        dock.addView(info, new LinearLayout.LayoutParams(0, -2, 1f));
        reset = button("Сброс рамки", v1 -> frame.reset());
        dock.addView(reset, new LinearLayout.LayoutParams(-2, dp(48)));
        toggle = button("Старт", v1 -> toggleStream());
        LinearLayout.LayoutParams action = new LinearLayout.LayoutParams(dp(92), dp(48));
        action.leftMargin = dp(8);
        dock.addView(toggle, action);
        setContentView(root);
        controls();
    }

    @Override public void onWindowFocusChanged(boolean focus) {
        super.onWindowFocusChanged(focus);
        if (focus) getWindow().getDecorView().setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION);
    }

    private int rotation() {
        switch (getWindowManager().getDefaultDisplay().getRotation()) {
            case Surface.ROTATION_90: return 90;
            case Surface.ROTATION_180: return 180;
            case Surface.ROTATION_270: return 270;
            default: return 0;
        }
    }

    private void resize() {
        if (previewWidth == 0 || previewHeight == 0 || stage.getWidth() == 0 || stage.getHeight() == 0) return;
        float scale = Math.min((float) stage.getWidth() / previewWidth, (float) stage.getHeight() / previewHeight);
        int w = Math.round(previewWidth * scale), h = Math.round(previewHeight * scale);
        FrameLayout.LayoutParams lp = (FrameLayout.LayoutParams) picture.getLayoutParams();
        if (lp.width != w || lp.height != h) {
            lp.width = w;
            lp.height = h;
            picture.setLayoutParams(lp);
        }
    }

    private void controls() {
        boolean active = stream != null && stream.isRunning();
        reset.setEnabled(ready);
        reset.setAlpha(ready ? 1f : .4f);
        toggle.setEnabled(ready && !demo);
        toggle.setAlpha(toggle.isEnabled() ? 1f : .44f);
        toggle.setText(active ? "Стоп" : demo ? "Демо" : "Старт");
        style(toggle, active ? ALERT : MINT, NIGHT);
    }

    private void toggleStream() {
        if (!ready || !foreground || demo || stream == null) return;
        if (stream.isRunning()) {
            stream.stop();
            hint.setText("Передача остановлена. Видны цвета с камеры.");
        } else {
            hint.setText(stream.start() ? "Передача цветов на лампу" : "Проверьте адрес лампы");
        }
        controls();
    }

    private void problem(String message, String action, View.OnClickListener callback) {
        notice.setText(message);
        notice.setVisibility(View.VISIBLE);
        retry.setText(action);
        retry.setOnClickListener(callback);
        retry.setVisibility(action == null ? View.GONE : View.VISIBLE);
        controls();
    }

    private void askCamera() {
        if (requesting || !foreground) return;
        requesting = true;
        asked = true;
        requestPermissions(new String[]{Manifest.permission.CAMERA}, REQUEST_CAMERA);
    }

    private void checkCamera() {
        if (stream == null || !foreground || requesting || ready || opening) return;
        if (checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            if (!asked) askCamera();
            else if (shouldShowRequestPermissionRationale(Manifest.permission.CAMERA))
                problem("Для выбора цветов по краям ТВ нужен доступ к камере.", "Разрешить", v -> askCamera());
            else problem("Камера отключена для приложения.", "Открыть настройки", v ->
                    startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName()))));
            return;
        }
        if (!surface.isAvailable()) return;
        SurfaceTexture output = surface.getSurfaceTexture();
        if (output == null) return;
        opening = true;
        openedAt = SystemClock.elapsedRealtime();
        degrees = rotation();
        problem("Запуск камеры…", null, null);
        int token = ++session;
        camera.open(output, degrees, lockCamera, new TvCamera.Listener() {
            @Override public void frame(byte[] nv21, int width, int height, int angle) {
                RectF rect = frame.bounds();
                if(android.os.Build.VERSION.SDK_INT>=29 && android.os.SystemClock.elapsedRealtime()>thermalCheck){
                    thermalCheck=android.os.SystemClock.elapsedRealtime()+5000;
                    android.os.PowerManager power=getSystemService(android.os.PowerManager.class);
                    if(power!=null)stream.thermal=power.getCurrentThermalStatus();
                }
                stream.preview(nv21, width, height, angle, rect.left, rect.top, rect.right, rect.bottom);
            }
            @Override public void firstFrame(int width, int height) {
                main.post(() -> {
                    if (!foreground || token != session) return;
                    opening = false;
                    ready = true;
                    previewWidth = width;
                    previewHeight = height;
                    resize();
                    surface.setAlpha(1f);
                    notice.setVisibility(View.GONE);
                    frame.setVisibility(View.VISIBLE);
                    hint.setText(demo ? "Без отправки. Совместите рамку с краями ТВ." :
                            interrupted ? "В фоне передача прервана. Нажмите «Старт»." :
                            "Потяните за углы рамки. Точка показывает начало ленты.");
                    interrupted=false;
                    controls();
                });
            }
            @Override public void unavailable(String message) {
                main.post(() -> { if (foreground && token == session) failed(message); });
            }
        });
        main.postDelayed(watchdog, 1000);
    }

    private final Runnable watchdog = new Runnable() {
        @Override public void run() {
            if (!foreground || (!opening && !ready)) return;
            long age = SystemClock.elapsedRealtime() - (ready ? camera.lastFrameTime() : openedAt);
            if (age > (ready ? 4000 : 12000)) failed("Камера не передаёт изображение");
            else main.postDelayed(this, 1000);
        }
    };

    private void failed(String reason) {
        stopPreview();
        problem(reason, "Повторить", v -> checkCamera());
    }

    private void stopPreview() {
        ++session;
        ready = false;
        opening = false;
        main.removeCallbacks(watchdog);
        if (stream != null && stream.isRunning()) stream.stop();
        camera.stop();
        surface.setAlpha(0f);
        frame.showColors(null);
        frame.setVisibility(View.GONE);
        hint.setText("Передача выключена");
        controls();
    }

    @Override public void preview(int[] argb) {
        main.post(() -> { if (foreground && ready) frame.showColors(argb); });
    }

    @Override public void status(String message) {
        main.post(() -> {
            if (!foreground || !ready) return;
            hint.setText(message);
            controls();
        });
    }

    @Override public void onRequestPermissionsResult(int request, String[] permissions, int[] grants) {
        super.onRequestPermissionsResult(request, permissions, grants);
        if (request == REQUEST_CAMERA) {
            requesting = false;
            checkCamera();
        }
    }

    @Override protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        RectF r = frame.bounds();
        out.putFloatArray("crop", new float[]{r.left, r.top, r.right, r.bottom});
        out.putBoolean("asked", asked);
    }

    @Override protected void onResume() {
        super.onResume();
        foreground = true;
        displays.registerDisplayListener(this, main);
        checkCamera();
    }

    @Override protected void onPause() {
        interrupted=stream!=null && stream.isRunning();
        foreground = false;
        displays.unregisterDisplayListener(this);
        stopPreview();
        super.onPause();
    }

    @Override protected void onDestroy() {
        main.removeCallbacksAndMessages(null);
        camera.close(() -> { if (stream != null) stream.close(); });
        super.onDestroy();
    }

    @Override public void onDisplayAdded(int id) {}
    @Override public void onDisplayRemoved(int id) {}
    @Override public void onDisplayChanged(int id) {
        if ((opening || ready) && degrees != rotation()) {
            stopPreview();
            checkCamera();
        }
    }

    @Override public void onSurfaceTextureAvailable(SurfaceTexture texture, int w, int h) { checkCamera(); }
    @Override public void onSurfaceTextureSizeChanged(SurfaceTexture texture, int w, int h) {}
    @Override public void onSurfaceTextureUpdated(SurfaceTexture texture) {}
    @Override public boolean onSurfaceTextureDestroyed(SurfaceTexture texture) {
        stopPreview();
        camera.disposeTexture(texture);
        return false;
    }
}
