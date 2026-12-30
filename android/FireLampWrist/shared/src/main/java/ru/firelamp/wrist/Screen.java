package ru.firelamp.wrist;

import android.app.Activity;
import android.graphics.Insets;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

/** Shared native controls. No WebView or remote assets. */
final class Screen {
    static final int INK=0xfff0f7fa, SOFT=0xffb7c9d4, MINT=0xff69e4c4, PANEL=0xff1d3443;
    final Activity context;
    final boolean watch;
    final LinearLayout column;

    Screen(Activity activity, boolean watch) {
        context = activity;
        this.watch = watch;
        ScrollView root = new ScrollView(activity);
        root.setFillViewport(true);
        column = new LinearLayout(activity);
        column.setOrientation(LinearLayout.VERTICAL);
        column.setGravity(watch ? Gravity.CENTER : Gravity.START);
        int side = dp(watch ? 16 : 22), vertical = dp(watch ? 28 : 20);
        column.setPadding(side, vertical, side, vertical);
        root.addView(column, -1, -2);
        if (Build.VERSION.SDK_INT >= 30) {
            root.setOnApplyWindowInsetsListener((v, insets) -> {
                Insets safe = insets.getInsets(WindowInsets.Type.systemBars()
                        | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                v.setPadding(safe.left, safe.top, safe.right, safe.bottom);
                return insets;
            });
        } else {
            root.setFitsSystemWindows(true);
        }
        activity.setContentView(root);
    }

    int dp(int size) { return Math.round(size*context.getResources().getDisplayMetrics().density); }

    <T extends View> T add(T view, int top) {
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(-1,-2);
        p.topMargin = dp(top);
        column.addView(view,p);
        return view;
    }

    TextView text(String value, int size, int color, int top, boolean bold) {
        TextView v = new TextView(context);
        v.setText(value);
        v.setTextSize(size);
        v.setTextColor(color);
        v.setGravity(watch ? Gravity.CENTER : Gravity.START);
        if (bold) v.setTypeface(Typeface.DEFAULT_BOLD);
        return add(v,top);
    }

    Button button(String value, boolean primary, int top) {
        Button b = new Button(context);
        b.setAllCaps(false);
        b.setText(value);
        b.setTextSize(watch ? 14 : 16);
        b.setTypeface(Typeface.DEFAULT_BOLD);
        b.setTextColor(primary ? 0xff0a2826 : INK);
        b.setMinimumHeight(dp(48));
        b.setPadding(dp(8),dp(6),dp(8),dp(6));
        b.setFilterTouchesWhenObscured(true);
        b.setBackground(background(primary ? MINT : PANEL));
        return add(b,top);
    }

    GradientDrawable background(int color) {
        GradientDrawable drawable = new GradientDrawable();
        drawable.setColor(color);
        drawable.setCornerRadius(dp(watch ? 28 : 14));
        return drawable;
    }
}
