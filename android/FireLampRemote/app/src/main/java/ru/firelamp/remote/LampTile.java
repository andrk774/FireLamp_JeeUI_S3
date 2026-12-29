package ru.firelamp.remote;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.service.quicksettings.Tile;
import android.service.quicksettings.TileService;
import java.io.IOException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;

/** Non-active tile, refreshed on opening Quick Settings and after a tap. */
public final class LampTile extends TileService {
    private static final String SLOT="target";
    private final ExecutorService worker=Executors.newSingleThreadExecutor();
    private final Handler main=new Handler(Looper.getMainLooper());
    private boolean changing;
    private volatile boolean destroyed;
    private volatile LocalHttp active;
    private final SharedPreferences.OnSharedPreferenceChangeListener listener =
            (prefs,key)-> { if (!changing) refresh(false); };

    private static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences("lamp-tile",Context.MODE_PRIVATE);
    }
    private static String selected(Context c) {
        return prefs(c).getString(SLOT,"");
    }
    static String project(Context c) {
        return selected(c).split(" ",2)[0];
    }
    static boolean configure(Context c,String id,String base) {
        if (id==null || base==null) return false;
        String next="";
        if (!id.isEmpty()) {
            if (!id.matches("[a-f0-9]{24}")) return false;
            try { LocalHttp.base(base); }
            catch (IOException invalid) { return false; }
            next=id+" "+base;
        }
        // Keep the credential in SecretStore. Changing project invalidates any old tile command.
        return prefs(c).edit().putString(SLOT,next).commit();
    }

    @Override public void onStartListening(){
        super.onStartListening();
        prefs(this).registerOnSharedPreferenceChangeListener(listener);
        if(!changing) refresh(false);
    }
    @Override public void onStopListening(){
        prefs(this).unregisterOnSharedPreferenceChangeListener(listener);
        super.onStopListening();
    }
    @Override public void onClick(){
        super.onClick();
        if(changing || destroyed) return;
        final String target=selected(this);
        Runnable action=()->{
            if(!changing && !destroyed && !isLocked() && target.equals(selected(this))) refresh(true);
        };
        if(isLocked()) unlockAndRun(action); else action.run();
    }
    private void show(int state,String status){
        Tile tile=getQsTile();
        if(tile==null)return;
        tile.setState(state);
        tile.setLabel(Build.VERSION.SDK_INT>=29 ? "FireLamp":"FireLamp · "+status);
        if(Build.VERSION.SDK_INT>=29)tile.setSubtitle(status);
        tile.setContentDescription("FireLamp · "+status);
        tile.updateTile();
    }
    private void refresh(boolean toggle){
        final String target=selected(this);
        if(target.isEmpty()){
            show(Tile.STATE_UNAVAILABLE,"Выберите лампу в приложении");
            return;
        }
        changing=toggle;
        show(Tile.STATE_INACTIVE,toggle?"Переключение…":"Проверка…");
        worker.execute(()->{
            Boolean state=null;
            LocalHttp http=new LocalHttp();
            active=http;
            try{
                String[] parts=target.split(" ",2);
                String secret=new SecretStore(this).read(parts[0]);
                TilePower.Lamp lamp=new TilePower.Lamp(){
                    private JSONObject call(String method,String body) throws Exception{
                        if(destroyed || !selected(LampTile.this).equals(target))throw new IOException();
                        LocalHttp.Reply result=http.request(url->LocalNetwork.open(LampTile.this,url),
                            method,parts[1]+"/json/state",body,secret);
                        if(result.status!=200)throw new IOException();
                        return new JSONObject(result.text);
                    }
                    public boolean read() throws Exception {
                        Object on=call("GET","").get("on");
                        if(!(on instanceof Boolean))throw new IOException();
                        return (Boolean)on;
                    }
                    public void send(boolean next) throws Exception {
                        if(!Boolean.TRUE.equals(call("POST","{\"v\":false,\"on\":"+next+"}").get("success")))
                            throw new IOException();
                    }
                };
                state=toggle ? TilePower.switchOnce(lamp) : lamp.read();
            }catch(Exception ignored){
                // Do not expose device addresses or secrets in the system UI.
            }finally{active=null;}
            final Boolean result=state;
            main.post(()->{
                if(destroyed)return;
                if(toggle)changing=false;
                if(!target.equals(selected(this))){
                    if(toggle)refresh(false);
                    return;
                }
                if(changing)return;
                if(result==null)show(Tile.STATE_INACTIVE,toggle?"Не подтверждено":"Нет ответа");
                else show(result?Tile.STATE_ACTIVE:Tile.STATE_INACTIVE,result?"Свет включён":"Свет выключен");
            });
        });
    }
    @Override public void onDestroy(){
        destroyed=true;
        prefs(this).unregisterOnSharedPreferenceChangeListener(listener);
        worker.shutdownNow();
        LocalHttp http=active;
        if(http!=null)http.cancel();
        super.onDestroy();
    }
}
