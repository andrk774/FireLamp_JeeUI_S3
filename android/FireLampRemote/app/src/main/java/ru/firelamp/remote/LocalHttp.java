package ru.firelamp.remote;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URI;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Arrays;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** No Android imports. A connection provider selects the local network on the phone. */
final class LocalHttp {
    private static final int LIMIT = 512 * 1024;
    private static final Pattern ENDPOINT = Pattern.compile(
        "(https?)://([0-9]{1,3}(?:\\.[0-9]{1,3}){3})(?::([1-9][0-9]{0,4}))?(/[^#\\\\\\s]*)?");
    private static final Pattern ATTRIBUTE = Pattern.compile(
        "\\s*([a-zA-Z][a-zA-Z0-9_-]*)\\s*=\\s*(?:\"([^\"\\\\]*)\"|([^,\\s\"]+))\\s*(?:,|$)");
    private static final SecureRandom RANDOM = new SecureRandom();

    interface Connector {
        HttpURLConnection open(URL url) throws IOException;
    }

    static final class Reply {
        final int status;
        final String text;
        Reply(int status, String text) { this.status = status; this.text = text; }
    }

    // Share only a validated local origin with the form, never the clipboard text.
    static String copiedAddress(CharSequence text) {
        if (text==null || text.length()>4096) return "";
        String raw=text.toString().trim();
        Matcher origin=Pattern.compile("(?i)^((?:https?://)?[0-9.]+(?::[0-9]+)?)(?:[/?#]|$)").matcher(raw);
        if (!origin.find()) return "";
        String address=origin.group(1).toLowerCase(Locale.ROOT);
        if (!address.contains("://")) address="http://"+address;
        try {
            base(address);
            return address;
        } catch (IOException invalid) { return ""; }
    }

    static URL base(String raw) throws IOException {
        URL url = target(raw, null);
        if (!"/".equals(url.getFile())) throw new IOException();
        return url;
    }

    static URL target(String raw, String token) throws IOException {
        if (raw == null || raw.length() > 4096) throw new IOException();
        Matcher m = ENDPOINT.matcher(raw);
        if (!m.matches()) throw new IOException();
        String host = m.group(2);
        String[] octets = host.split("\\.");
        for (String part : octets) {
            if ((part.length()>1 && part.startsWith("0")) || Integer.parseInt(part)>255)
                throw new IOException();
        }
        int a = Integer.parseInt(octets[0]), b = Integer.parseInt(octets[1]);
        if (!(a==127 || a==10 || (a==192 && b==168) || (a==172 && b>=16 && b<=31)))
            throw new IOException();
        int port = m.group(3) == null ? -1 : Integer.parseInt(m.group(3));
        if (port>65535) throw new IOException();
        String suffix = m.group(4) == null ? "/" : m.group(4);
        if (suffix.startsWith("//")) throw new IOException();
        if (suffix.contains("{token}")) {
            if (!suffix.startsWith("/{token}/") || suffix.indexOf("{token}", 2) >= 0 ||
                    token == null || token.isEmpty() || token.equals(".") || token.equals(".."))
                throw new IOException();
            String segment = URLEncoder.encode(token, "UTF-8").replace("+", "%20");
            suffix = "/" + segment + suffix.substring(8);
        }
        URI parsed;
        try {
            parsed = URI.create(new URL(m.group(1), host, port, suffix).toExternalForm());
        } catch (IllegalArgumentException bad) { throw new IOException(); }
        if (!host.equals(parsed.getHost()) || parsed.getPort()!=port ||
                parsed.getRawUserInfo()!=null || parsed.getRawFragment()!=null)
            throw new IOException();
        return new URL(parsed.toASCIIString());
    }

    private static String hex(byte[] bytes) {
        StringBuilder text = new StringBuilder(bytes.length*2);
        for (byte v : bytes) {
            text.append(Character.forDigit((v >> 4) & 15, 16));
            text.append(Character.forDigit(v & 15, 16));
        }
        return text.toString();
    }

    private static String md5(String value) throws Exception {
        return hex(MessageDigest.getInstance("MD5").digest(value.getBytes(StandardCharsets.UTF_8)));
    }

