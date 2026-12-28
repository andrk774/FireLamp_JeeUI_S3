package ru.firelamp.remote;

import android.content.res.AssetManager;
import android.net.Uri;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.Collections;
import java.util.HashMap;
import java.util.Map;

final class AssetClient extends WebViewClient {
    static final String HOME="https://app.local/index.html";
    private static final String POLICY="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; "+
            "img-src 'self' data:; connect-src 'none'; object-src 'none'; frame-src 'none'; "+
            "frame-ancestors 'none'; base-uri 'none'; form-action 'none'; worker-src 'none'";
    private final AssetManager assets;

    AssetClient(AssetManager assets) { this.assets=assets; }

    private static boolean local(Uri uri) {
        return "https".equals(uri.getScheme()) && "app.local".equals(uri.getEncodedAuthority());
    }

    @Override public boolean shouldOverrideUrlLoading(WebView view,WebResourceRequest request) {
        Uri uri=request.getUrl();
        return !request.isForMainFrame() || !"GET".equals(request.getMethod()) || !local(uri) ||
                !"/index.html".equals(uri.getEncodedPath()) || uri.getEncodedQuery()!=null;
    }

    private static String type(String path) {
        if(path.equals("/index.html")) return "text/html";
        if(path.endsWith(".css"))return "text/css";
        if(path.endsWith(".js"))return "application/javascript";
        if(path.endsWith(".json"))return "application/json";
        if(path.endsWith(".svg"))return "image/svg+xml";
        if(path.endsWith(".png"))return "image/png";
        if(path.endsWith(".jpg")||path.endsWith(".jpeg"))return "image/jpeg";
        if(path.endsWith(".webp"))return "image/webp";
        if(path.endsWith(".woff2"))return "font/woff2";
        if(path.endsWith(".woff"))return "font/woff";
        if(path.endsWith(".ttf"))return "font/ttf";
        return null;
    }

    private static WebResourceResponse blocked(){
        return new WebResourceResponse("text/plain","UTF-8",403,"Forbidden", Collections.emptyMap(),
                new ByteArrayInputStream(new byte[0]));
    }

    @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
        Uri uri=request.getUrl();
        String path=uri.getEncodedPath();
        if (!"GET".equals(request.getMethod()) || !local(uri) || path==null || path.length()>512 ||
                !path.matches("/[a-zA-Z0-9_-][a-zA-Z0-9._/-]*") || path.contains("..") ||
                path.contains("//") || (request.isForMainFrame() && !path.equals("/index.html")))return blocked();
        String mime=type(path);
        if(mime==null)return blocked();
        Map<String,String> headers=new HashMap<>();
        headers.put("Content-Security-Policy",POLICY);
        headers.put("Cache-Control","no-store");
        headers.put("X-Content-Type-Options","nosniff");
        headers.put("Referrer-Policy","no-referrer");
        try{
            return new WebResourceResponse(mime,mime.startsWith("image/")||mime.startsWith("font/")?null:"UTF-8",
                    200,"OK",headers,assets.open(path.substring(1),AssetManager.ACCESS_STREAMING));
        }catch(IOException ignored){return blocked();}
    }
}
