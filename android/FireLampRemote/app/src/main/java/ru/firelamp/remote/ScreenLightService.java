package ru.firelamp.remote;

import android.app.Activity;
import android.app.KeyguardManager;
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
import android.graphics.PixelFormat;
import android.graphics.Point;
import android.hardware.display.DisplayManager;
import android.hardware.display.VirtualDisplay;
import android.media.Image;
import android.media.ImageReader;
import android.media.projection.MediaProjection;
import android.media.projection.MediaProjectionManager;
import android.os.Build;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.view.Display;
import android.widget.Toast;
import org.json.JSONObject;

/**
 * One explicit consent grants one capture. No frame files, audio capture, cloud or camera.
 * Android owns secure-window masking. Only DDP perimeter samples go to the selected LAN.
 */
public final class ScreenLightService extends Service implements TvStream.Listener {
    private static final String CHANNEL="screen-light", STOP="ru.firelamp.remote.END_SCREEN_LIGHT";
    private static final int NOTICE=55242;
    static final String ACTIVE="Сначала остановите текущую передачу экрана.";
    // Activity and service run in the same process. The bridge reads on another thread.
    private static volatile boolean running;
    static boolean inUse(){return running;}
    @Override public void onCreate(){super.onCreate();running=true;}
    private final Handler main=new Handler(Looper.getMainLooper());
    private final HandlerThread frames=new HandlerThread("firelamp-edges");
    private volatile ImageReader reader;
    private volatile TvStream stream;
    private MediaProjection projection;
    private VirtualDisplay display;
    private boolean registered,finished;
    private volatile boolean visible=true;
    private final MediaProjection.Callback capture=new MediaProjection.Callback(){
        @Override public void onStop(){finish(false);}
        @Override public void onCapturedContentVisibilityChanged(boolean active){visible=active;}
        @Override public void onCapturedContentResize(int w,int h){
            if(display!=null&&!finished)resize(w,h);
        }
    };
    private final BroadcastReceiver screenOff=new BroadcastReceiver(){
        @Override public void onReceive(Context c,Intent i){finish(true);}
    };
    private final DisplayManager.DisplayListener rotation=new DisplayManager.DisplayListener(){
        @Override public void onDisplayAdded(int id){}
        @Override public void onDisplayRemoved(int id){}
        @Override public void onDisplayChanged(int id){
            if(id==Display.DEFAULT_DISPLAY&&!finished&&Build.VERSION.SDK_INT<34){
                Point p=dimensions();
                resize(p.x,p.y);
            }
        }
    };
    private final Runnable deadline=()->finish(true);
    @Override public IBinder onBind(Intent intent){return null;}

    static TvStream.Config parse(String raw) throws org.json.JSONException {
        JSONObject c=new JSONObject(raw);
        int h=c.getInt("h"),v=c.getInt("v");
        int[] depth=new int[4],corners=new int[8],gain=new int[3];
        for(int i=0;i<4;i++)depth[i]=c.optInt("depth"+i,8);
        for(int i=0;i<8;i++)corners[i]=c.optInt("corner"+i,0);
        for(int i=0;i<3;i++)gain[i]=c.optInt("gain"+i,100);
        TvOptics o=new TvOptics(new int[]{h,v,c.optInt("bottom",h),c.optInt("leftSide",v)},
                depth,corners,gain,c.optInt("gap",0),c.optInt("sampling",0),c.optInt("floor",0),
                c.optInt("logo",0),c.optInt("filters",0));
        return new TvStream.Config(o,c.getInt("start"),c.getBoolean("reverse"),c.getInt("level"),
                c.getInt("smooth"),c.getInt("fps"));
    }
    @SuppressWarnings("deprecation")
    private Point dimensions(){
        Point p=new Point();
        Display d=getSystemService(DisplayManager.class).getDisplay(Display.DEFAULT_DISPLAY);
        if(d!=null)d.getRealSize(p);
        return p;
    }

    private Notification notice(){
        getSystemService(NotificationManager.class).createNotificationChannel(new NotificationChannel(
                CHANNEL,"Подсветка экрана",NotificationManager.IMPORTANCE_LOW));
        PendingIntent stop=PendingIntent.getService(this,0,new Intent(this,ScreenLightService.class)
                .setAction(STOP),PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
        int icon=getResources().getIdentifier("ic_tile","drawable",getPackageName());
        Notification.Builder b=new Notification.Builder(this,CHANNEL).setSmallIcon(icon)
                .setContentTitle("FireLamp · экран используется")
                .setContentText("Цвета краёв передаются на ленту. Коснитесь для остановки.")
                .setOngoing(true).setContentIntent(stop)
                .addAction(new Notification.Action.Builder(android.graphics.drawable.Icon.createWithResource(this,icon),
                        "Остановить",stop).build());
        if(Build.VERSION.SDK_INT>=31)b.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE);
        return b.build();
    }

