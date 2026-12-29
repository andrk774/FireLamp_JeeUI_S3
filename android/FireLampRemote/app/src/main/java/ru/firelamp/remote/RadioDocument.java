package ru.firelamp.remote;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.webkit.WebView;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import org.json.JSONObject;

/** One user-selected, temporary document grant. Never accept a path or URI from JS. */
final class RadioDocument {
    static final int PICK = 41;
    private static final int LIMIT = 65536;
    private String pending;
    boolean busy(){return pending!=null;}

    void start(Activity host, WebView view, boolean save, String text) {
        if (pending != null || !view.hasWindowFocus() || !AssetClient.HOME.equals(view.getUrl())) return;
        if (save && (text == null || !text.startsWith("#EXTM3U\n") || text.length()>8192 ||
                text.contains("?") || text.contains("\r") || text.contains("\0"))) return;
        pending = save ? text : "";
        Intent picker = new Intent(save ? Intent.ACTION_CREATE_DOCUMENT : Intent.ACTION_OPEN_DOCUMENT)
                .addCategory(Intent.CATEGORY_OPENABLE).putExtra(Intent.EXTRA_LOCAL_ONLY, true);
        if (save) picker.setType("audio/x-mpegurl").putExtra(Intent.EXTRA_TITLE, "FireLamp.m3u");
        else picker.setType("*/*").putExtra(Intent.EXTRA_MIME_TYPES, new String[]{
                "audio/x-mpegurl", "audio/mpegurl", "application/x-mpegurl",
                "application/vnd.apple.mpegurl", "text/plain", "application/octet-stream"});
        try { host.startActivityForResult(picker, PICK); }
        catch (RuntimeException missing) { pending = null; reply(view, "error", ""); }
    }

    private static void reply(WebView view, String status, String text) {
        String quoted = JSONObject.quote(text).replace("\u2028", "\\u2028").replace("\u2029", "\\u2029");
        view.post(() -> {
            if (view.isAttachedToWindow() && AssetClient.HOME.equals(view.getUrl()))
                view.evaluateJavascript("window.radioFileResult&&window.radioFileResult('" + status + "'," + quoted + ")", null);
        });
    }

    void result(Activity host, WebView view, int result, Intent intent) {
        String text = pending;
        pending = null;
        if (text == null || view == null) return;
        if (result != Activity.RESULT_OK) { reply(view, "cancel", ""); return; }
        Uri uri = intent == null ? null : intent.getData();
        if (uri == null || !"content".equals(uri.getScheme())) { reply(view, "error", ""); return; }
        new Thread(() -> {
            try {
                if (text.isEmpty()) {
                    try (InputStream input = host.getContentResolver().openInputStream(uri)) {
                        if (input == null) throw new IOException();
                        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
                        byte[] block = new byte[4096];
                        for (int n; (n = input.read(block)) != -1;) {
                            if (n == 0 || bytes.size()+n > LIMIT) throw new IOException();
                            bytes.write(block, 0, n);
                        }
                        String data = StandardCharsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(bytes.toByteArray())).toString();
                        if (data.indexOf(0) >= 0) throw new IOException();
                        reply(view, "read", data);
                    }
                } else {
                    try (OutputStream output = host.getContentResolver().openOutputStream(uri, "wt")) {
                        if (output == null) throw new IOException();
                        output.write(text.getBytes(StandardCharsets.UTF_8));
                    }
                    reply(view, "saved", "");
                }
            } catch (RuntimeException | IOException failure) { reply(view, "error", ""); }
        }, "Radio playlist").start();
    }
}
