package ru.firelamp.remote;

import android.app.Activity;
import android.app.AlertDialog;
import android.net.Uri;
import android.nfc.NdefMessage;
import android.nfc.NdefRecord;
import android.nfc.NfcAdapter;
import android.nfc.Tag;
import android.nfc.tech.Ndef;
import android.os.Handler;
import android.os.Looper;
import android.widget.Toast;
import java.io.IOException;
import java.util.Arrays;

/** A user-initiated, single tag write. No raw sector access, formatting or overwriting. */
final class SceneTag {
    private final Activity activity;
    private final Handler main=new Handler(Looper.getMainLooper());
    private final Runnable expire=this::cancel;
    private NfcAdapter reader;
    private AlertDialog prompt;
    private TagWriteGuard attempt;

    SceneTag(Activity host){activity=host;}
    boolean busy(){return prompt!=null||attempt!=null;}
    private void note(String text){ Toast.makeText(activity.getApplicationContext(),text,Toast.LENGTH_LONG).show(); }

    void prepare(String project,String routine){
        if(busy()||project==null||routine==null||!project.matches("[a-f0-9]{24}")||!routine.matches("[a-f0-9]{24}"))return;
        NfcAdapter nfc=NfcAdapter.getDefaultAdapter(activity);
        if(nfc==null||!nfc.isEnabled()){note("Включите NFC на совместимом телефоне.");return;}
        Uri route=Uri.parse("firelamp://project/"+project+"/routine-"+routine);
        NdefMessage msg=new NdefMessage(NdefRecord.createUri(route));
        prompt=new AlertDialog.Builder(activity).setTitle("Записать ярлык сцены?")
            .setMessage("На пустую метку запишутся только два локальных идентификатора. Доступ к лампе останется на телефоне. Не прикладывайте платёжные карты.")
            .setPositiveButton("Начать",(d,which)->arm(nfc,msg)).setNegativeButton("Отмена",(d,which)->cancel())
            .setOnCancelListener(d->cancel()).show();
    }

    private void arm(NfcAdapter nfc,NdefMessage message){
        final TagWriteGuard session=new TagWriteGuard();
        attempt=session;
        reader=nfc;
        prompt=new AlertDialog.Builder(activity).setTitle("Приложите пустую метку NDEF")
            .setMessage("Ожидание до 45 секунд. Не убирайте метку до сообщения о проверке.")
            .setNegativeButton("Отменить",(d,which)->cancel()).setOnCancelListener(d->cancel()).show();
        try{
            reader.enableReaderMode(activity,tag->{
                if(!session.claim())return;
                // Android invokes ReaderCallback on a binder thread.
                String result=write(tag,message,session);
                main.post(()->{if(attempt==session){finish();note(result);}});
            },NfcAdapter.FLAG_READER_NFC_A|NfcAdapter.FLAG_READER_NFC_B|
                    NfcAdapter.FLAG_READER_NFC_F|NfcAdapter.FLAG_READER_NFC_V,null);
            main.postDelayed(expire,45000);
        }catch(RuntimeException ex){cancel();note("Не удалось включить запись NFC.");}
    }

    private String write(Tag tag,NdefMessage message,TagWriteGuard session){
        Ndef ndef=Ndef.get(tag);
        if(ndef==null)return "Требуется готовая к записи метка NDEF.";
        try{
            ndef.connect();
            if(!ndef.isWritable()||ndef.getMaxSize()<message.toByteArray().length)
                return "Метка защищена или недостаточно места.";
            NdefMessage old=ndef.getNdefMessage();
            if(old!=null){
                NdefRecord[] rows=old.getRecords();
                if(rows.length!=1||rows[0].getTnf()!=NdefRecord.TNF_EMPTY)
                    return "На метке есть данные. Запись отменена.";
            }
            if(!session.beginWrite())return "Запись отменена.";
            main.post(()->{
                if(attempt!=session||prompt==null)return;
                main.removeCallbacks(expire);
                prompt.setCancelable(false);
                prompt.getButton(AlertDialog.BUTTON_NEGATIVE).setVisibility(android.view.View.GONE);
                prompt.setTitle("Идёт запись и проверка");
                prompt.setMessage("Оставьте метку у телефона до сообщения о результате.");
            });
            ndef.writeNdefMessage(message);
            NdefMessage saved=ndef.getNdefMessage();
            if(saved==null||!Arrays.equals(message.toByteArray(),saved.toByteArray()))return "Не удалось проверить запись.";
            return "Ярлык записан и проверен. При чтении откроется подтверждение.";
        }catch(IOException|android.nfc.FormatException|RuntimeException ex){
            return "Метка не прочитана или потеряно соединение. Проверьте результат записи.";
        }finally{try{ndef.close();}catch(IOException|RuntimeException ignored){}}
    }

    void cancel(){
        if(attempt!=null&&!attempt.cancel()){
            // Android cannot cancel an in-flight NDEF write. Preserve its result
            // even if the activity pauses or a previous timeout is already queued.
            main.removeCallbacks(expire);
            if(prompt!=null){prompt.dismiss();prompt=null;}
            return;
        }
        finish();
    }
    private void finish(){
        attempt=null;
        main.removeCallbacks(expire);
        if(prompt!=null){prompt.dismiss();prompt=null;}
        if(reader!=null){
            try{reader.disableReaderMode(activity);}catch(RuntimeException ignored){}
            reader=null;
        }
    }
}
