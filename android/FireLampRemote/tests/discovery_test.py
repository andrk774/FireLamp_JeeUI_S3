"""Run the actual NSD bridge against an offline Android callback fixture."""
from pathlib import Path
import subprocess
import tempfile

root=Path(__file__).resolve().parents[1]
bridge=root/'app/src/main/java/ru/firelamp/remote/LampDiscovery.java'
sources={
'android.webkit.JavascriptInterface':'public @interface JavascriptInterface {}',
'ru.firelamp.remote.AssetClient':'class AssetClient {static final String HOME="https://app.local/index.html";}',
'android.os.Build':'public class Build { public static class VERSION {public static int SDK_INT=34;} }',
'android.os.Looper':'public class Looper {public static Looper getMainLooper(){return null;}}',
'android.os.Handler':'''
public class Handler {
 public Handler(Looper l){}
 public static Runnable alarm;
 public boolean post(Runnable r){r.run();return true;}
 public boolean postDelayed(Runnable r,long delay){alarm=r;return true;}
 public void removeCallbacks(Runnable r){if(alarm==r)alarm=null;}
}''',
'android.content.Context':'''
public class Context {
 public Context getApplicationContext(){return this;}
 public final android.net.nsd.NsdManager manager=new android.net.nsd.NsdManager();
 public <T> T getSystemService(Class<T> t){return t.cast(manager);}
}''',
'android.webkit.WebView':'''
public class WebView {
 public String last="";
 public String url="https://app.local/index.html";
 public String getUrl(){return url;}
 public final android.content.Context context=new android.content.Context();
 public android.content.Context getContext(){return context;}
 public void evaluateJavascript(String s,Object callback){last=s;}
}''',
'android.net.nsd.NsdServiceInfo':'''
import java.net.*;
public class NsdServiceInfo {
 String name,addr;int port;
 public NsdServiceInfo(String n,String a,int p){name=n;addr=a;port=p;}
 public String getServiceName(){return name;}
 public String getServiceType(){return "_firelamp._tcp.";}
 public int getPort(){return port;}
 public InetAddress getHost(){try{return InetAddress.getByName(addr);}catch(Exception e){throw new AssertionError(e);}}
 public java.util.List<InetAddress> getHostAddresses(){return java.util.Collections.singletonList(getHost());}
}''',
'android.net.nsd.NsdManager':'''
public class NsdManager {
 public static final int PROTOCOL_DNS_SD=1;
 public interface DiscoveryListener {
  void onDiscoveryStarted(String t);void onDiscoveryStopped(String t);
  void onStartDiscoveryFailed(String t,int e);void onStopDiscoveryFailed(String t,int e);
  void onServiceFound(NsdServiceInfo s);void onServiceLost(NsdServiceInfo s);
 }
 public interface ResolveListener {void onServiceResolved(NsdServiceInfo s);void onResolveFailed(NsdServiceInfo s,int e);}
 public DiscoveryListener scan;public ResolveListener lookup;public boolean denied=false;public int stops=0,requests=0;
 public void discoverServices(String t,int p,DiscoveryListener l){
  assert t.equals("_firelamp._tcp.");if(denied)throw new SecurityException();scan=l;l.onDiscoveryStarted(t);
 }
 public void stopServiceDiscovery(DiscoveryListener l){assert l==scan;stops++;}
 public void resolveService(NsdServiceInfo s,ResolveListener l){lookup=l;requests++;}
 public void stopServiceResolution(ResolveListener l){assert l==lookup;}
}''',
'ru.firelamp.remote.DiscoveryCheck':'''
import android.net.nsd.*;
public class DiscoveryCheck {
 public static void main(String[] args){
  android.webkit.WebView view=new android.webkit.WebView();
  NsdManager nsd=view.context.manager;
  LampDiscovery bridge=new LampDiscovery(view);
  bridge.resume();assert nsd.scan==null;
  view.url="about:blank";bridge.start(1);assert nsd.scan==null;
  view.url=AssetClient.HOME;
  bridge.start(1);
  NsdServiceInfo first=new NsdServiceInfo("A", "192.168.1.4",80);
  NsdServiceInfo second=new NsdServiceInfo("B","8.8.8.8",80);
  nsd.scan.onServiceFound(first);nsd.scan.onServiceFound(second);
  assert nsd.requests==1;
  nsd.lookup.onServiceResolved(first);
  assert nsd.requests==2 && view.last.contains("192.168.1.4");
  nsd.lookup.onServiceResolved(second);assert !view.last.contains("8.8.8.8");
  nsd.scan.onServiceLost(first);assert !view.last.contains("192.168.1.4");
  nsd.scan.onServiceFound(first);NsdManager.ResolveListener late=nsd.lookup;
  nsd.scan.onServiceLost(first);late.onServiceResolved(first);
  assert !view.last.contains("192.168.1.4");
  bridge.pause();assert nsd.stops==1;
  bridge.resume();bridge.start(2);bridge.stop(1);assert nsd.stops==1;
  late.onServiceResolved(first);assert !view.last.contains("192.168.1.4");
  android.os.Handler.alarm.run();assert nsd.stops==2 && view.last.contains("done");
  nsd.denied=true;bridge.start(3);assert view.last.contains("denied");
  nsd.denied=false;android.os.Build.VERSION.SDK_INT=26;
  bridge.start(4);nsd.scan.onServiceFound(first);nsd.lookup.onServiceResolved(first);
  assert view.last.contains("192.168.1.4");
  bridge.close();assert nsd.stops==3;
  System.out.println("NSD queue, service loss, pause, timeout, old callbacks and permission denial OK");
 }
}'''
}
with tempfile.TemporaryDirectory() as temp:
    files=[str(bridge)]
    for name,body in sources.items():
        package,short=name.rsplit('.',1)
        path=Path(temp)/(short+'.java')
        path.write_text('package '+package+';\n'+body)
        files.append(str(path))
    subprocess.run(['javac','--release','11','-d',temp,*files],check=True)
    subprocess.run(['java','-ea','-cp',temp,'ru.firelamp.remote.DiscoveryCheck'],check=True)
