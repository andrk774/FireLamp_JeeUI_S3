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

    // Only the public GeoNames table is readable. Asset paths never come from JS.
    @JavascriptInterface public String cityRows(int offset, int size) {
        if (closed || offset < 0 || size < 1 || size > 262144) return "";
        try (android.content.res.AssetFileDescriptor fd = app.getAssets().openFd("cities.dat")) {
            if (offset > fd.getLength() - size) return "";
            try (java.io.InputStream input = fd.createInputStream()) {
                for (long remaining = offset; remaining > 0;) {
                    long skipped = input.skip(remaining);
                    if (skipped <= 0) return "";
                    remaining -= skipped;
                }
                byte[] block = new byte[size];
                new java.io.DataInputStream(input).readFully(block);
                return new String(block, java.nio.charset.StandardCharsets.UTF_8);
            }
        } catch (IOException error) { return ""; }
    }

    @JavascriptInterface public String pastedAddress() {
        if (closed || !windowFocused) return "";
        try {
            android.content.ClipboardManager manager=app.getSystemService(android.content.ClipboardManager.class);
            android.content.ClipData clip=manager==null ? null : manager.getPrimaryClip();
            return clip==null || clip.getItemCount()==0 ? "" : LocalHttp.copiedAddress(clip.getItemAt(0).getText());
        } catch (SecurityException denied) { return ""; }
    }

    @JavascriptInterface public int toastDuration() {
        if (android.os.Build.VERSION.SDK_INT>=29) {
            android.view.accessibility.AccessibilityManager manager=
                    app.getSystemService(android.view.accessibility.AccessibilityManager.class);
            if (manager!=null)
                return manager.getRecommendedTimeoutMillis(3500,
                        android.view.accessibility.AccessibilityManager.FLAG_CONTENT_TEXT);
        }
        return 3500;
    }

    volatile boolean lampKeys;
    @JavascriptInterface public void brightnessKeys(boolean enabled){
        lampKeys=enabled&&!closed;
    }
    @JavascriptInterface public void lockEditor(boolean lock){
        view.post(()->{
            if(closed||!(view.getContext() instanceof MainActivity))return;
            MainActivity host=(MainActivity)view.getContext();
            host.setRequestedOrientation(lock?android.content.pm.ActivityInfo.SCREEN_ORIENTATION_LOCKED:
                    android.content.pm.ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
        });
    }
    @JavascriptInterface public void pulse(int tone){
        view.post(()->{
            if(closed||!view.hasWindowFocus())return;
            int feedback=android.view.HapticFeedbackConstants.CLOCK_TICK;
            if(tone==1)feedback=android.view.HapticFeedbackConstants.VIRTUAL_KEY;
            if(tone==2)feedback=android.view.HapticFeedbackConstants.LONG_PRESS;
            if(tone==3)feedback=android.os.Build.VERSION.SDK_INT>=30?
                    android.view.HapticFeedbackConstants.REJECT:android.view.HapticFeedbackConstants.KEYBOARD_TAP;
            view.performHapticFeedback(feedback);
        });
    }
    private String requestedRoom="";

    synchronized void openRoom(Intent intent){
        try{requestedRoom=RoomWidget.target(app,intent);}
        catch(RuntimeException malformed){requestedRoom="invalid";}
    }
    @JavascriptInterface public synchronized String takeRoom(){
        String id=requestedRoom;
        requestedRoom="";
        return id;
    }
    @JavascriptInterface public String roomWidgets(){
        return closed?"[]":RoomWidget.list(app);
    }
    @JavascriptInterface public boolean linkWidget(int slot,String id,String title){
        return !closed && windowFocused && RoomWidget.bind(app,slot,id,title);
    }
    @JavascriptInterface public boolean pinRoom(String id,String title){
        try{return !closed && windowFocused && RoomWidget.pin(app,id,title);}
        catch(RuntimeException unavailable){return false;}
    }
    @JavascriptInterface public void forgetRoom(String id){
        try{if(!closed&&windowFocused)RoomWidget.forget(app,id);}
        catch(RuntimeException ignored){}
    }
    @JavascriptInterface public void reportRoom(String id,String name,boolean on,int bri){
        if(!closed)RoomWidget.report(app,id,name,on,bri,0);
    }
    @JavascriptInterface public void widgetStatus(String id,String name,boolean on,int bri,int minutes){
        try{if(!closed)RoomWidget.report(app,id,name,on,bri,minutes);}catch(RuntimeException ignored){}
    }
    @JavascriptInterface public void widgetOffline(String id){
        try{if(!closed)RoomWidget.offline(app,id);}catch(RuntimeException ignored){}
    }
    @JavascriptInterface public boolean widgetOptions(String id,String name,String levels,String shade,boolean enabled,boolean dynamic){
        try{return !closed&&windowFocused&&RoomWidget.configure(app,id,name,levels,shade,enabled,dynamic);}
        catch(RuntimeException ex){return false;}
    }
    @JavascriptInterface public boolean controlShortcut(String id,String name,String op,boolean pinned){
        try{
            if(closed||!windowFocused)return false;
            if("clear".equals(op)){RoomWidget.clear(app,id);return true;}
            return RoomWidget.shortcut(app,id,name,op,pinned);
        }catch(RuntimeException ex){return false;}
    }
    private final VoiceInput voice=new VoiceInput();
    @JavascriptInterface public boolean hasLocalVoice(){return !closed&&VoiceInput.available(app);}
    @JavascriptInterface public void voiceInput(String token){
        if(closed||token==null||token.length()>24)return;
        view.post(()->{
            if(closed)return;
            if(token.isEmpty()){voice.close();return;}
            if(windowFocused)voice.begin((MainActivity)view.getContext(),view,token);
        });
    }
    @JavascriptInterface public boolean screenInUse(){
        return !closed&&ScreenLightService.inUse();
    }
    @JavascriptInterface public void screenLight(String base,String settings){
        if(closed||!windowFocused||base==null||settings==null||settings.length()>16384)return;
        view.post(()->{if(!closed)((MainActivity)view.getContext()).requestScreen(base,settings);});
    }
    @JavascriptInterface public void stopScreenLight(){
        if(!closed)app.stopService(new Intent(app,ScreenLightService.class));
    }
    @JavascriptInterface public void writeSceneTag(String project,String routine){
        if(closed||!windowFocused)return;
        view.post(()->{
            if(closed||!view.hasWindowFocus())return;
            MainActivity activity=(MainActivity)view.getContext();
            if(!activity.pickerBusy())activity.tagWriter.prepare(project,routine);
        });
    }
    @JavascriptInterface public boolean canLockAlbum(){
        try{
            android.app.KeyguardManager keys=app.getSystemService(android.app.KeyguardManager.class);
            return !closed&&keys!=null&&keys.isDeviceSecure();
        }catch(RuntimeException ignored){return false;}
    }
    @JavascriptInterface public void checkAlbum(){
        view.post(()->{
            if(!closed&&view.getContext() instanceof MainActivity)
                ((MainActivity)view.getContext()).unlockAlbum();
        });
    }
    @JavascriptInterface public void albumScreen(boolean active){
        view.post(()->{
            if(!closed&&view.getContext() instanceof MainActivity)
                ((MainActivity)view.getContext()).protectAlbum(active);
        });
    }
    @JavascriptInterface public void scopeWidgets(String ids){
        if(closed||!windowFocused||ids==null||ids.length()>32000)return;
        try{RoomWidget.scope(app,new org.json.JSONArray(ids));}
        catch(org.json.JSONException|RuntimeException ignored){}
    }
    // 1 = applied, 0 = failed, -1 = waiting for the system dialog and native result.
    @JavascriptInterface public int sessionPanel(String id,int low,int high){
        try{
            if(closed||!windowFocused)return 0;
            if(!id.isEmpty()&&android.os.Build.VERSION.SDK_INT>=33&&
                    app.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS)!=android.content.pm.PackageManager.PERMISSION_GRANTED){
                return view.post(()->{if(!closed)((MainActivity)view.getContext()).askPanel(id,low,high);})?-1:0;
            }
            return RoomWidget.panel(app,id,low,high)?1:0;
        }
        catch(RuntimeException denied){return 0;}
    }
    private WebView printPage;
    @JavascriptInterface public void printPanel(String text){
        if(closed||!windowFocused||text==null||text.length()>32768)return;
        view.post(()->{
            if(closed||!view.hasWindowFocus())return;
            android.print.PrintManager manager=view.getContext().getSystemService(android.print.PrintManager.class);
            if(manager==null)return;
            if(printPage!=null)printPage.destroy();
            printPage=new WebView(view.getContext());
            printPage.getSettings().setBlockNetworkLoads(true);
            printPage.setWebViewClient(new android.webkit.WebViewClient(){
                @Override public void onPageFinished(WebView page,String url){
                    if(!closed && page==printPage && view.hasWindowFocus()){
                        manager.print("FireLamp",page.createPrintDocumentAdapter("FireLamp"),
                                new android.print.PrintAttributes.Builder().build());
                    }
                }
            });
            printPage.loadDataWithBaseURL(null,"<meta charset=utf-8><div style='font:16px/1.6 sans-serif;white-space:pre-wrap'>"
                    +android.text.TextUtils.htmlEncode(text)+"</div>","text/html","UTF-8",null);
        });
    }
    @JavascriptInterface public String webVersion(){
        android.content.pm.PackageInfo info=WebView.getCurrentWebViewPackage();
        return info==null?"":info.versionName;
    }

    @JavascriptInterface public String tileProject() {
        return closed ? "" : LampTile.project(app);
    }

    @JavascriptInterface public boolean configureTile(String id,String base) {
        return !closed && windowFocused && LampTile.configure(app,id,base);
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

    private final RadioMicrophone sound = new RadioMicrophone();

    void closeSound() { voice.close(); sound.close(); }

    @JavascriptInterface public String radioSound(String command) {
        if (closed || !windowFocused) { sound.close(); return "off"; }
        return sound.command(view, command);
    }

    private boolean studioRequest(String name,String data,boolean share){
        if(closed||!windowFocused)return false;
        final StudioPayload file;
        try{file=StudioDocument.validate(name,data,share);}
        catch(Exception invalid){StudioDocument.reply(view,"error");return false;}
        return view.post(()->{
            if(!closed&&view.getContext() instanceof MainActivity){
                MainActivity host=(MainActivity)view.getContext();
                host.studio.start(host,view,file,share);
            }
        });
    }
    @JavascriptInterface public boolean studioFile(String name,String data){
        return studioRequest(name,data,false);
    }
    @JavascriptInterface public boolean shareStudio(String name,String data){
        return studioRequest(name,data,true);
    }

    @JavascriptInterface public void radioDocument(boolean save, String text) {
        if (closed || !windowFocused || text == null || text.length() > 8192) return;
        view.post(() -> {
            if (!closed && view.getContext() instanceof MainActivity) {
                MainActivity host = (MainActivity) view.getContext();
                if(!host.pickerBusy())host.playlist.start(host, view, save, text);
            }
        });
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

    @JavascriptInterface public String appVersion() {
        try {
            return app.getPackageManager().getPackageInfo(app.getPackageName(),0).versionName;
        } catch (android.content.pm.PackageManager.NameNotFoundException unavailable) {
            return "";
        }
    }

    /** Report local Wi-Fi even if the AP has no internet uplink. */
    @JavascriptInterface public String wifiState() {
        try {
            android.net.ConnectivityManager cm=app.getSystemService(android.net.ConnectivityManager.class);
            if (cm==null) return "unknown";
            for (android.net.Network n:cm.getAllNetworks()) {
                android.net.NetworkCapabilities c=cm.getNetworkCapabilities(n);
                if (c!=null && c.hasTransport(android.net.NetworkCapabilities.TRANSPORT_WIFI)) return "wifi";
            }
            return "offline";
        } catch (RuntimeException unavailable) {
            return "unknown";
        }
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
        RoomWidget.dismiss(app);
        if(printPage!=null){printPage.destroy();printPage=null;}
        closed=true;
        closeSound();
        directory.close();
        workers.shutdownNow();
        deadlines.shutdownNow();
        for(Job job:jobs)job.cancel();
        jobs.clear();
    }
}
