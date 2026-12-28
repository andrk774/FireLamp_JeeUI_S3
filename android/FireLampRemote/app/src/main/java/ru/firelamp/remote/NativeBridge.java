package ru.firelamp.remote;

import android.content.Context;
import android.content.Intent;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import java.io.IOException;
import java.util.Set;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.ScheduledThreadPoolExecutor;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import org.json.JSONObject;

public final class NativeBridge {
    private final WebView view;
    private final SecretStore secrets;
    private final Context app;
    private final Set<Job> jobs=ConcurrentHashMap.newKeySet();
    private final ThreadPoolExecutor workers=new ThreadPoolExecutor(4,4,15,TimeUnit.SECONDS,
            new ArrayBlockingQueue<>(24));
    private final ScheduledThreadPoolExecutor deadlines=new ScheduledThreadPoolExecutor(1);
    private final CatalogBridge directory = new CatalogBridge(this::catalogReply);
    private volatile boolean closed;
    private volatile boolean windowFocused;

    NativeBridge(WebView view) {
        this.view=view;
        // JavascriptInterface is called off the main thread. Never read a View there.
        windowFocused=view.hasWindowFocus();
        view.getViewTreeObserver().addOnWindowFocusChangeListener(focused -> windowFocused=focused);
        app=view.getContext().getApplicationContext();
        secrets=new SecretStore(app);
        workers.allowCoreThreadTimeOut(true);
        deadlines.setRemoveOnCancelPolicy(true);
    }

    @JavascriptInterface public int phoneCharge() {
        android.os.BatteryManager bm=app.getSystemService(android.os.BatteryManager.class);
        int pct=bm==null?-1:bm.getIntProperty(android.os.BatteryManager.BATTERY_PROPERTY_CAPACITY);
        return pct>=0 && pct<=100 ? pct : -1;
    }

    @JavascriptInterface public boolean alertAccess() {
        return !closed && PocketAlerts.connected;
    }

    @JavascriptInterface public long alertTime() {
        return !closed && windowFocused ? PocketAlerts.event : 0;
    }

    @JavascriptInterface public void openAlerts() {
        if (closed || !windowFocused) return;
        view.post(()->{
            try {
                view.getContext().startActivity(new Intent(android.provider.Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS));
            } catch (android.content.ActivityNotFoundException ignored) { }
        });
    }

    @JavascriptInterface public boolean saveSecret(String key, String value) {
        try { return !closed && secrets.save(key,value); }
        catch(Exception ignored){return false;}
    }

    @JavascriptInterface public boolean hasSecret(String key) {
        try { return !closed && secrets.read(key)!=null; }
        catch(Exception ignored){return false;}
    }

    @JavascriptInterface public boolean deleteSecret(String key) {
        try { return !closed && secrets.delete(key); }
        catch(Exception ignored){return false;}
    }

    @JavascriptInterface public void openAmbient(String base, String settings) {
        if (closed || base==null || settings==null || settings.length()>16384) return;
        try {
            if (!base.isEmpty()) LocalHttp.base(base);
        } catch (IOException invalidAddress) { return; }
        view.post(()->{
            if(closed || !view.hasWindowFocus()) return;
            Context context=view.getContext();
            context.startActivity(new Intent().setClassName(context,"ru.firelamp.remote.AmbientActivity")
                    .putExtra("base", base).putExtra("settings", settings));
        });
    }

    @JavascriptInterface public void openGarland(String settings) {
        if (closed || settings==null || settings.length()>16384) return;
        view.post(()->{
            if(closed || !view.hasWindowFocus()) return;
            Context context=view.getContext();
            context.startActivity(new Intent(context,GarlandActivity.class).putExtra("settings",settings));
        });
    }

    private static String quote(String s) {
        return JSONObject.quote(s).replace("\u2028","\\u2028").replace("\u2029","\\u2029");
    }

    private void reply(String id,int status,String text) {
        if(closed) return;
        String js="if(typeof window.nativeResult==='function')window.nativeResult("+
                quote(id)+","+status+","+quote(text)+")";
        view.post(()->{if(!closed)view.evaluateJavascript(js,null);});
    }

    private final class Job implements Runnable {
        final String id,method,url,body,key;
        final LocalHttp http=new LocalHttp();
        final AtomicBoolean finished=new AtomicBoolean();
        volatile ScheduledFuture<?> timeout;

        Job(String id, String method, String url, String body, String key) {
            this.id=id;this.method=method;this.url=url;this.body=body;this.key=key;
        }

        void finish(int code,String message) {
            if(finished.compareAndSet(false,true)){
                jobs.remove(this);
                if(timeout!=null)timeout.cancel(false);
                reply(id,code,message);
            }
        }

        void cancel() {
            finish(0,"Время ожидания истекло");
            workers.remove(this);
            http.cancel();
        }

        @Override public void run() {
            if(closed || finished.get())return;
            try {
                String secret=(key==null||key.isEmpty()) ? null : secrets.read(key);
                LocalHttp.Reply result=http.request(endpoint->LocalNetwork.open(app,endpoint),method,url,body,secret);
                finish(result.status,result.text);
            } catch(Exception ignored) {
                // Exception messages can include URLs with device tokens.
                finish(0,"Нет подключения к устройству в локальной сети");
            }
        }
    }

    @JavascriptInterface public String radio(String command) {
        if (closed) return "{}";
        return RadioService.command(app, command, windowFocused);
    }

    @JavascriptInterface public void catalog(String id, String url) {
        if (!closed) directory.request(id, url, false);
    }

    @JavascriptInterface public void catalogLogo(String id, String url) {
        if (!closed) directory.request(id, url, true);
    }

    private void catalogReply(String id, int status, String text) {
        if (closed) return;
        String js = "if(typeof window.radioCatalogResult==='function')window.radioCatalogResult(" +
                quote(id) + "," + status + "," + quote(text) + ")";
        view.post(() -> { if (!closed) view.evaluateJavascript(js, null); });
    }

    @JavascriptInterface public void request(String id,String method,String url,String body,String secretKey) {
        if(closed || id==null || id.length()>256)return;
        Job job=new Job(id,method,url,body,secretKey);
        jobs.add(job);
        try {
            job.timeout=deadlines.schedule(job::cancel,10,TimeUnit.SECONDS);
            workers.execute(job);
        } catch(RejectedExecutionException ignored) {
            job.finish(0,"Слишком много одновременных запросов");
        }
    }

    void close(){
        closed=true;
        directory.close();
        workers.shutdownNow();
        deadlines.shutdownNow();
        for(Job job:jobs)job.cancel();
        jobs.clear();
    }
}
