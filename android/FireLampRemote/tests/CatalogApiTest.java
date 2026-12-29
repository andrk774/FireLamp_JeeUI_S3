package ru.firelamp.remote;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.net.InetAddress;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import javax.net.ssl.HttpsURLConnection;

/** In-memory HTTP fixtures only. No live DNS, connections, stations or playback. */
public final class CatalogApiTest {
    private static final String ROOT = "https://de1.api.radio-browser.info/json/";
    private static final String ID = "00112233-4455-6677-8899-aabbccddeeff";
    private interface Attempt { void run() throws IOException; }
    private static void reject(Attempt method) {
        try { method.run(); } catch (IOException expected) { return; }
        throw new AssertionError("unexpected acceptance");
    }
    private static void check(boolean ok) { if (!ok) throw new AssertionError(); }
    private static PublicHttp.Response response(String wire) throws IOException {
        return new PublicHttp.Response(new ByteArrayInputStream(wire.getBytes(StandardCharsets.ISO_8859_1)), false);
    }

    private static void urls() throws Exception {
        for (String path : new String[]{"stations/search?name=%D0%A2&countrycode=RU&tag=local&limit=40",
                "stations/search?language=russian&languageExact=true&codec=MP3",
                "stations/search?geo_lat=55.1&geo_long=56&geo_distance=10&has_geo_info=true&codec=AAC&bitrateMin=32",
                "stations/byuuid/" + ID, "stations/byuuid?uuids=" + ID + "%2C" + ID, "url/" + ID,
                "countries?order=stationcount&reverse=true", "tags?hidebroken=true", "states", "servers"}) {
            check(CatalogApi.endpoint(ROOT + path, false).toString().equals(ROOT + path));
        }
        for (String mirror : new String[]{"all","fi1","de2","fr10"}) {
            CatalogApi.endpoint(ROOT.replace("de1", mirror) + "servers", false);
        }
        for (String path : new String[]{"stations", "stations/byuuid", "stations/byuuid/" + ID + "/a",
                "stations/byuuid?uuids=" + ID + "&secret=x", "stations/byuuid?uuids=yes", "url",
                "servers/../stations", "tags?secret=x", "states#test", "servers/%2e%2e", "stations/search?limit=1&limit=2",
                "stations/search?name=x%0Dbar", "stations/search?name=y%00", "stations/search?Authorization=query"}) {
            reject(() -> CatalogApi.endpoint(ROOT + path, false));
        }
        for (String root : new String[]{ROOT.replace("https:", "http:"),ROOT.replace("de1", "demo"),
                ROOT.replace(".info/", ".info.other/"),ROOT.replace("de1", "guest@de1"),
                ROOT.replace(".info/",".info:8443/"), ROOT.replace("de1", "x.y")}) {
            reject(() -> CatalogApi.endpoint(root + "countries", false));
        }
        String raw = ROOT+"stations/search?name=x&limit=12";
        reject(() -> CatalogApi.open("https://icons.invalid/art.png"));
        HttpsURLConnection api = CatalogApi.open(raw);
        check(api.getURL().toString().equals(raw) && "GET".equals(api.getRequestMethod()));
        check(!api.getInstanceFollowRedirects() && !api.getUseCaches() && !api.getAllowUserInteraction());
        check(api.getConnectTimeout()==3500 && api.getReadTimeout()==5500);
        check("FireLampRemote/1.2".equals(api.getRequestProperty("User-Agent")));
        check("application/json".equals(api.getRequestProperty("Accept")));
        check(api.getRequestProperty("Cookie")==null && api.getRequestProperty("Authorization")==null);
        api.disconnect(); // Configuration only. No HTTP request.
        URL icon = CatalogApi.endpoint("https://img.invalid/art?v=12",true);
        String wire = new String(PublicHttp.request(icon,PublicHttp.Kind.LOGO), StandardCharsets.US_ASCII);
        check(wire.startsWith("GET /art?v=12 HTTP/1.1\r\nHost: img.invalid\r\n"));
        check(wire.contains("User-Agent: FireLampRemote/1.2\r\n") && wire.endsWith("\r\n\r\n"));
        check(!wire.contains("Cookie") && !wire.contains("Authorization") && !wire.contains("Icy-MetaData"));
        check(new String(PublicHttp.request(icon, PublicHttp.Kind.AUDIO), StandardCharsets.US_ASCII).contains("Icy-MetaData: 1"));
    }

