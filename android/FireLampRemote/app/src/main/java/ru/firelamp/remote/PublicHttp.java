package ru.firelamp.remote;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.Closeable;
import java.io.EOFException;
import java.io.IOException;
import java.io.InputStream;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.Proxy;
import java.net.Socket;
import java.net.URI;
import java.net.URISyntaxException;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import javax.net.ssl.SSLParameters;
import javax.net.ssl.SSLSocket;
import javax.net.ssl.SSLSocketFactory;
import javax.net.ssl.HttpsURLConnection;

/**
 * One stateless GET to a public destination. Resolve once and connect by validated IP.
 * HttpURLConnection can do a second, unchecked lookup and use global cookies/proxies.
 * The TLS peer name (SNI and certificate validation) stays the original host.
 */
final class PublicHttp implements Closeable {
    enum Kind {
        LOGO("image/png,image/jpeg,image/webp,image/gif"),
        AUDIO("audio/mpeg,audio/aac,audio/aacp,application/octet-stream");
        final String accept;
        Kind(String value) { accept = value; }
    }
    interface Resolver { InetAddress[] resolve(String host) throws IOException; }

    private volatile Socket pending;
    private volatile boolean closed;

    static String host(URL url) throws IOException {
        String host = url.getHost().toLowerCase(Locale.ROOT);
        if (host.startsWith("[") && host.endsWith("]")) host = host.substring(1, host.length() - 1);
        if (host.endsWith(".")) host = host.substring(0, host.length() - 1);
        if (host.length() > 253 || host.contains("%") || host.equals("localhost") ||
                host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".home.arpa") ||
                host.endsWith(".internal") || (!host.contains(".") && !host.contains(":"))) throw new IOException();
        // These are strict numeric literals. Leave all DNS work to the network worker.
        if (host.contains(":")) {
            if (!host.matches("[a-f0-9:.]+")) throw new IOException();
            if (!publicAddress(InetAddress.getByName(host))) throw new IOException();
        } else if (host.matches("[0-9.]+")) {
            if (!host.matches("[0-9]{1,3}(\\.[0-9]{1,3}){3}")) throw new IOException();
            byte[] ip = new byte[4];
            String[] parts = host.split("\\.");
            for (int i = 0; i < parts.length; i++) {
                int n = Integer.parseInt(parts[i]);
                if (n > 255 || !Integer.toString(n).equals(parts[i])) throw new IOException();
                ip[i] = (byte)n;
            }
            if (!publicAddress(InetAddress.getByAddress(ip))) throw new IOException();
        }
        return host;
    }

    static boolean publicAddress(InetAddress address) {
        if (address.isAnyLocalAddress() || address.isLoopbackAddress() || address.isLinkLocalAddress() ||
                address.isSiteLocalAddress() || address.isMulticastAddress()) return false;
        byte[] ip = address.getAddress();
        int a = ip[0] & 255, b = ip[1] & 255, c = ip[2] & 255;
        if (ip.length == 4) {
            return !(a == 0 || a >= 224 || a == 100 && b >= 64 && b <= 127 ||
                    a == 192 && (b == 0 && (c == 0 || c == 2) || b == 88 && c == 99) ||
                    a == 198 && (b == 18 || b == 19 || b == 51 && c == 100) ||
                    a == 203 && b == 0 && c == 113);
        }
        // Only global unicast. Exclude transition tunnels, special and documentation prefixes.
        return ip.length == 16 && (a & 0xe0) == 0x20 &&
                !(a == 0x20 && (b == 2 || b == 1 && (c < 2 || c == 13 && (ip[3] & 255) == 184))) &&
                !(a == 0x3f && b == 0xff && c < 16);
    }

    static InetAddress[] resolve(String host, Resolver resolver) throws IOException {
        InetAddress[] addresses = resolver.resolve(host);
        if (addresses.length == 0) throw new IOException();
        for (InetAddress ip : addresses) if (!publicAddress(ip)) throw new IOException();
        return addresses;
    }

    Response get(URL url, Kind kind) throws IOException {
        if (closed) throw new IOException();
        boolean tls = "https".equalsIgnoreCase(url.getProtocol());
        if ((!tls && (kind != Kind.AUDIO || !"http".equalsIgnoreCase(url.getProtocol()))) ||
                url.getRef() != null || url.getUserInfo() != null) throw new IOException();
        String host = host(url);
        int port = url.getPort() < 0 ? (tls ? 443 : 80) : url.getPort();
        InetAddress[] addresses = resolve(host, InetAddress::getAllByName);
        for (int i = 0; i < addresses.length && i < 3; i++) {
            Socket raw = new Socket(Proxy.NO_PROXY);
            pending = raw;
            try {
                if (closed) throw new IOException();
                raw.connect(new InetSocketAddress(addresses[i], port), 3500);
            } catch (IOException failed) {
                raw.close();
                if (closed || i + 1 >= Math.min(3, addresses.length)) throw failed;
                continue;
            }
            raw.setSoTimeout(kind == Kind.AUDIO ? 11000 : 5500);
            Socket socket = raw;
            if (tls) {
                SSLSocket ssl = (SSLSocket) ((SSLSocketFactory) SSLSocketFactory.getDefault())
                        .createSocket(raw, host, port, true);
                SSLParameters params = ssl.getSSLParameters();
                params.setEndpointIdentificationAlgorithm("HTTPS");
                ssl.setSSLParameters(params);
                ssl.startHandshake();
                socket = ssl;
            }
            socket.getOutputStream().write(request(url, kind));
            return new Response(new BufferedInputStream(socket.getInputStream(), 16384), kind == Kind.AUDIO);
        }
        throw new IOException();
    }

    static byte[] request(URL url, Kind kind) throws IOException {
        try {
            URI uri = new URI(url.toURI().toASCIIString());
            String path = uri.getRawPath();
            if (path == null || path.isEmpty()) path = "/";
            if (uri.getRawQuery() != null) path += "?" + uri.getRawQuery();
            String request = "GET " + path + " HTTP/1.1\r\nHost: " + uri.getRawAuthority() +
                    "\r\nUser-Agent: FireLampRemote/1.2\r\nAccept: " + kind.accept +
                    "\r\nAccept-Encoding: identity\r\nConnection: close\r\n" +
                    (kind == Kind.AUDIO ? "Icy-MetaData: 1\r\n" : "") + "\r\n";
            return request.getBytes(StandardCharsets.US_ASCII);
        } catch (URISyntaxException bad) { throw new IOException(); }
    }

    @Override public void close() {
        closed = true;
        Socket socket = pending;
        if (socket != null) try { socket.close(); } catch (IOException ignored) {}
    }

    private static String line(InputStream input, int limit) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        while (out.size() < limit) {
            int b = input.read();
            if (b == '\r') {
                if (input.read() != '\n') throw new IOException();
                return new String(out.toByteArray(), StandardCharsets.ISO_8859_1);
            }
            if (b < 32 && b != '\t') throw new IOException();
            out.write(b);
        }
        throw new IOException();
    }

    static final class Response {
        final int status;
        final Map<String,String> headers = new HashMap<>();
        final InputStream body;
        final long length;

        // The platform already strips chunk framing on fixed-directory requests.
        Response(HttpsURLConnection directory) throws IOException {
            status = directory.getResponseCode();
            String encoding = directory.getContentEncoding();
            if (encoding != null && !"identity".equalsIgnoreCase(encoding)) throw new IOException();
            headers.put("content-type", directory.getContentType());
            length = directory.getContentLengthLong();
            body = status == 200 ? directory.getInputStream() : null;
        }

        Response(InputStream in, boolean audio) throws IOException {
            String statusLine = line(in, 1024);
            int at = statusLine.indexOf(' ');
            if (at < 0 || !("HTTP/1.1".equals(statusLine.substring(0, at)) ||
                    "HTTP/1.0".equals(statusLine.substring(0, at)) ||
                    audio && "ICY".equals(statusLine.substring(0, at)))) throw new IOException();
            String code = statusLine.substring(at + 1).split(" ", 2)[0];
            if (!code.matches("[0-9]{3}")) throw new IOException();
            status = Integer.parseInt(code);
            int left = 24576;
            for (;;) {
                String header = line(in, Math.min(8192, left));
                if (header.isEmpty()) break;
                left -= header.length() + 2;
                int colon = header.indexOf(':');
                if (colon < 1) throw new IOException();
                String name = header.substring(0, colon).toLowerCase(Locale.ROOT);
                String value = header.substring(colon + 1).trim();
                switch (name) {
                    case "content-type": case "content-length": case "content-encoding":
                    case "transfer-encoding": case "location": case "icy-metaint": case "icy-charset":
                        if (headers.put(name, value) != null) throw new IOException();
                        break;
                }
            }
            String encoding = headers.get("content-encoding");
            String transfer = headers.get("transfer-encoding");
            String size = headers.get("content-length");
            if (encoding != null && !"identity".equalsIgnoreCase(encoding) ||
                    transfer != null && (size != null || !"chunked".equalsIgnoreCase(transfer))) throw new IOException();
            if (size != null && !size.matches("[0-9]{1,18}")) throw new IOException();
            length = size == null ? -1 : Long.parseLong(size);
            body = transfer == null ? in : new Chunks(in);
        }

        byte[] bytes(int max) throws IOException {
            if (body == null || length > max) throw new IOException();
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[8192];
            while (length < 0 || out.size() < length) {
                int n = body.read(buffer, 0, length < 0 ? buffer.length :
                        (int)Math.min(buffer.length, length - out.size()));
                if (n < 0) break;
                if (n == 0 || out.size() + n > max) throw new IOException();
                out.write(buffer, 0, n);
            }
            if (out.size() == 0 || length >= 0 && out.size() != length) throw new IOException();
            return out.toByteArray();
        }
    }

    /** Remove chunk framing before ICY parsing or payload limits. The connection is never reused. */
    private static final class Chunks extends InputStream {
        private final InputStream source;
        private final byte[] one = new byte[1];
        private long remaining;
        private boolean first = true, done;
        Chunks(InputStream source) { this.source = source; }
        @Override public int read() throws IOException {
            return read(one, 0, 1) < 0 ? -1 : one[0] & 255;
        }
        @Override public int read(byte[] data, int off, int len) throws IOException {
            if (len == 0) return 0;
            if (done) return -1;
            if (remaining == 0) {
                if (!first && !line(source, 2).isEmpty()) throw new IOException();
                first = false;
                String hex = line(source, 1024).split(";", 2)[0];
                if (!hex.matches("[0-9a-fA-F]{1,15}")) throw new IOException();
                remaining = Long.parseLong(hex, 16);
                if (remaining == 0) { done = true; return -1; }
            }
            int n = source.read(data, off, (int)Math.min(len, remaining));
            if (n <= 0) throw new EOFException();
            remaining -= n;
            return n;
        }
        @Override public void close() throws IOException { source.close(); }
    }
}
