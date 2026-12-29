package ru.firelamp.remote;

import java.io.IOException;
import java.net.URI;
import java.net.URISyntaxException;
import java.net.URL;
import java.net.URLDecoder;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import javax.net.ssl.HttpsURLConnection;

/** Read-only Radio Browser endpoints and bounded binary artwork. No access to lamp secrets. */
final class CatalogApi {
    static final int MAX_JSON = 400 * 1024, MAX_LOGO = 96 * 1024;
    private static final String UUID = "[0-9a-fA-F]{8}-(?:[0-9a-fA-F]{4}-){3}[0-9a-fA-F]{12}";
    private static final Set<String> FIELDS = new HashSet<>(Arrays.asList(
            "name", "countrycode", "state", "tag", "language", "languageExact", "order", "reverse", "hidebroken", "has_geo_info",
            "geo_lat", "geo_long", "geo_distance", "limit", "offset", "codec", "is_https", "bitrateMin", "bitrateMax"));

    static URL endpoint(String raw, boolean logo) throws IOException {
        if (raw == null || raw.isEmpty() || raw.length() > (logo ? 2048 : 4096) ||
                raw.matches("(?is).*%(0a|0d|00).*")) throw new IOException();
        try {
            URI u = new URI(raw);
            if (!"https".equalsIgnoreCase(u.getScheme()) || u.getHost() == null ||
                    u.getRawUserInfo() != null || u.getRawFragment() != null ||
                    u.getRawAuthority().endsWith(":") || (u.getPort() != -1 && u.getPort() != 443))
                throw new IOException();
            URL url = u.toURL();
            String host = PublicHttp.host(url);
            if (logo) return url;
            if (!host.equalsIgnoreCase(u.getHost()) ||
                    !host.matches("(all|[a-z]{2}[0-9]+)\\.api\\.radio-browser\\.info")) throw new IOException();
            String path = u.getRawPath(), query = u.getRawQuery();
            if (path.matches("/json/(stations/byuuid|url)/" + UUID)) {
                if (query != null) throw new IOException();
            } else if (path.equals("/json/stations/byuuid")) {
                if (query == null || !query.startsWith("uuids=")) throw new IOException();
                String[] ids = URLDecoder.decode(query.substring(6), "UTF-8").split(",", -1);
                if (ids.length > 100) throw new IOException();
                for (String id : ids) if (!id.matches(UUID)) throw new IOException();
            } else {
                switch (path) {
                    case "/json/stations/search": case "/json/countries": case "/json/servers":
                    case "/json/states": case "/json/tags": break;
                    default: throw new IOException();
                }
                Set<String> seen = new HashSet<>();
                if (query != null && !query.isEmpty()) for (String pair : query.split("&", -1)) {
                    int i = pair.indexOf('=');
                    if (i < 1) throw new IOException();
                    String key = pair.substring(0, i);
                    if (!FIELDS.contains(key) || !seen.add(key)) throw new IOException();
                }
            }
            return url;
        } catch (URISyntaxException | IllegalArgumentException e) { throw new IOException(); }
    }

    static String type(PublicHttp.Response result) {
        String value = result.headers.get("content-type");
        return value == null ? "" : value.split(";", 2)[0].trim().toLowerCase(Locale.ROOT);
    }

    // Use Android's ProxySelector and default TLS verifier only for the fixed, validated
    // directory. Playback and images stay on the address-pinned PublicHttp transport.
    static HttpsURLConnection open(String raw) throws IOException {
        HttpsURLConnection connection = (HttpsURLConnection) endpoint(raw, false).openConnection();
        connection.setRequestMethod("GET");
        connection.setAllowUserInteraction(false);
        connection.setInstanceFollowRedirects(false);
        connection.setUseCaches(false);
        connection.setConnectTimeout(3500);
        connection.setReadTimeout(5500);
        connection.setRequestProperty("User-Agent", "FireLampRemote/1.2");
        connection.setRequestProperty("Accept", "application/json");
        connection.setRequestProperty("Accept-Encoding", "identity");
        return connection;
    }

    static String json(PublicHttp.Response result) throws IOException {
        if (result.status != 200 || !type(result).equals("application/json")) throw new IOException();
        String value = StandardCharsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(result.bytes(MAX_JSON))).toString();
        String clean = value.trim();
        if (!(clean.startsWith("[") && clean.endsWith("]") || clean.startsWith("{") && clean.endsWith("}")))
            throw new IOException();
        return value;
    }

    static byte[] logo(PublicHttp.Response result) throws IOException {
        if (result.status != 200) throw new IOException();
        String mime = type(result);
        if (!mime.matches("image/(png|jpeg|webp|gif)")) throw new IOException();
        byte[] bytes = result.bytes(MAX_LOGO);
        if (bytes.length < 12) throw new IOException();
        String header = new String(bytes, 0, 12, StandardCharsets.ISO_8859_1);
        switch (mime) {
            case "image/png": if (header.startsWith("\u0089PNG\r\n\u001a\n")) return bytes; break;
            case "image/jpeg": if (header.startsWith("\u00ff\u00d8\u00ff")) return bytes; break;
            case "image/gif": if (header.startsWith("GIF87a") || header.startsWith("GIF89a")) return bytes; break;
            case "image/webp": if (header.startsWith("RIFF") && header.endsWith("WEBP")) return bytes; break;
        }
        throw new IOException();
    }
}
