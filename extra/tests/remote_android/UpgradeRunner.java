package ru.firelamp.upgrade;

import android.app.Activity;
import android.app.Instrumentation;
import android.app.SearchManager;
import android.content.ComponentName;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.os.SystemClock;
import android.util.Log;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebView;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.TimeUnit;

/** Test-only APK, signed by the disposable key used to build each revision. */
public final class UpgradeRunner extends Instrumentation {
    private static final String APP = "ru.firelamp.remote";
    private static final String HOME = "https://app.local/index.html";
    private String step;
    private Activity activity;

    @Override public void onCreate(Bundle args) {
        super.onCreate(args);
        step = args.getString("step", "check");
        start();
    }

    private static WebView browser(View v) {
        if (v instanceof WebView) return (WebView)v;
        if (v instanceof ViewGroup) {
            ViewGroup group = (ViewGroup)v;
            for (int i = 0; i < group.getChildCount(); i++) {
                WebView found = browser(group.getChildAt(i));
                if (found != null) return found;
            }
        }
        return null;
    }

    // Only fixed test scripts run here. Never forward arbitrary input or return
    // a WebView's contents to instrumentation logs.
    private void expect(String label, String script) throws InterruptedException {
        Log.i("FireLampTest", "Checking " + label);
        long end = SystemClock.elapsedRealtime() + 30000;
        while (SystemClock.elapsedRealtime() < end) {
            ArrayBlockingQueue<Boolean> answer = new ArrayBlockingQueue<>(1);
            runOnMainSync(() -> {
                WebView w = browser(activity.getWindow().getDecorView());
                if (w == null || !HOME.equals(w.getUrl())) {
                    answer.offer(false);
                    return;
                }
                w.evaluateJavascript("(()=>{" + script + "})()", v -> answer.offer("true".equals(v)));
            });
            if (Boolean.TRUE.equals(answer.poll(4, TimeUnit.SECONDS))) return;
            if (step.equals("seed") && label.equals("edit")) break;
            SystemClock.sleep(250);
        }
        throw new AssertionError(label);
    }

    private void exercise() throws InterruptedException {
        Intent intent;
        boolean search = step.equals("search"), view = step.equals("view");
        if (search) intent = new Intent(Intent.ACTION_SEARCH).putExtra(SearchManager.QUERY, "AbsentTestRoom");
        else if (view) intent = new Intent(Intent.ACTION_VIEW, Uri.parse("firelamp://room/AbsentTestRoom"));
        else intent = getTargetContext().getPackageManager().getLaunchIntentForPackage(APP);
        if (intent == null) throw new AssertionError("launcher");
        intent.setPackage(APP);
        ComponentName target = intent.resolveActivity(getTargetContext().getPackageManager());
        if (target == null || !target.getClassName().equals(APP + ".MainActivity"))
            throw new AssertionError("intent resolution");
        intent.setComponent(target).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK);
        Log.i("FireLampTest", "Starting " + step);
        activity = startActivitySync(intent);
        expect("load", "return document.readyState==='complete' && typeof act==='function' && current.id==='demo'");
        if (search || view) {
            expect("room result", "return document.body.innerText.includes('Комната не найдена') && current.id==='demo'");
            return;
        }
        if (step.equals("seed")) {
            // Use the same actions and form fields as the user. No writes to
            // localStorage from this test. Only Remote may persist settings.
            expect("edit", "act('nav:settings');act('interval');act('poll:30');" +
                    "act('cfg:demo');document.querySelector('#name').value='UpgradeDemo';act('saveProject');" +
                    "act('edit');act('widget:1');document.querySelector('#title').value='UpgradeLevel';" +
                    "act('saveWidget');act('edit');return true");
        }
        expect("settings", "const p=JSON.parse(localStorage.getItem('firelamp.v1'));" +
                "return p.active==='demo' && p.interval===30 && db.interval===30 && current.name==='UpgradeDemo'");
        expect("bindings", "return current.widgets.map(w=>w.key).join(',')==='on,bri,color,fx,sleep' && " +
                "current.widgets[1].title==='UpgradeLevel' && current.widgets[1].type==='slider'");
        expect("room UI", "return document.body.innerText.includes('UpgradeDemo') && " +
                "document.body.innerText.includes('UpgradeLevel')");
        // The WebView storage backend flushes asynchronously on the first launch.
        if (step.equals("seed")) SystemClock.sleep(2500);
    }

    @Override public void onStart() {
        Bundle result = new Bundle();
        int code = Activity.RESULT_CANCELED;
        try {
            exercise();
            result.putString("firelamp", "passed");
            code = Activity.RESULT_OK;
        } catch (AssertionError e) {
            result.putString("firelamp", "failed at " + e.getMessage());
        } catch (Exception e) {
            result.putString("firelamp", "failed with " + e.getClass().getSimpleName());
        } finally {
            Log.i("FireLampTest", "Verdict " + code);
            finish(code, result);
        }
    }
}
