package ru.firelamp.remote;

import java.io.BufferedInputStream;
import java.io.Closeable;
import java.io.EOFException;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URI;
import java.net.URISyntaxException;
import java.net.URL;
import java.nio.ByteBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.util.Locale;

/** One live HTTP response. ICY framing is removed before passing bytes to the media framework. */
final class RadioFeed implements Closeable {
    interface Listener { void title(String value); }
    static final int HISTORY = 256 * 1024;
    private final byte[] history = new byte[HISTORY];
    private final byte[] metadata = new byte[255 * 16];
    private final Listener listener;
    private final InputStream source;
    private final int interval;
    private final Charset charset;
    // Read by the player's status request. Never take the decoder lock to sample usage.
    volatile long end;

    static float gain(int volume, int trim) {
        return Math.min(1f, volume / 100f * (float) Math.pow(10, trim / 20.0));
    }

    static final class Retry {
        private int left;
        private final int seconds;
        Retry(int attempts, int seconds) {
            if (attempts < 0 || attempts > 4 || seconds < 3 || seconds > 60)
                throw new IllegalArgumentException();
            this.left = attempts;
            this.seconds = seconds;
        }
        int nextDelay() {
            if (left == 0) return -1;
            --left;
            return seconds * 1000;
        }
    }

    static final class Backup {
        private final URL alternate;
        private volatile boolean used;
        Backup(URL primary, String other, boolean catalog) throws IOException {
            alternate = other == null ? null : endpoint(other);
            if (alternate == null) return;
            if (catalog) PublicHttp.host(alternate);
            if (alternate.toExternalForm().equals(primary.toExternalForm()) ||
                    ("https".equalsIgnoreCase(primary.getProtocol()) &&
                    !"https".equalsIgnoreCase(alternate.getProtocol()))) throw new IOException();
        }
        boolean used() { return used; }
        boolean advance() {
            if (used || alternate == null) return false;
            used = true;
            return true;
        }
        URL select(URL primary) { return used ? alternate : primary; }
    }
    private int untilTag;
    private String last = "";
    private volatile boolean closed;

    static URL endpoint(String value) throws IOException {
        return endpoint(value, 320);
    }

    private static URL endpoint(String value, int limit) throws IOException {
        if (value == null || value.length() > limit || value.getBytes(StandardCharsets.UTF_8).length > limit ||
                value.indexOf('\\') >= 0 || value.matches("(?is).*%(0a|0d|00).*")) throw new IOException();
        try {
            URI uri = new URI(value);
            int port = uri.getPort();
            if (!("https".equalsIgnoreCase(uri.getScheme()) || "http".equalsIgnoreCase(uri.getScheme()))
                    || uri.getHost() == null || uri.getRawUserInfo() != null || uri.getRawFragment() != null
                    || uri.getRawAuthority().endsWith(":") || port == 0 || port > 65535) throw new IOException();
            return uri.toURL();
        } catch (URISyntaxException | IllegalArgumentException invalid) {
            throw new IOException();
        }
    }

    static URL redirect(URL previous, String location) throws IOException {
        if (location == null || location.isEmpty() || location.length() > 2048) throw new IOException();
        URL next = endpoint(new URL(previous, location).toExternalForm(), 2048);
        if ("https".equalsIgnoreCase(previous.getProtocol()) &&
                !"https".equalsIgnoreCase(next.getProtocol())) throw new IOException();
        return next;
    }

    /** Separate from LocalHttp. No device credentials, cookies, or caller-supplied headers. */
    static final class Connection implements Closeable {
        private volatile HttpURLConnection current;
        private volatile PublicHttp internet;
        private volatile RadioFeed response;
        private volatile boolean cancelled;

        RadioFeed open(URL url, Listener listener, boolean catalog) throws IOException {
            if (catalog) return openPublic(url, listener);
            for (int hop = 0; hop <= 5; hop++) {
                HttpURLConnection http = (HttpURLConnection) url.openConnection();
                current = http;
                boolean retain = false;
                try {
                    if (cancelled) throw new IOException();
                    http.setConnectTimeout(8500);
                    http.setReadTimeout(11000);
                    http.setUseCaches(false);
                    http.setInstanceFollowRedirects(false);
                    http.setAllowUserInteraction(false);
                    http.setRequestProperty("Icy-MetaData", "1");
                    http.setRequestProperty("Accept-Encoding", "identity");
                    http.setRequestProperty("Accept", "audio/mpeg,audio/aac,audio/aacp,application/octet-stream");
                    int code = http.getResponseCode();
                    if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
                        url = redirect(url, http.getHeaderField("Location"));
                        continue;
                    }
                    if (cancelled || code != 200 || !isAudio(http.getContentType())) throw new IOException();
                    RadioFeed feed = accept(http.getInputStream(), http.getHeaderField("icy-metaint"),
                            http.getHeaderField("icy-charset"), listener);
                    retain = true;
                    return feed;
                } finally {
                    if (!retain) http.disconnect();
                }
            }
            throw new IOException();
        }

