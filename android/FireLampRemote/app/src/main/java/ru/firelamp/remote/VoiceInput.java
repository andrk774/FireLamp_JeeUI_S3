package ru.firelamp.remote;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.webkit.WebView;
import java.util.List;
import org.json.JSONObject;

/** Foreground-only, explicitly on-device recognition. No network fallback or audio files. */
final class VoiceInput {
    private final Handler main=new Handler(Looper.getMainLooper());
    private final Runnable deadline=this::timeout;
    private SpeechRecognizer engine;
    private WebView target;
    private String key;

    static boolean available(android.content.Context context){
        if(Build.VERSION.SDK_INT<31)return false;
        try{return SpeechRecognizer.isOnDeviceRecognitionAvailable(context);}
        catch(RuntimeException unavailable){return false;}
    }

    void begin(Activity activity,WebView page,String token){
        close();
        if(!token.matches("[a-f0-9]{24}")||!page.hasWindowFocus()||!AssetClient.HOME.equals(page.getUrl()))return;
        target=page;key=token;
        if(!available(activity)){answer(null,"Установите автономную модель распознавания речи.");return;}
        if(activity.checkSelfPermission(Manifest.permission.RECORD_AUDIO)!=PackageManager.PERMISSION_GRANTED){
            activity.requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO},74);
            answer(null,"После выдачи разрешения повторите нажатие.");
            return;
        }
        try{
            SpeechRecognizer current=SpeechRecognizer.createOnDeviceSpeechRecognizer(activity);
            engine=current;
            current.setRecognitionListener(new RecognitionListener(){
                @Override public void onReadyForSpeech(Bundle params){}
                @Override public void onBeginningOfSpeech(){}
                @Override public void onEndOfSpeech(){}
                @Override public void onRmsChanged(float power){}
                @Override public void onBufferReceived(byte[] ignored){}
                @Override public void onPartialResults(Bundle results){}
                @Override public void onEvent(int type,Bundle params){}
                @Override public void onError(int code){
                    if(engine==current)answer(null,"Проверьте микрофон и наличие русского языка для автономной диктовки.");
                }
                @Override public void onResults(Bundle result){
                    if(engine!=current)return;
                    List<String> text=result==null?null:result.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                    answer(text==null||text.isEmpty()?null:text.get(0),"Не удалось распознать речь.");
                }
            });
            Intent settings=new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE,"ru-RU")
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL,RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                .putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE,true)
                .putExtra(RecognizerIntent.EXTRA_MAX_RESULTS,1);
            main.postDelayed(deadline,20000);
            current.startListening(settings);
        }catch(RuntimeException unavailable){answer(null,"Диктовка недоступна.");}
    }
    private void timeout(){answer(null,"Время диктовки вышло.");}
    private void answer(String text,String error){
        WebView page=target;
        String token=key;
        close();
        if(page==null||!AssetClient.HOME.equals(page.getUrl()))return;
        boolean ok=text!=null&&!text.trim().isEmpty();
        String quoted=JSONObject.quote(ok?text.substring(0,Math.min(512,text.length())):error)
                    .replace("\u2028","\\u2028").replace("\u2029","\\u2029");
        page.evaluateJavascript("window.voiceDone?.("+JSONObject.quote(token)+","+ok+","+quoted+")",null);
    }
    void close(){
        main.removeCallbacks(deadline);
        SpeechRecognizer previous=engine;
        engine=null;key=null;target=null;
        if(previous!=null)try{previous.cancel();previous.destroy();}catch(RuntimeException ignored){}
    }
}