    // ESPAsyncWebServer sends a Digest challenge with realm="FireLamp", qop="auth".
    // Only accept this protocol, and never send Basic credentials or reuse a nonce.
    static String digest(String challenge, String method, String path, String password) throws Exception {
        if (challenge == null || challenge.length()>2048 ||
                !challenge.regionMatches(true,0,"Digest ",0,7) || path.contains("\"")) return null;
        Map<String,String> params = new HashMap<>();
        Matcher m = ATTRIBUTE.matcher(challenge);
        int pos=7;
        while (pos<challenge.length()) {
            if (!m.region(pos,challenge.length()).lookingAt()) return null;
            String k=m.group(1).toLowerCase(Locale.US), v=m.group(2)==null?m.group(3):m.group(2);
            if (params.put(k,v)!=null) return null;
            pos=m.end();
        }
        String nonce=params.get("nonce"), opaque=params.get("opaque");
        if (!"FireLamp".equals(params.get("realm")) ||
                !"MD5".equalsIgnoreCase(params.getOrDefault("algorithm","MD5")) ||
                !Arrays.asList(params.getOrDefault("qop","").split("\\s*,\\s*")).contains("auth") ||
                nonce==null || !nonce.matches("[a-zA-Z0-9+._/=-]{1,256}") ||
                (opaque!=null && !opaque.matches("[a-zA-Z0-9+._/=-]{1,256}"))) return null;
        byte[] random = new byte[16];
        RANDOM.nextBytes(random);
        String cnonce = hex(random);
        String response = md5(md5("owner:FireLamp:" + password) + ":" + nonce +
                ":00000001:" + cnonce + ":auth:" + md5(method + ":" + path));
        return "Digest username=\"owner\", realm=\"FireLamp\", nonce=\"" + nonce +
                "\", uri=\"" + path + "\", qop=auth, nc=00000001, cnonce=\"" + cnonce +
                "\", response=\"" + response + "\"" + (opaque==null ? "" : ", opaque=\"" + opaque + "\"");
    }

    private volatile boolean cancelled;
    private volatile HttpURLConnection active;

    void cancel() {
        cancelled=true;
        HttpURLConnection conn=active;
        if (conn!=null) conn.disconnect();
    }

    Reply request(Connector network, String method, String raw, String body, String secret) throws Exception {
        if (!("GET".equals(method) || "PUT".equals(method) || "POST".equals(method)) ||
                body==null || body.length()>LIMIT) throw new IOException();
        URL url = target(raw,secret);
        boolean token=raw.contains("{token}");
        // Mini accepts URLSearchParams in the body of these two exact POST routes.
        // Its Wi-Fi password is unrelated to the ESP32 owner credential.
        boolean miniForm="POST".equals(method) &&
                ("/cmd".equals(url.getFile()) || "/config".equals(url.getFile()));
        byte[] payload = body.getBytes(StandardCharsets.UTF_8);
        if (payload.length>LIMIT) throw new IOException();
        String auth=null;
        for(int round=0; round<2; round++) {
            if (cancelled) throw new IOException();
            HttpURLConnection conn=network.open(url);
            active=conn;
            try {
                if(cancelled) throw new IOException();
                conn.setConnectTimeout(3000);
                conn.setReadTimeout(4500);
                conn.setInstanceFollowRedirects(false);
                conn.setUseCaches(false);
                conn.setRequestMethod(method);
                conn.setRequestProperty("Accept","application/json, text/plain");
                conn.setRequestProperty("Accept-Encoding","identity");
                if(auth!=null) conn.setRequestProperty("Authorization",auth);
                if(!"GET".equals(method)){
                    conn.setDoOutput(true);
                    if(miniForm) conn.setRequestProperty("X-FireLamp","1");
                    conn.setRequestProperty("Content-Type",miniForm ?
                            "application/x-www-form-urlencoded; charset=utf-8" : "application/json; charset=utf-8");
                    conn.setFixedLengthStreamingMode(payload.length);
                    try(OutputStream out=conn.getOutputStream()){out.write(payload);}
                }
                int status=conn.getResponseCode();
                if(status<100 || status>599) throw new IOException();
                if(status==401 && round==0 && !token && !miniForm && secret!=null && !secret.isEmpty()){
                    auth=digest(conn.getHeaderField("WWW-Authenticate"),method,url.getFile(),secret);
                    if(auth!=null) continue;
                }
                if(status>=300 && status<400) return new Reply(status,"");
                if(conn.getContentLengthLong()>LIMIT) throw new IOException();
                InputStream input=status>=400 ? conn.getErrorStream() : conn.getInputStream();
                if(input==null) return new Reply(status,"");
                try(InputStream stream=input; ByteArrayOutputStream bytes=new ByteArrayOutputStream()){
                    byte[] buf=new byte[8192];
                    int count;
                    while((count=stream.read(buf))!=-1){
                        if(cancelled || bytes.size()+count>LIMIT) throw new IOException();
                        bytes.write(buf,0,count);
                    }
                    return new Reply(status,new String(bytes.toByteArray(),StandardCharsets.UTF_8));
                }
            } finally {
                active=null;
                conn.disconnect();
            }
        }
        throw new IOException();
    }
}