        private RadioFeed openPublic(URL url, Listener listener) throws IOException {
            for (int hop = 0; hop <= 5; hop++) {
                PublicHttp http = new PublicHttp();
                internet = http;
                boolean retain = false;
                try {
                    if (cancelled) throw new IOException();
                    // A fresh, address-pinned connection on every hop, including HTTP stations.
                    PublicHttp.Response result = http.get(url, PublicHttp.Kind.AUDIO);
                    int code = result.status;
                    if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
                        url = redirect(url, result.headers.get("location"));
                        continue;
                    }
                    if (cancelled || code != 200 || !isAudio(result.headers.get("content-type"))) throw new IOException();
                    RadioFeed feed = accept(result.body, result.headers.get("icy-metaint"),
                            result.headers.get("icy-charset"), listener);
                    retain = true;
                    return feed;
                } finally { if (!retain) http.close(); }
            }
            throw new IOException();
        }

        private RadioFeed accept(InputStream source, String interval, String encoding, Listener listener)
                throws IOException {
            int n = 0;
            if (interval != null) {
                try { n = Integer.parseInt(interval.trim()); }
                catch (NumberFormatException bad) { throw new IOException(); }
                if (n < 0) throw new IOException();
            }
            RadioFeed feed = new RadioFeed(new BufferedInputStream(source, 16384), n, encoding, listener);
            response = feed;
            if (cancelled) { feed.close(); throw new IOException(); }
            return feed;
        }

        @Override public void close() {
            cancelled = true;
            RadioFeed input = response;
            if (input != null) input.closed = true;
            HttpURLConnection http = current;
            if (http != null) http.disconnect();
            PublicHttp outside = internet;
            if (outside != null) outside.close();
        }
    }

    static boolean isAudio(String mime) {
        if (mime == null) return true;
        switch (mime.split(";", 2)[0].trim().toLowerCase(Locale.ROOT)) {
            case "audio/mpeg": case "audio/mp3": case "audio/x-mpeg": case "audio/mpeg3":
            case "audio/aac": case "audio/aacp": case "audio/x-aac": case "audio/aac+":
            case "application/octet-stream": return true;
            default: return false;
        }
    }

    RadioFeed(InputStream input, int interval, String encoding, Listener listener) {
        this.listener = listener;
        this.source = input;
        this.interval = this.untilTag = interval;
        Charset declared = null;
        if ("windows-1251".equalsIgnoreCase(encoding) || "cp1251".equalsIgnoreCase(encoding)) {
            try { declared = Charset.forName("windows-1251"); } catch (IllegalArgumentException ignored) {}
        } else if ("iso-8859-1".equalsIgnoreCase(encoding)) declared = StandardCharsets.ISO_8859_1;
        charset = declared;
    }

    static String display(String input) {
        if (input == null) return "";
        String value = input.replaceAll("[\\p{Cc}\\p{Cf}]+", " ").trim();
        if (value.contains("://")) return "";
        if (value.length() <= 128) return value;
        return value.substring(0, Character.isHighSurrogate(value.charAt(127)) ? 127 : 128);
    }

    private void tag() throws IOException {
        int count = source.read();
        if (count == -1) throw new EOFException();
        untilTag = interval;
        if (count == 0) return;
        int len = count * 16;
        for (int i = 0; i < len;) {
            int got = source.read(metadata, i, len - i);
            if (got <= 0) throw new EOFException();
            i += got;
        }
        String text;
        if (charset != null) text = new String(metadata, 0, len, charset);
        else {
            try { text = StandardCharsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(metadata, 0, len)).toString(); }
            catch (CharacterCodingException ignored) {
                text = new String(metadata, 0, len, StandardCharsets.ISO_8859_1);
            }
        }
        int from = text.toLowerCase(Locale.ROOT).indexOf("streamtitle='");
        if (from < 0) return;
        from += 13;
        int stop = text.indexOf("';", from);
        if (stop < from) return;
        String next = display(text.substring(from, stop));
        if (!last.equals(next)) {
            last = next;
            listener.title(next);
        }
    }

    private int pull() throws IOException {
        if (closed) return -1;
        if (interval != 0 && untilTag == 0) tag();
        int index = (int) (end % HISTORY);
        int max = Math.min(HISTORY - index, 8192);
        if (interval > 0) max = Math.min(max, untilTag);
        int n = source.read(history, index, max);
        if (n < 1) return -1;
        end += n;
        if (interval > 0) untilTag -= n;
        return n;
    }

    // MediaPlayer probes a few different offsets when choosing a decoder.
    // Allow bounded rewind within the stream, without saving audio to disk.
    synchronized int readAt(long position, byte[] dst, int offset, int size) throws IOException {
        if (closed || position < 0 || position < end - HISTORY || position > end + HISTORY / 2 ||
                offset < 0 || size < 0 || offset > dst.length - size) return -1;
        if (size == 0) return 0;
        // Android's format sniffers can expect a complete header, even if an ICY
        // metadata block or the circular buffer boundary splits that header.
        int requested = Math.min(size, 65536);
        while (position + requested > end) if (pull() < 0) break;
        if (position >= end) return -1;
        int pos = (int) (position % HISTORY);
        int bytes = (int) Math.min(requested, end - position);
        int first = Math.min(HISTORY - pos, bytes);
        System.arraycopy(history, pos, dst, offset, first);
        if (bytes > first) System.arraycopy(history, 0, dst, offset + first, bytes - first);
        return bytes;
    }

    @Override public void close() throws IOException {
        closed = true;
        source.close();
    }
}