    @SuppressWarnings("deprecation")
    @Override public int onStartCommand(Intent intent,int flags,int startId){
        if(intent==null||STOP.equals(intent.getAction())){finish(true);return START_NOT_STICKY;}
        if(projection!=null||finished){
            Toast.makeText(this,ACTIVE,Toast.LENGTH_SHORT).show();
            return START_NOT_STICKY;
        }
        try{
            // API 34 requires starting the typed service only after the consent result,
            // before obtaining the projection. Never reuse a consent token.
            if(Build.VERSION.SDK_INT>=29)startForeground(NOTICE,notice(),ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION);
            else startForeground(NOTICE,notice());
            Intent grant=intent.getParcelableExtra("grant");
            if(grant==null||getSystemService(KeyguardManager.class).isKeyguardLocked())throw new IllegalStateException();
            String host=LocalHttp.base(intent.getStringExtra("target")).getHost();
            TvStream.Config config=parse(intent.getStringExtra("config"));
            TvStream tv=new TvStream(host,false,this,(ip,socket)->LocalNetwork.bind(this,ip,socket));
            stream=tv;tv.configure(config);
            if(!tv.start())throw new IllegalStateException();
            projection=getSystemService(MediaProjectionManager.class).getMediaProjection(Activity.RESULT_OK,grant);
            if(projection==null)throw new IllegalStateException();
            projection.registerCallback(capture,main);
            frames.start();
            Point p=dimensions();
            resize(p.x,p.y);
            if(finished)return START_NOT_STICKY;
            IntentFilter filter=new IntentFilter(Intent.ACTION_SCREEN_OFF);
            if(Build.VERSION.SDK_INT>=33)registerReceiver(screenOff,filter,Context.RECEIVER_NOT_EXPORTED);
            else registerReceiver(screenOff,filter);
            registered=true;
            if(Build.VERSION.SDK_INT<34)getSystemService(DisplayManager.class).registerDisplayListener(rotation,main);
            main.postDelayed(deadline,2*60*60*1000L);
        }catch(Exception error){
            Toast.makeText(this,"Запуск подсветки экрана не удался",Toast.LENGTH_SHORT).show();
            finish(true);
        }
        return START_NOT_STICKY;
    }

    private void resize(int width,int height){
        if(finished||width<=0||height<=0){finish(true);return;}
        float scale=Math.min(1f,480f/Math.max(width,height));
        int w=Math.max(1,Math.round(width*scale)),h=Math.max(1,Math.round(height*scale));
        int density=Math.max(1,Math.round(getResources().getDisplayMetrics().densityDpi*scale));
        ImageReader prev=reader;
        if(prev!=null&&prev.getWidth()==w&&prev.getHeight()==h)return;
        try{
            ImageReader next=ImageReader.newInstance(w,h,PixelFormat.RGBA_8888,3);
            reader=next;
            next.setOnImageAvailableListener(this::consume,new Handler(frames.getLooper()));
            if(display==null){
                display=projection.createVirtualDisplay("FireLamp edges",w,h,density,
                        DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,next.getSurface(),null,main);
                if(display==null)throw new IllegalStateException();
            }else{
                display.setSurface(null);
                display.resize(w,h,density);
                display.setSurface(next.getSurface());
            }
        }catch(RuntimeException error){
            // Release the old surface before finish() shuts the sample queue down.
            if(prev!=null&&prev!=reader)release(prev);
            finish(true);return;
        }
        if(prev!=null)release(prev);
    }

    private void consume(ImageReader input){
        if(reader!=input)return;
        try(Image image=input.acquireLatestImage()){
            TvStream tv=stream;
            if(image==null||!visible||tv==null||reader!=input)return;
            if(getSystemService(KeyguardManager.class).isKeyguardLocked()){
                main.post(()->finish(true));return;
            }
            if(Build.VERSION.SDK_INT>=29)tv.thermal=getSystemService(PowerManager.class).getCurrentThermalStatus();
            Image.Plane plane=image.getPlanes()[0];
            tv.screen(plane.getBuffer(),image.getWidth(),image.getHeight(),plane.getRowStride(),plane.getPixelStride());
        }catch(RuntimeException invalid){if(reader==input)main.post(()->finish(true));}
    }
    private void release(ImageReader source){
        source.setOnImageAvailableListener(null,null);
        // Queue release behind any in-progress sample so its ByteBuffer stays valid.
        new Handler(frames.getLooper()).post(source::close);
    }
    @Override public void preview(int[] argb){}
    @Override public void status(String text){
        main.post(()->{if(!finished)Toast.makeText(this,text,Toast.LENGTH_SHORT).show();finish(true);});
    }

    private void finish(boolean stopProjection){
        if(finished)return;
        finished=true;
        main.removeCallbacks(deadline);
        TvStream active=stream;stream=null;
        if(active!=null)active.close();
        if(registered){
            unregisterReceiver(screenOff);
            if(Build.VERSION.SDK_INT<34)getSystemService(DisplayManager.class).unregisterDisplayListener(rotation);
        }
        if(display!=null){display.release();display=null;}
        if(reader!=null){ImageReader old=reader;reader=null;release(old);}
        if(frames.isAlive())frames.quitSafely();
        if(projection!=null){
            projection.unregisterCallback(capture);
            if(stopProjection)projection.stop();
            projection=null;
        }
        stopForeground(STOP_FOREGROUND_REMOVE);stopSelf();
    }
    @Override public void onDestroy(){finish(true);running=false;super.onDestroy();}
}
