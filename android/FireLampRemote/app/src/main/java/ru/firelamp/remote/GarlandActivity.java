package ru.firelamp.remote;

import android.app.Activity;
import android.content.res.ColorStateList;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.os.Bundle;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import java.io.IOException;

/** Foreground preview. Sending always requires a new explicit press after pause. */
@SuppressWarnings("deprecation")
public final class GarlandActivity extends Activity {
    private static final int NIGHT=0xff10151c, CARD=0xff212d39, MINT=0xff63e6bb,
            PAPER=0xfff2f8f9, MUTED=0xffb8c6d2, ALERT=0xffffb790;
    private static final String[] MODES={"Северное сияние","Огоньки","Снег","Радуга"};
    private GarlandStream.Config config;
    private GarlandStream stream;
    private Matrix matrix;
    private TextView status;
    private boolean interrupted;
    private Button toggle;

    private static int integer(JSONObject obj,String key) throws JSONException {
        Object n=obj.get(key);
        if (!(n instanceof Integer))throw new IllegalArgumentException();
        return (int)n;
    }

    private static GarlandStream.Config parse(String raw) throws IOException, JSONException {
        if (raw==null || raw.length()>16384)throw new IllegalArgumentException();
        JSONObject obj=new JSONObject(raw);
        JSONArray hosts=obj.getJSONArray("bases");
        if (hosts.length()>4)throw new IllegalArgumentException();
        String[] bases=new String[hosts.length()];
        for(int i=0;i<bases.length;i++) bases[i]=hosts.getString(i);
        if (!(obj.get("clock") instanceof Boolean) || !(obj.get("snake") instanceof Boolean))
            throw new IllegalArgumentException();
        return new GarlandStream.Config(bases,integer(obj,"w"),integer(obj,"h"),
                integer(obj,"mode"),integer(obj,"level"),obj.getBoolean("clock"),
                obj.optString("temp",""),obj.getBoolean("snake"));
    }

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().setBackgroundDrawableResource(android.R.color.black);
        try { config=parse(getIntent().getStringExtra("settings")); }
        catch (IOException | JSONException | IllegalArgumentException invalid) { config=null; }
        LinearLayout root=new LinearLayout(this);
        root.setBackgroundColor(NIGHT);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setOnApplyWindowInsetsListener((v,i)->{
            v.setPadding(i.getSystemWindowInsetLeft(),i.getSystemWindowInsetTop(),
                    i.getSystemWindowInsetRight(),i.getSystemWindowInsetBottom());
            return i;
        });
        LinearLayout header=row();
        header.addView(label(config==null?"Гирлянда":MODES[config.mode],17,PAPER),
                new LinearLayout.LayoutParams(0,-2,1));
        if(config!=null) {
            String count=config.demo()?"Демо":config.panels()==1?"1 окно":config.panels()+" окна";
            header.addView(label(count+"   ·   "+config.w+" × "+config.h+"   ·   "+config.level+"%",13,MINT));
        }
        root.addView(header);
        matrix=new Matrix();
        root.addView(matrix,new LinearLayout.LayoutParams(-1,0,1));
        LinearLayout dock=row();
        Button back=button("Назад");
        back.setOnClickListener(v->{release(); finish();});
        dock.addView(back,new LinearLayout.LayoutParams(dp(82),dp(48)));
        status=label("",13,MUTED);
        status.setMaxLines(2);
        status.setPadding(dp(14),0,dp(12),0);
        status.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        dock.addView(status,new LinearLayout.LayoutParams(0,-2,1));
        toggle=button("Старт");
        toggle.setOnClickListener(v->{
            if(stream==null)return;
            if(stream.active())stream.stop();
            else stream.start();
            controls(false);
        });
        if(config!=null && !config.demo())dock.addView(toggle,new LinearLayout.LayoutParams(dp(96),dp(48)));
        root.addView(dock);
        setContentView(root);
        controls(false);
    }

    private int dp(int n) { return Math.round(n*getResources().getDisplayMetrics().density); }

    private LinearLayout row() {
        LinearLayout layout=new LinearLayout(this);
        layout.setGravity(Gravity.CENTER_VERTICAL);
        layout.setPadding(dp(14),dp(10),dp(14),dp(10));
        return layout;
    }

    private TextView label(String text,int size,int color) {
        TextView v=new TextView(this);
        v.setText(text);
        v.setTextColor(color);
        v.setTextSize(size);
        v.setTypeface(Typeface.create("sans-serif-medium",Typeface.NORMAL));
        v.setMaxLines(1);
        v.setEllipsize(TextUtils.TruncateAt.END);
        return v;
    }

    private Button button(String text) {
        Button b=new Button(this);
        b.setText(text);
        b.setAllCaps(false);
        b.setTextSize(14);
        b.setPadding(dp(6),0,dp(6),0);
        style(b,CARD,PAPER);
        return b;
    }

    private void style(Button button,int color,int ink) {
        GradientDrawable shape=new GradientDrawable();
        shape.setColor(color);
        shape.setCornerRadius(dp(15));
        button.setBackground(new RippleDrawable(ColorStateList.valueOf(0x26ffffff),shape,null));
        button.setTextColor(ink);
    }

    private void controls(boolean failed) {
        boolean active=stream!=null && stream.active();
        if(active)getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        toggle.setText(active?"Стоп":"Старт");
        style(toggle,active?ALERT:MINT,NIGHT);
        status.setTextColor(failed || config==null?ALERT:active?MINT:MUTED);
        if(config==null)status.setText("Проверьте адреса и размеры матриц.");
        else if(failed)status.setText("Передача остановлена. Проверьте локальную сеть.");
        else {
            String hint=config.demo()?"Предпросмотр без отправки в сеть":
                    active?"Отправка DDP  ·  12 кадр/с":"Предпросмотр  ·  Передача выключена";
            if(config.clock && config.h<5)hint+="  ·  Для часов нужно 5 строк";
            status.setText(hint);
        }
    }

    @Override protected void onResume() {
        super.onResume();
        if(config==null)return;
        stream=new GarlandStream(config,(ip,socket)->LocalNetwork.bind(this,ip,socket),
                new GarlandStream.Listener(){
                    public void preview(byte[][] rgb) { matrix.update(rgb); }
                    public void failed() {
                        runOnUiThread(()->{if(stream!=null && !stream.active())controls(true);});
                    }
                });
        controls(false);
        if(interrupted){
            status.setText("В фоне передача прервана. Нажмите «Старт».");
            interrupted=false;
        }
        stream.preview();
    }

    private void release() {
        if(stream!=null)stream.close();
        stream=null;
        getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    }

    @Override protected void onPause() {
        interrupted=stream!=null && stream.active();
        release();
        super.onPause();
    }
    @Override protected void onDestroy() { release(); super.onDestroy(); }

    private final class Matrix extends View {
        private final Paint pen=new Paint(Paint.ANTI_ALIAS_FLAG);
        private volatile byte[][] latest;

        Matrix() {
            super(GarlandActivity.this);
            setBackgroundColor(0xff080d12);
            setContentDescription("Предпросмотр окон гирлянды");
        }

        void update(byte[][] frame) {
            latest=frame;
            postInvalidateOnAnimation();
        }

        @Override protected void onDraw(Canvas canvas) {
            byte[][] rgb=latest;
            if(rgb==null || config==null)return;
            int w=config.w,h=config.h,n=rgb.length;
            int gap=dp(12);
            float step=Math.min((getWidth()-gap*(n+1f))/(n*w),(getHeight()-gap*2f)/h);
            if(step<=0)return;
            float x0=(getWidth()-step*w*n-gap*(n-1))/2, y0=(getHeight()-step*h)/2;
            float radius=step*.354f;
            float gain=100f/config.level;
            for(int panel=0;panel<n;panel++) {
                float left=x0+panel*(step*w+gap);
                byte[] colors=rgb[panel];
                pen.setColor(0xff14202c);
                canvas.drawRoundRect(left-dp(3),y0-dp(3),left+w*step+dp(3),y0+h*step+dp(3),
                        dp(6),dp(6),pen);
                for(int y=0;y<h;y++)for(int x=0;x<w;x++) {
                    int col=config.snake && y%2!=0?w-1-x:x;
                    int index=3*(y*w+col);
                    int color=0;
                    for(int j=0;j<3;j++) {
                        int channel=Math.min(255,Math.round((colors[index+j]&255)*gain));
                        color=(color<<8)|channel;
                    }
                    float cx=left+(x+.5f)*step,cy=y0+(y+.5f)*step;
                    if(radius>1.5f) {
                        pen.setColor(0x24000000|color);
                        canvas.drawCircle(cx,cy,radius*1.55f,pen);
                    }
                    pen.setColor(color==0?0xff283748:0xff000000|color);
                    canvas.drawCircle(cx,cy,Math.max(.65f,radius),pen);
                }
            }
        }
    }
}
