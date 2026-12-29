package ru.firelamp.wrist;

import android.app.Activity;
import android.os.Bundle;
import android.os.SystemClock;
import android.view.View;
import android.widget.Button;
import android.widget.TextView;

import androidx.wear.tiles.TileService;

import com.google.android.gms.wearable.CapabilityClient;
import com.google.android.gms.wearable.CapabilityInfo;
import com.google.android.gms.wearable.Node;
import com.google.android.gms.wearable.Wearable;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import static ru.firelamp.wrist.Screen.*;

/** Launching the controller only reads the state. No Intent extra can switch power. */
public final class WatchActivity extends Activity implements CapabilityClient.OnCapabilityChangedListener {
    private final ExecutorService calls = Executors.newSingleThreadExecutor();
    private TextView state, hint;
    private Button primary, secondary;
    private int generation;
    private boolean visible;
    private PhoneLink pending;
    private long validUntil;
    private final Runnable expire = () -> {
        if (visible && pending != null) show(new Protocol(Protocol.EXPIRED),false);
    };

    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        Screen ui = new Screen(this,true);
        ui.text("FireLamp",14,MINT,0,true);
        state = ui.text("",17,INK,4,true);
        state.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        hint = ui.text("",13,SOFT,4,false);
        primary = ui.button("Обновить",true,8);
        secondary = ui.button("Закрыть",false,5);
    }

    @Override protected void onStart() {
        super.onStart();
        visible = true;
        Wearable.getCapabilityClient(this).addListener(this, Protocol.PHONE);
        check();
    }

    @Override protected void onStop() {
        visible = false;
        Wearable.getCapabilityClient(this).removeListener(this, Protocol.PHONE);
        invalidateChoice();
        super.onStop();
    }

    @Override protected void onDestroy() {
        calls.shutdownNow();
        super.onDestroy();
    }

    @Override public void onCapabilityChanged(CapabilityInfo info) {
        if (!visible) return;
        for (Node node:info.getNodes()) {
            if (node.isNearby() && (pending == null || node.getId().equals(pending.peer))) return;
        }
        show(new Protocol(Protocol.NO_PHONE), false);
    }

    private void invalidateChoice() {
        generation++;
        pending = null;
        state.removeCallbacks(expire);
    }

    private void check() { call(new Protocol(Protocol.PREPARE),null); }

    private void call(Protocol request,String boundTo) {
        invalidateChoice();
        int token = generation;
        boolean write = request.id != 0;
        state.setText(write ? "Проверяем ответ…" : "Проверяем связь…");
        hint.setVisibility(View.GONE);
        primary.setVisibility(View.GONE);
        secondary.setVisibility(View.GONE);
        long start = SystemClock.elapsedRealtime();
        calls.execute(() -> {
            PhoneLink link = PhoneLink.call(getApplicationContext(),request,boundTo);
            if (write) TileService.getUpdater(getApplicationContext()).requestUpdate(LampTile.class);
            runOnUiThread(() -> {
                if (token!=generation || !visible) return;
                show(link.reply,write);
                if (!write && link.reply.poweredState() && link.reply.id != 0) {
                    pending = link;
                    validUntil = start + Protocol.CONFIRM_MS;
                    state.postDelayed(expire,Math.max(0,validUntil-SystemClock.elapsedRealtime()));
                    primary.setText(link.reply.kind==Protocol.ON ? "Выключить" : "Включить");
                    primary.setOnClickListener(v -> ask());
                    secondary.setText("Обновить");
                    secondary.setOnClickListener(v -> check());
                }
            });
        });
    }

    private void ask() {
        if (pending == null || SystemClock.elapsedRealtime() >= validUntil) {
            show(new Protocol(Protocol.EXPIRED),false);
            return;
        }
        boolean on = pending.reply.kind == Protocol.ON;
        state.setText(on ? "Выключить лампу?" : "Включить лампу?");
        primary.setText(on ? "Да, выключить" : "Да, включить");
        primary.setOnClickListener(view -> {
            if (pending == null || SystemClock.elapsedRealtime() >= validUntil) {
                show(new Protocol(Protocol.EXPIRED),false);
                return;
            }
            call(pending.reply.confirmed(), pending.peer);
        });
        secondary.setText("Отмена");
        secondary.setOnClickListener(v -> finish());
    }

    private void show(Protocol status, boolean write) {
        invalidateChoice();
        state.setText(status.label());
        String message = "";
        switch (status.kind) {
            case Protocol.NO_PHONE:
                message = write ? "Проверьте питание после подключения." : "Поднесите телефон ближе.";
                break;
            case Protocol.DISABLED: message = "Разрешите доступ на телефоне."; break;
            case Protocol.UNREACHABLE: message = "Проверьте адрес и Wi-Fi."; break;
            case Protocol.EXPIRED: message = "Нужна новая проверка."; break;
            case Protocol.UNCONFIRMED: message = "Состояние не подтверждено."; break;
        }
        hint.setText(message);
        hint.setVisibility(message.isEmpty() ? View.GONE : View.VISIBLE);
        primary.setVisibility(View.VISIBLE);
        secondary.setVisibility(View.VISIBLE);
        primary.setText("Обновить");
        primary.setOnClickListener(v -> check());
        secondary.setText("Закрыть");
        secondary.setOnClickListener(v -> finish());
    }
}
