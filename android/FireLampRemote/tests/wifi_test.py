"""Exercise the Wi-Fi monitor without an emulator or a real access point."""
from pathlib import Path
import subprocess
import tempfile

app = Path(__file__).resolve().parents[1]
monitor = app / 'app/src/main/java/ru/firelamp/remote/WifiMonitor.java'
stubs = {
    'android.os.SystemClock': '''
public class SystemClock {
    public static long now;
    public static long elapsedRealtime() { return now; }
}''',
    'android.net.Network': 'public class Network {}',
    'android.net.NetworkCapabilities': '''
public class NetworkCapabilities {
    public static final int TRANSPORT_WIFI=1, NET_CAPABILITY_TRUSTED=14;
}''',
    'android.net.NetworkRequest': '''
public class NetworkRequest {
    public static class Builder {
        boolean wifi, trusted=true;
        public Builder addTransportType(int type) {
            assert type==NetworkCapabilities.TRANSPORT_WIFI;
            wifi=true;
            return this;
        }
        public Builder removeCapability(int cap) {
            assert cap==NetworkCapabilities.NET_CAPABILITY_TRUSTED;
            trusted=false;
            return this;
        }
        public NetworkRequest build() {
            assert wifi && !trusted;
            return new NetworkRequest();
        }
    }
}''',
    'android.net.ConnectivityManager': '''
public class ConnectivityManager {
    public static class NetworkCallback {
        public void onAvailable(Network n) {}
        public void onLost(Network n) {}
    }
    public NetworkCallback listener;
    public boolean denied;
    public int releases;
    public void registerNetworkCallback(NetworkRequest request, NetworkCallback cb) {
        if (denied) throw new SecurityException();
        listener=cb;
    }
    public void unregisterNetworkCallback(NetworkCallback cb) {
        assert listener==cb;
        releases++;
    }
}''',
    'android.content.Context': '''
public class Context {
    public android.net.ConnectivityManager manager=new android.net.ConnectivityManager();
    public <T> T getSystemService(Class<T> type) { return type.cast(manager); }
}''',
    'ru.firelamp.remote.WifiCheck': '''
import android.net.*;
public class WifiCheck {
    public static void main(String[] args) {
        android.content.Context app=new android.content.Context();
        ConnectivityManager cm=app.manager;
        WifiMonitor wifi=new WifiMonitor(app);
        Network a=new Network(), b=new Network();
        assert wifi.state().equals("unknown"); // The initial callback has not arrived.
        android.os.SystemClock.now+=5000;
        assert wifi.state().equals("offline");
        cm.listener.onAvailable(a);
        cm.listener.onAvailable(a);
        cm.listener.onAvailable(b);
        cm.listener.onLost(a);
        assert wifi.state().equals("wifi");
        cm.listener.onLost(b);
        assert wifi.state().equals("offline");
        cm.listener.onAvailable(a);
        wifi.close();
        wifi.close();
        cm.listener.onAvailable(b);
        assert cm.releases==1 && wifi.state().equals("unknown");
        cm.denied=true;
        WifiMonitor denied=new WifiMonitor(app);
        android.os.SystemClock.now+=5000;
        assert denied.state().equals("unknown");
        denied.close();
        assert cm.releases==1;
        app.manager=null;
        assert new WifiMonitor(app).state().equals("unknown");
        System.out.println("Local Wi-Fi, handover, registration failure and callback cleanup OK");
    }
}''',
}

with tempfile.TemporaryDirectory() as temp:
    files = [monitor]
    for name, body in stubs.items():
        package, short = name.rsplit('.', 1)
        path = Path(temp) / (short + '.java')
        path.write_text('package ' + package + ';\n' + body, encoding='utf-8')
        files.append(path)
    subprocess.run(['javac', '--release', '11', '-d', temp, *files], check=True)
    subprocess.run(['java', '-ea', '-cp', temp, 'ru.firelamp.remote.WifiCheck'], check=True)
