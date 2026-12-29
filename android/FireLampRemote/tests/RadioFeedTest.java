package ru.firelamp.remote;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/** Pure byte fixtures. Never open a network connection or pass data to an audio decoder. */
public final class RadioFeedTest {
    private interface Attempt { void run() throws Exception; }
    private static void reject(Attempt test) throws Exception {
        try { test.run(); }
        catch (IOException expected) { return; }
        throw new AssertionError("Accepted invalid radio input");
    }
    private static void require(boolean value) {
        if (!value) throw new AssertionError();
    }

    private static void appendIcy(ByteArrayOutputStream stream, String value) throws IOException {
        byte[] bytes = value.getBytes(StandardCharsets.UTF_8);
        int blocks = (bytes.length + 15) / 16;
        stream.write(blocks);
        stream.write(bytes);
        stream.write(new byte[16 * blocks - bytes.length]);
    }

    private static void endpoints() throws Exception {
        URL secure = RadioFeed.endpoint("https://station.invalid:8443/live?channel=2");
        URL plain = RadioFeed.endpoint("http://station.invalid/path");
        RadioFeed.Backup pair = new RadioFeed.Backup(plain, secure.toString(), false);
        require(pair.select(plain) == plain);
        require(pair.advance() && pair.used() && pair.select(plain).getHost().equals(secure.getHost()));
        require(pair.select(plain).toString().equals(secure.toString()) && !pair.advance());
        require(!new RadioFeed.Backup(plain, null, false).advance());
        reject(() -> new RadioFeed.Backup(secure, plain.toString(), false));
        reject(() -> new RadioFeed.Backup(secure, secure.toString(), false));
        reject(() -> new RadioFeed.Backup(secure, "https://127.0.0.1:8000/a", true));
        require(RadioFeed.gain(0, 6)==0 && RadioFeed.gain(100, 6)==1);
        require(Math.abs(RadioFeed.gain(50, -6)-0.25)<0.002);
        require(RadioFeed.redirect(plain, secure.toString()).getProtocol().equals("https"));
        require(RadioFeed.redirect(secure, "/next").getPath().equals("/next"));
        require(RadioFeed.redirect(secure, "//other.invalid/audio").getHost().equals("other.invalid"));
        reject(() -> RadioFeed.redirect(secure, plain.toString()));
        reject(() -> RadioFeed.redirect(secure, "file:///tmp/demo"));
        reject(() -> RadioFeed.redirect(plain, "//user:pass@station.invalid"));
        for (String url : new String[]{"", "/stream", "https:/missing", "javascript:noop", "content://station.invalid",
                "ftp://station.invalid", "http://station.invalid:65536/", "http://station.invalid:0",
                "https://guest@station.invalid", "http://user:pass@station.invalid:80/path",
                "https://station.invalid/#secret", "http://station.invalid/%0A%0d", "https://station.invalid/a b",
                "https://station.invalid\\limited", "https://station.invalid/" + new String(new char[155]).replace('\0', 'Я')})
            reject(() -> RadioFeed.endpoint(url));
        require(RadioFeed.isAudio("AuDio/Mpeg; charset=UTF-8") && RadioFeed.isAudio("audio/aacp"));
        require(!RadioFeed.isAudio("text/html") && !RadioFeed.isAudio("audio/x-mpegurl"));
        require(RadioFeed.display("a\r\nb").equals("a b"));
        require(RadioFeed.display("http://station.invalid/?signed=1").isEmpty());
    }

    private static void icy() throws Exception {
        ByteArrayOutputStream wire = new ByteArrayOutputStream();
        List<String> titles = new ArrayList<>();
        for (int i = 0; i < 5; i++) {
            wire.write(new byte[]{1,2,3,4});
            appendIcy(wire, i < 2 ? "StreamTitle='Станция 1';StreamUrl='https://ignored.invalid';" :
                    i == 2 ? "" : i == 3 ? "StreamTitle='';" : "streamtitle='A & B';");
        }
        RadioFeed feed = new RadioFeed(new ByteArrayInputStream(wire.toByteArray()) {
            @Override public synchronized int read(byte[] b, int off, int len) {
                return super.read(b, off, Math.min(len, 2));
            }
        }, 4, null, titles::add);
        byte[] result = new byte[25];
        require(feed.readAt(0, result, 1, 21) == 20);
        for (int i = 0; i < 20; i++) require(result[1 + i] == i % 4 + 1);
        require(titles.equals(Arrays.asList("Станция 1", "", "A & B")));
        require(feed.readAt(20, result, 0, 1) == -1);
        require(feed.readAt(3, result, 0, 3) == 3 && result[0] == 4 && result[1] == 1);
        require(titles.size() == 3);
        feed.close();
        require(feed.readAt(0, result, 0, 1) == -1);
        RadioFeed truncated = new RadioFeed(new ByteArrayInputStream(new byte[]{1,2,3,4,2,99}), 4, null, titles::add);
        reject(() -> truncated.readAt(0, result, 0, 6));
        truncated.close();
    }

    private static void cache() throws Exception {
        int span = RadioFeed.HISTORY;
        byte[] bytes = new byte[span + 20000];
        for (int i = 0; i < bytes.length; i++) bytes[i] = (byte) (i * 13 + 7);
        RadioFeed feed = new RadioFeed(new ByteArrayInputStream(bytes), 0, null, title -> { throw new AssertionError(); });
        byte[] temp = new byte[3101];
        require(feed.readAt(-1, temp, 0, 1) == -1);
        require(feed.readAt(Long.MAX_VALUE, temp, 0, 1) == -1);
        require(feed.readAt(0, temp, 0, 0) == 0);
        for (int at = 0; at < bytes.length;) {
            int n = feed.readAt(at, temp, 0, temp.length);
            require(n == Math.min(temp.length, bytes.length - at));
            for (int j = 0; j < n; j++) require(temp[j] == bytes[j + at]);
            at += n;
        }
        require(feed.readAt(0, temp, 0, 1) == -1);
        require(feed.readAt(span - 2, temp, 5, 4) == 4);
        for (int j = 0; j < 4; j++) require(temp[5 + j] == bytes[span - 2 + j]);
        feed.close();
    }

    public static void main(String[] args) throws Exception {
        RadioFeed.Retry disabled = new RadioFeed.Retry(0, 10);
        require(disabled.nextDelay() == -1);
        RadioFeed.Retry twice = new RadioFeed.Retry(2, 3);
        require(twice.nextDelay() == 3000 && twice.nextDelay() == 3000 && twice.nextDelay() == -1);
        try { new RadioFeed.Retry(5, 10); throw new AssertionError(); }
        catch (IllegalArgumentException ok) { }
        endpoints();
        icy();
        cache();
        System.out.println("Radio: endpoints, redirects, split ICY records, EOF and bounded seek cache OK");
    }
}
