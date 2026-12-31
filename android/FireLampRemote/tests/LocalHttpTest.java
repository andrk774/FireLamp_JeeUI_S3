package ru.firelamp.remote;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.InetSocketAddress;
import java.net.Proxy;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** JVM test. All connections are to the temporary loopback-only fixture. */
public final class LocalHttpTest {
    private static final LocalHttp.Connector NO_PROXY = url ->
            (HttpURLConnection) url.openConnection(Proxy.NO_PROXY);
    private static final String CHALLENGE =
            "Digest realm=\"FireLamp\", qop=\"auth\", nonce=\"1234\", opaque=\"5678\"";
    private static final String BODY = "{\"label\":\"Кухня\"}";
    private static final String DEVICE = "/state?mode=8";
    private static final AtomicInteger AUTH = new AtomicInteger();
    private static final AtomicInteger TOKEN = new AtomicInteger();
    private static final AtomicInteger MINI = new AtomicInteger();
    private static final String FORM = "ssid=%D0%90+B&pass=example%2B%26%3D";

    interface Action { void run() throws Exception; }
    private static void check(boolean condition) {
        if (!condition) throw new AssertionError();
    }

    private static void reject(Action action) throws Exception {
        try { action.run(); }
        catch (IOException expected) { return; }
        throw new AssertionError("Expected rejected request");
    }

    private static void validateTargets() throws Exception {
        check("https://10.1.0.1:8443".equals(LocalHttp.copiedAddress("HTTPS://10.1.0.1:8443/owner?key=hidden#setup")));
        check("http://192.168.1.2".equals(LocalHttp.copiedAddress(" 192.168.1.2?token=hidden ")));
        for(String bad:new String[]{"not a link","https://user:pass@192.168.1.2","https://10.1.1.1@host",
                "https://10.1.1.1.example.com/","192.168.1.256", "8.8.8.8","https://10.1.1.1:65536"})
            check(LocalHttp.copiedAddress(bad).isEmpty());
        for (String host : new String[]{"10.0.0.1", "172.16.0.1", "172.31.255.254",
                "192.168.4.1", "127.0.0.1"}) {
            check(LocalHttp.base("https://" + host + ":65535/").getHost().equals(host));
            check(LocalHttp.target("http://" + host + "/json", null).getFile().equals("/json"));
        }
        for (String raw: new String[]{"https://8.8.8.8", "http://172.15.0.4",
                "http://172.32.1.1", "http://192.169.0.1", "http://192.168.1.256",
                "http://[::1]", "http://localhost/", "http://2130706433/", "http://10.0.1",
                "http://10.0.1.01", "http://10.0.1.1:0", "http://10.0.1.1:65536",
                "ftp://192.168.0.1", "http://10.0.1.1@outside.com", "http://10.0.1.1#frag",
                "http://10.0.1.1//outside.com", "http://10.0.1.1/\\outside.com",
                "http://10.0.1.1/%zz", "http://10.0.1.1/\r\nHost:other",
                "http://10.0.1.1/{token}/{token}", "http://10.0.1.1/get/{token}"})
            reject(()->LocalHttp.target(raw,"ignored"));
        reject(()->LocalHttp.base("http://127.0.0.1/path"));
        reject(()->LocalHttp.base("http://127.0.0.1/?arg=1"));
        reject(()->LocalHttp.target("http://127.0.0.1/{token}/get/V1",null));
        reject(()->LocalHttp.target("http://127.0.0.1/{token}/get/V1",".."));
        check("/abc%2F%2B%20%23/get/V1".equals(LocalHttp.target(
                "http://127.0.0.1/{token}/get/V1","abc/+ #").getFile()));
        for(String bad : new String[]{"Basic realm=\"FireLamp\"", CHALLENGE.replace("FireLamp","other"),
                CHALLENGE.replace("auth","auth-int"), CHALLENGE+", nonce=\"111\"",
                CHALLENGE+", algorithm=SHA-256"})
            check(LocalHttp.digest(bad,"GET","/","test")==null);
    }

    private static String md5(String input) throws Exception {
        StringBuilder hash=new StringBuilder();
        for(byte value : MessageDigest.getInstance("MD5").digest(input.getBytes(StandardCharsets.UTF_8)))
            hash.append(String.format("%02x", value & 0xff));
        return hash.toString();
    }

    private static boolean validResponse(String header, String method) throws Exception {
        Matcher m = Pattern.compile("cnonce=\"([a-f0-9]{32})\"").matcher(header);
        if(!m.find()) return false;
        String response = md5(md5("owner:FireLamp:test") + ":1234:00000001:" + m.group(1)
                + ":auth:" + md5(method + ":" + DEVICE));
        return header.startsWith("Digest username=\"owner\"") &&
                header.contains("uri=\"" + DEVICE + "\"") && header.contains("opaque=\"5678\"") &&
                header.contains("response=\"" + response + "\"");
    }

