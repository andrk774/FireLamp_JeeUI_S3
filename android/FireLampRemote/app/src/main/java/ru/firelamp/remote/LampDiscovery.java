package ru.firelamp.remote;

import android.net.nsd.NsdManager;
import android.net.nsd.NsdServiceInfo;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.util.ArrayDeque;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.Map;

/** One opt-in DNS-SD browse. All state and WebView callbacks run on the UI thread. */
public final class LampDiscovery {
    private static final String TYPE="_firelamp._tcp.";
    private final Handler ui=new Handler(Looper.getMainLooper());
    private WebView view;
    private boolean resumed;
    private Search active;

    LampDiscovery(WebView browser){view=browser;}

    void resume(){resumed=true;}

    void pause(){
        resumed=false;
        if(active!=null)active.finish("paused");
    }

    void close(){view=null;pause();}

    @JavascriptInterface public void start(int id){
        ui.post(()->{
            if(!resumed || view==null || id<=0 || !AssetClient.HOME.equals(view.getUrl()))return;
            if(active!=null)active.finish("paused");
            active=new Search(id);
            active.begin();
        });
    }

    @JavascriptInterface public void stop(int id){
        ui.post(()->{if(active!=null && active.id==id)active.finish("paused");});
    }

    private static String address(InetAddress host){
        if(!(host instanceof Inet4Address) || !host.isSiteLocalAddress())return null;
        int last=host.getAddress()[3]&255;
        return last==0 || last==255 ? null : host.getHostAddress();
    }

    @SuppressWarnings("deprecation")
    private static String endpoint(NsdServiceInfo info){
        if(info.getPort()!=80)return null;
        if(Build.VERSION.SDK_INT>=34){
            for(InetAddress host:info.getHostAddresses()){
                String ip=address(host);
                if(ip!=null)return ip;
            }
            return null;
        }
        return address(info.getHost());
    }

    private final class Search implements NsdManager.DiscoveryListener {
        final int id;
        final Runnable timeout=()->finish("done");
        final Map<String,NsdServiceInfo> visible=new LinkedHashMap<>();
        final Map<String,String> results=new LinkedHashMap<>();
        final ArrayDeque<NsdServiceInfo> queue=new ArrayDeque<>();
        NsdManager nsd;
        NsdManager.ResolveListener pending;
        boolean browsing;

        Search(int id){this.id=id;}

        void begin(){
            try{
                nsd=view.getContext().getApplicationContext().getSystemService(NsdManager.class);
                if(nsd==null){finish("unavailable");return;}
                nsd.discoverServices(TYPE,NsdManager.PROTOCOL_DNS_SD,this);
                browsing=true;
                ui.postDelayed(timeout,10000);
            }catch(SecurityException e){finish("denied");}
            catch(RuntimeException e){finish("unavailable");}
        }

        void send(String state){
            if(view==null || !AssetClient.HOME.equals(view.getUrl()))return;
            // Only a numeric request ID, a fixed event name and canonical IPv4
            // literals reach JavaScript. Service names and TXT are untrusted.
            StringBuilder list=new StringBuilder();
            for(String ip:new LinkedHashSet<>(results.values())){
                if(list.length()!=0)list.append(',');
                list.append('"').append(ip).append('"');
            }
            view.evaluateJavascript("window.FireDiscovery?.update("+id+",'"+state+"',["+list+"])",null);
        }

        void finish(String state){
            if(active!=this)return;
            active=null;
            ui.removeCallbacks(timeout);
            if(browsing)try{nsd.stopServiceDiscovery(this);}catch(RuntimeException ignored){}
            // Older APIs cannot cancel in-flight resolutions. Their late callbacks
            // cannot update results once this session is no longer active.
            if(pending!=null && Build.VERSION.SDK_INT>=34)
                try{nsd.stopServiceResolution(pending);}catch(RuntimeException ignored){}
            if(!state.equals("done"))results.clear();
            send(state);
            queue.clear();visible.clear();results.clear();
        }

        @Override public void onDiscoveryStarted(String type){}
        @Override public void onDiscoveryStopped(String type){
            ui.post(()->{browsing=false;finish("done");});
        }
        @Override public void onStartDiscoveryFailed(String type,int code){
            ui.post(()->finish("unavailable"));
        }
        @Override public void onStopDiscoveryFailed(String type,int code){
            ui.post(()->finish("unavailable"));
        }

        @Override public void onServiceFound(NsdServiceInfo info){
            ui.post(()->{
                if(active!=this || visible.size()>=32)return;
                String name=info.getServiceName(),type=info.getServiceType();
                if(name==null || name.isEmpty() || visible.containsKey(name))return;
                if(!TYPE.equalsIgnoreCase(type) && !TYPE.equalsIgnoreCase(type+"."))return;
                visible.put(name,info);
                queue.add(info);
                next();
            });
        }

        @Override public void onServiceLost(NsdServiceInfo info){
            ui.post(()->{
                if(active!=this)return;
                String name=info.getServiceName();
                NsdServiceInfo previous=visible.remove(name);
                if(previous!=null)queue.remove(previous);
                if(results.remove(name)!=null)send("found");
            });
        }

        // Android 8 through 13 support only one resolution at a time.
        @SuppressWarnings("deprecation")
        void next(){
            if(active!=this || pending!=null || queue.isEmpty())return;
            NsdServiceInfo source=queue.remove();
            pending=new NsdManager.ResolveListener(){
                private void complete(NsdServiceInfo reply){
                    ui.post(()->{
                        if(active!=Search.this || pending!=this)return;
                        pending=null;
                        String name=source.getServiceName();
                        if(visible.get(name)==source){
                            String ip=reply==null?null:endpoint(reply);
                            if(ip!=null){results.put(name,ip);send("found");}
                            else visible.remove(name);
                        }
                        next();
                    });
                }
                @Override public void onServiceResolved(NsdServiceInfo reply){complete(reply);}
                @Override public void onResolveFailed(NsdServiceInfo info,int error){complete(null);}
            };
            try{nsd.resolveService(source,pending);}
            catch(SecurityException e){pending=null;finish("denied");}
            catch(RuntimeException e){pending=null;finish("unavailable");}
        }
    }
}