    private static void destinations() throws Exception {
        for (String addr : new String[]{"localhost","test.localhost","printer.local","test.home.arpa","router.internal",
                "127.0.0.1","127.1","0177.0.0.1","2130706433","0.0.0.0","10.44.66.1","100.64.0.1",
                "169.254.169.254","172.31.0.1","192.168.5.20","192.0.2.1","198.18.1.2","203.0.113.3",
                "224.0.0.4","255.255.255.255","[::1]","[::]","[fe80::1]","[::ffff:192.168.0.2]",
                "[fc00::1]","[2002:a00:1::]","[2001:db8::1]","[64:ff9b::a00:1]"}) {
            reject(() -> CatalogApi.endpoint("https://" + addr + "/icon.png", true));
            if ("127.1".equals(addr)) { reject(() -> RadioFeed.endpoint("http://" + addr + "/live")); continue; }
            // LAN is still valid for manual stations, including the parser shared with catalog playback.
            URL manual = RadioFeed.endpoint("http://" + addr + "/live");
            reject(() -> PublicHttp.host(manual));
            URL redirect = RadioFeed.redirect(RadioFeed.endpoint("https://fixture.invalid/"),"//" + addr + "/live");
            reject(() -> PublicHttp.host(redirect));
        }
        for (String url : new String[]{"https://user:pass@img.invalid/logo", "http://img.invalid/logo",
                "https://img.invalid/logo#foo","data:image/png;base64,QQ==","content://img.invalid/logo"})
            reject(() -> CatalogApi.endpoint(url, true));
        URL logo = CatalogApi.endpoint("https://img.invalid/art?size=20", true);
        InetAddress publicIp = InetAddress.getByAddress(new byte[]{8,8,4,4});
        InetAddress local = InetAddress.getByAddress(new byte[]{10,0,0,1});
        check(PublicHttp.resolve(logo.getHost(), h -> new InetAddress[]{publicIp})[0] == publicIp);
        reject(() -> PublicHttp.resolve(logo.getHost(), h -> new InetAddress[]{publicIp, local}));
        reject(() -> PublicHttp.resolve(logo.getHost(), h -> new InetAddress[]{}));
        check(PublicHttp.host(new URL("https://[2606:4700::1111]/")).contains("2606"));
    }

    private static void bodies() throws Exception {
        String json = "HTTP/1.1 200 OK\r\nContent-Type: application/json; charset=utf-8\r\n";
        String chunks = json + "Transfer-Encoding: chunked\r\n\r\n";
        check("[]".equals(CatalogApi.json(response(json + "Content-Length: 2\r\n\r\n[]"))));
        check("[{}]".equals(CatalogApi.json(response(chunks + "1;v=2\r\n[\r\n3\r\n{}]\r\n0\r\n\r\n"))));
        reject(() -> CatalogApi.json(response(chunks + "3\r\n[]")));
        reject(() -> CatalogApi.json(response(chunks + "zz\r\n[]")));
        reject(() -> CatalogApi.json(response(json + "Content-Length: 409601\r\n\r\n[]")));
        reject(() -> CatalogApi.json(response(json + "Content-Length: 3\r\n\r\n[]")));
        reject(() -> CatalogApi.json(response(json + "Content-Length: 2\r\nTransfer-Encoding: chunked\r\n\r\n[]")));
        reject(() -> CatalogApi.json(response(json + "Content-Encoding: gzip\r\n\r\n[]")));
        reject(() -> CatalogApi.json(response(json + "\r\n<html/>")));
        reject(() -> CatalogApi.json(response(json.replace("200 OK","302 Found") + "Location: /other\r\n\r\n[]")));
        char[] large = new char[CatalogApi.MAX_JSON + 1];
        Arrays.fill(large, ' ');
        large[0]='['; large[large.length-1]=']';
        reject(() -> CatalogApi.json(response(json + "\r\n" + new String(large))));
        String raster = "HTTP/1.0 200 OK\r\nContent-Type: image/png\r\n";
        String png = "\u0089PNG\r\n\u001a\n0000";
        check(CatalogApi.logo(response(raster + "\r\n" + png)).length == 12);
        reject(() -> CatalogApi.logo(response(raster + "\r\n<svg></svg>\n")));
        reject(() -> CatalogApi.logo(response(raster.replace("png","svg+xml") + "\r\n" + png)));
        reject(() -> CatalogApi.logo(response(raster + "Content-Length: 98305\r\n\r\n" + png)));
        reject(() -> response("ICY 200 OK\r\n\r\n"));
        PublicHttp.Response icy = new PublicHttp.Response(new ByteArrayInputStream(
                "ICY 200 OK\r\nicy-metaint: 4\r\n\r\n".getBytes(StandardCharsets.US_ASCII)), true);
        check("4".equals(icy.headers.get("icy-metaint")));
    }

    public static void main(String[] args) throws Exception {
        urls();
        destinations();
        bodies();
        System.out.println("Catalog: allowlist, public IPs, DNS, redirects, chunked replies, MIME and size checks OK");
    }
}