    private static void handle(HttpExchange ex) throws IOException {
        try {
            String path=ex.getRequestURI().toASCIIString();
            int status=400;
            byte[] reply="готово".getBytes(StandardCharsets.UTF_8);
            if (DEVICE.equals(path)){
                AUTH.incrementAndGet();
                ByteArrayOutputStream body=new ByteArrayOutputStream();
                try(InputStream input=ex.getRequestBody()){
                    int b;
                    while((b=input.read())>=0) body.write(b);
                }
                String auth=ex.getRequestHeaders().getFirst("Authorization");
                if (auth==null){
                    ex.getResponseHeaders().add("WWW-Authenticate", CHALLENGE);
                    status=401;
                } else if (BODY.equals(body.toString("UTF-8")) &&
                        ex.getRequestHeaders().getFirst("Content-Type").startsWith("application/json") &&
                        validResponse(auth, ex.getRequestMethod())) status=200;
            } else if ("/test-key/get/V1".equals(path)) {
                TOKEN.incrementAndGet();
                status=ex.getRequestHeaders().getFirst("Authorization")==null ? 200 : 400;
            } else if ("/cmd".equals(path) || "/config".equals(path) || "/json/state".equals(path)) {
                String type=ex.getRequestHeaders().getFirst("Content-Type");
                String marker=ex.getRequestHeaders().getFirst("X-FireLamp");
                String text=new String(ex.getRequestBody().readAllBytes(),StandardCharsets.UTF_8);
                if ("POST".equals(ex.getRequestMethod()) && !"/json/state".equals(path)) {
                    MINI.incrementAndGet();
                    boolean form="1".equals(marker) && type.startsWith("application/x-www-form-urlencoded")
                            && ex.getRequestHeaders().getFirst("Authorization")==null;
                    if (form && "/cmd".equals(path) && "on=1&bright=8".equals(text)) status=200;
                    if (form && "/config".equals(path) && FORM.equals(text)) status=200;
                    if (form && "/cmd".equals(path) && "off=1".equals(text)) {
                        ex.getResponseHeaders().add("WWW-Authenticate",CHALLENGE);
                        status=401;
                    }
                } else if (marker==null && type.startsWith("application/json") && BODY.equals(text)) status=200;
            } else if ("/redirect".equals(path)){
                ex.getResponseHeaders().add("Location","/test-key/get/V1");
                status=302;
            } else if ("/large".equals(path)){
                reply=new byte[512*1024+1];
                status=200;
            }
            ex.sendResponseHeaders(status,reply.length);
            ex.getResponseBody().write(reply);
        } catch(Exception ignored) {
            // A canceled transfer may close the socket before the fixture writes its response.
        } finally { ex.close(); }
    }

    public static void main(String[] args) throws Exception {
        validateTargets();
        HttpServer server=HttpServer.create(new InetSocketAddress("127.0.0.1",0),0);
        server.createContext("/",LocalHttpTest::handle);
        server.start();
        try {
            String base="http://127.0.0.1:"+server.getAddress().getPort();
            LocalHttp http=new LocalHttp();
            check(http.request(NO_PROXY,"GET",base+"/redirect","",null).status==302 && TOKEN.get()==0);
            check(http.request(NO_PROXY,"GET",base+"/{token}/get/V1","","test-key").status==200);
            check(TOKEN.get()==1);
            for(String method : new String[]{"PUT","POST"}){
                LocalHttp.Reply r=http.request(NO_PROXY,method,base+DEVICE,BODY,"test");
                check(r.status==200 && r.text.equals("готово"));
            }
            check(AUTH.get()==4);
            check(http.request(NO_PROXY,"GET",base+DEVICE,"",null).status==401 && AUTH.get()==5);
            check(http.request(NO_PROXY,"POST",base+"/cmd","on=1&bright=8",null).status==200);
            check(http.request(NO_PROXY,"POST",base+"/config",FORM,null).status==200);
            // Never retry a Mini write with an old ESP32 owner credential.
            check(http.request(NO_PROXY,"POST",base+"/cmd","off=1","test").status==401 && MINI.get()==3);
            check(http.request(NO_PROXY,"POST",base+"/json/state",BODY,null).status==200);
            check(http.request(NO_PROXY,"PUT",base+"/config",BODY,null).status==200);
            reject(()->http.request(NO_PROXY,"DELETE",base,"",null));
            reject(()->http.request(NO_PROXY,"GET",base+"/large","",null));
            http.cancel();
            reject(()->http.request(NO_PROXY,"GET",base+"/test-key/get/V1","",null));
            check(TOKEN.get()==1);
        } finally { server.stop(0); }
        System.out.println("LocalHttpTest OK");
    }
}
