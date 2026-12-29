package ru.firelamp.wrist;

import android.app.Activity;
import android.app.AlertDialog;
import android.os.Bundle;
import android.text.InputType;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.EditText;
import android.widget.TextView;

import com.google.android.gms.wearable.Node;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import static ru.firelamp.wrist.Screen.*;

public final class PhoneActivity extends Activity {
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private Access access;
    private EditText address;
    private TextView status, detail;
    private Button allow, stop;
    private int operation;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        access = Access.get(this);
        Screen ui = new Screen(this,false);
        ui.text("FireLamp  /  Wrist",16,MINT,0,true);
        ui.text("Лампа на часах",30,INK,16,true);
        ui.text("Установите FireLamp Wrist на сопряжённые часы. Для настройки оставьте рядом только одну пару часов.",16,SOFT,8,false);
        status = ui.text("",18,INK,26,true);
        status.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        TextView label = ui.text("Адрес лампы в домашней сети",15,SOFT,20,false);
        address = new EditText(this);
        address.setId(View.generateViewId());
        label.setLabelFor(address.getId());
        address.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI |
                InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
        address.setSingleLine(true);
        address.setHint("192.168.1.42");
        address.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);
        address.setSaveEnabled(false);
        address.setBackground(ui.background(PANEL));
        address.setPadding(ui.dp(16),ui.dp(14),ui.dp(16),ui.dp(14));
        ui.add(address,8);
        ui.text("Сначала проверим состояние лампы и найдём часы. Затем вы сможете разрешить управление. Телефон обращается к лампе по открытому HTTP. Используйте доверенную сеть.",15,SOFT,14,false);
        allow = ui.button("Проверить и связать",true,18);
        allow.setOnClickListener(v -> check());
        stop = ui.button("Отключить доступ и забыть адрес",false,12);
        stop.setOnClickListener(v -> {
            operation++;
            boolean ok = access.revoke();
            address.setText("");
            update(ok ? "Доступ отозван." : "Доступ остановлен. Не удалось сохранить изменение, очистите данные приложения.");
        });
        detail = ui.text("",16,MINT,20,false);
        detail.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        update("");
    }

    private void update(String info) {
        Gateway.Target selected = access.current();
        status.setText(selected == null ? "Доступ выключен" : "Доступ разрешён для одной пары часов");
        address.setEnabled(selected == null);
        if (selected != null) address.setText(selected.host);
        allow.setVisibility(selected == null ? View.VISIBLE : View.GONE);
        allow.setEnabled(true);
        stop.setVisibility(selected == null ? View.GONE : View.VISIBLE);
        detail.setText(info);
    }

    private void check() {
        String host = address.getText().toString().trim();
        if (!Protocol.local(host)) {
            address.setError("Введите частный IPv4 без порта и ссылки");
            return;
        }
        int token = ++operation;
        address.setEnabled(false);
        allow.setEnabled(false);
        detail.setText("Проверяем соединение…");
        worker.execute(() -> {
            String problem = "Откройте FireLamp Wrist на одних сопряжённых часах и проверьте Bluetooth.";
            try {
                Node watch = Nearby.find(getApplicationContext(), Protocol.WATCH, null);
                if (watch != null) {
                    problem = "Не удалось прочитать состояние лампы. Проверьте адрес и сеть.";
                    boolean on = access.lamp.state(host);
                    runOnUiThread(() -> {
                        if (token != operation || isFinishing() || isDestroyed()) return;
                        update(on ? "Лампа включена." : "Лампа выключена.");
                        confirm(host,watch);
                    });
                    return;
                }
            } catch (Exception unavailable) {
                if (unavailable instanceof InterruptedException) Thread.currentThread().interrupt();
            }
            String info = problem;
            runOnUiThread(() -> { if (token == operation && !isDestroyed()) update(info); });
        });
    }

    private void confirm(String host, Node watch) {
        new AlertDialog.Builder(this)
                .setTitle("Разрешить доступ?")
                .setMessage("Часы «" + watch.getDisplayName() + "» смогут читать состояние лампы " +
                        host + " и включать или выключать её после подтверждения на часах.")
                .setNegativeButton("Отмена", null)
                .setPositiveButton("Разрешить", (d,which) -> {
                    if (!access.grant(host, watch.getId())) {
                        access.revoke();
                        update("Не удалось сохранить разрешение.");
                    } else {
                        update("Добавьте плитку FireLamp на часах и нажмите «Обновить».");
                    }
                }).show();
    }

    @Override protected void onDestroy() {
        operation++;
        worker.shutdownNow();
        super.onDestroy();
    }
}
