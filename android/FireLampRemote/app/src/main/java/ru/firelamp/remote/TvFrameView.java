package ru.firelamp.remote;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.view.MotionEvent;
import android.view.View;

/** Drawn in the same display coordinates as the rotated camera preview. */
final class TvFrameView extends View {
    private static final int MINT = 0xff63e6bb;
    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Path shade = new Path();
    private final float dp;
    private final int start;
    private final TvOptics optics;
    private final boolean reverse;
    // Publish complete snapshots to the camera thread. Never mutate a published RectF.
    private volatile RectF region;
    private int[] colors;
    private int drag;
    private RectF initial;
    private float x0, y0;
    private static final int LEFT = 1, RIGHT = 2, TOP = 4, BOTTOM = 8, MOVE = 16;

    TvFrameView(Context context, TvOptics optics, int start, boolean reverse, float[] saved) {
        super(context);
        this.optics=optics;
        this.start = start;
        this.reverse = reverse;
        dp = getResources().getDisplayMetrics().density;
        region = saved != null && saved.length == 4
                ? new RectF(saved[0], saved[1], saved[2], saved[3]) : defaults();
        setContentDescription("Рамка экрана телевизора. Потяните сторону или угол для настройки.");
    }

    private static RectF defaults() { return new RectF(.1f, .1f, .9f, .9f); }
    RectF bounds() { return region; }
    void reset() { region = defaults(); invalidate(); }

    void showColors(int[] argb) {
        colors = argb != null && argb.length == optics.size ? argb : null;
        invalidate();
    }

    private static float clamp(float val, float lo, float hi) {
        return Math.max(lo, Math.min(val, hi));
    }

    @Override public boolean onTouchEvent(MotionEvent event) {
        if (!isEnabled() || getWidth() == 0 || getHeight() == 0) return false;
        float x = event.getX() / getWidth(), y = event.getY() / getHeight();
        switch (event.getActionMasked()) {
            case MotionEvent.ACTION_DOWN:
                initial = region;
                x0 = x;
                y0 = y;
                float rx = Math.min(initial.width() * .42f, 28 * dp / getWidth());
                float ry = Math.min(initial.height() * .42f, 28 * dp / getHeight());
                drag = Math.abs(x - initial.left) <= rx ? LEFT :
                        Math.abs(x - initial.right) <= rx ? RIGHT : 0;
                drag |= Math.abs(y - initial.top) <= ry ? TOP :
                        Math.abs(y - initial.bottom) <= ry ? BOTTOM : 0;
                if (drag == 0 && initial.contains(x, y)) drag = MOVE;
                if (drag != 0) getParent().requestDisallowInterceptTouchEvent(true);
                return drag != 0;
            case MotionEvent.ACTION_MOVE:
                if (drag == 0) return false;
                RectF r = new RectF(initial);
                float dx = x - x0, dy = y - y0;
                float mx = Math.min(.07f, 9 * dp / getWidth());
                float my = Math.min(.07f, 9 * dp / getHeight());
                if (drag == MOVE) {
                    r.offset(clamp(dx, mx - r.left, 1 - mx - r.right),
                             clamp(dy, my - r.top, 1 - my - r.bottom));
                } else {
                    if ((drag & LEFT) != 0) r.left = clamp(r.left + dx, mx, r.right - .16f);
                    if ((drag & RIGHT) != 0) r.right = clamp(r.right + dx, r.left + .16f, 1 - mx);
                    if ((drag & TOP) != 0) r.top = clamp(r.top + dy, my, r.bottom - .16f);
                    if ((drag & BOTTOM) != 0) r.bottom = clamp(r.bottom + dy, r.top + .16f, 1 - my);
                }
                region = r;
                invalidate();
                return true;
            case MotionEvent.ACTION_UP:
            case MotionEvent.ACTION_CANCEL:
            case MotionEvent.ACTION_POINTER_DOWN:
                if (event.getActionMasked() == MotionEvent.ACTION_UP) performClick();
                drag = 0;
                getParent().requestDisallowInterceptTouchEvent(false);
                return true;
            default: return true;
        }
    }

    @Override public boolean performClick() { super.performClick(); return true; }

    @Override protected void onDraw(Canvas c) {
        super.onDraw(c);
        RectF r = region;
        float l = r.left * getWidth(), t = r.top * getHeight();
        float w = r.width() * getWidth(), h = r.height() * getHeight();
        shade.reset();
        shade.setFillType(Path.FillType.EVEN_ODD);
        shade.addRect(0, 0, getWidth(), getHeight(), Path.Direction.CW);
        shade.addRect(l, t, l + w, t + h, Path.Direction.CW);
        paint.setStyle(Paint.Style.FILL);
        paint.setColor(0xa805090e);
        c.drawPath(shade, paint);
        paint.setStyle(Paint.Style.STROKE);
        paint.setColor(0xb0ffffff);
        paint.setStrokeWidth(dp);
        c.drawRect(l, t, l + w, t + h, paint);
        int index = 0;
        for (int side = 0; side < 4; side++) {
            float x = side == 1 || side == 2 ? l + w : l;
            float y = side >= 2 ? t + h : t;
            c.save();
            c.translate(x, y);
            c.rotate(90f * side);
            int n = optics.count[side];
            float spacing = ((side & 1) == 0 ? w : h) / Math.max(1,n);
            paint.setStrokeCap(Paint.Cap.BUTT);
            paint.setStrokeWidth(5 * dp);
            for (int i = 0; i < n; i++) {
                // TvStream reports physical edges clockwise from top left, independent of wiring.
                paint.setColor(colors == null ? 0xff455058 : colors[index]);
                c.drawLine(optics.edge(side,(i+.05f)/n)*n*spacing, -5 * dp,
                           optics.edge(side,(i+.95f)/n)*n*spacing, -5 * dp, paint);
                index++;
            }
            paint.setStrokeWidth(3 * dp);
            paint.setStrokeCap(Paint.Cap.ROUND);
            paint.setColor(Color.WHITE);
            float handle = Math.min(14 * dp, Math.min(w, h) * .22f);
            c.drawLine(0, 0, handle, 0, paint);
            c.drawLine(0, 0, 0, handle, paint);
            if (side == start) {
                // Mark the selected corner and the first run of LEDs.
                if (reverse) c.rotate(90);
                paint.setStyle(Paint.Style.FILL);
                paint.setColor(0xff0a1419);
                c.drawCircle(0, 0, 8 * dp, paint);
                paint.setColor(MINT);
                c.drawCircle(0, 0, 5 * dp, paint);
                paint.setStyle(Paint.Style.STROKE);
                paint.setStrokeWidth(2.5f * dp);
                float a = Math.min(24 * dp, (reverse ? ((side & 1) == 0 ? h : w)
                        : ((side & 1) == 0 ? w : h)) * .42f);
                c.drawLine(0, 0, a, 0, paint);
                c.drawLine(a, 0, a - 4 * dp, 4 * dp, paint);
                c.drawLine(a, 0, a - 4 * dp, -4 * dp, paint);
            }
            c.restore();
        }
    }
}
