package ru.firelamp.wrist;

import android.os.SystemClock;
import android.util.JsonReader;
import android.util.JsonToken;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.Proxy;
import java.net.URL;
import java.nio.charset.StandardCharsets;

final class LampHttp implements Gateway.Lamp {
    private static final int MAX_BYTES = 65536;

    private byte[] get(String host, String endpoint) throws IOException {
        if (!Protocol.local(host)) throw new IOException("Invalid address");
        HttpURLConnection link = (HttpURLConnection)
                new URL("http", host, 80, endpoint).openConnection(Proxy.NO_PROXY);
        try {
            link.setConnectTimeout(850);
            link.setReadTimeout(850);
            link.setInstanceFollowRedirects(false);
            link.setUseCaches(false);
            link.setRequestProperty("Cache-Control", "no-store");
            if (link.getResponseCode() != 200 || link.getContentLengthLong() > MAX_BYTES)
                throw new IOException("Unexpected lamp response");
            long deadline = SystemClock.elapsedRealtime() + 1000;
            try (InputStream input = link.getInputStream()) {
                ByteArrayOutputStream body = new ByteArrayOutputStream();
                byte[] block = new byte[2048];
                for (int count; (count=input.read(block)) != -1;) {
                    if (SystemClock.elapsedRealtime() > deadline || body.size()+count > MAX_BYTES)
                        throw new IOException("Invalid response size or duration");
                    body.write(block, 0, count);
                }
                return body.toByteArray();
            }
        } finally {
            link.disconnect();
        }
    }

    @Override public boolean state(String host) throws IOException {
        try (JsonReader input = new JsonReader(new InputStreamReader(
                new ByteArrayInputStream(get(host, "/state")), StandardCharsets.UTF_8))) {
            Boolean result = null;
            input.beginObject();
            while (input.hasNext()) {
                if ("pwr".equals(input.nextName())) {
                    if (result != null || input.peek() != JsonToken.BOOLEAN)
                        throw new IOException("Invalid power state");
                    result = input.nextBoolean();
                } else input.skipValue();
            }
            input.endObject();
            if (input.peek() != JsonToken.END_DOCUMENT || result == null)
                throw new IOException("No power state");
            return result;
        } catch (IllegalStateException malformed) {
            throw new IOException("Malformed lamp response", malformed);
        }
    }

    @Override public void power(String ip, boolean on) throws IOException {
        get(ip, on ? "/cmd?on" : "/cmd?off");
        SystemClock.sleep(150); // commands are dispatched asynchronously in the firmware
    }
}
