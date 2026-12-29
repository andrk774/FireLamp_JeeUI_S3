package ru.firelamp.remote;

import android.app.Activity;
import android.content.ClipData;
import android.content.Intent;
import android.net.Uri;
import android.webkit.WebView;
import android.widget.Toast;
import java.io.IOException;
import java.io.OutputStream;
import org.json.JSONArray;
import org.json.JSONObject;
import org.json.JSONTokener;

final class StudioDocument {
    static final int SAVE=42,SHARE=43;
    private StudioPayload pending;
    boolean busy(){return pending!=null;}

    static StudioPayload validate(String name,String data,boolean share)throws Exception{
        StudioPayload payload=StudioPayload.parse(name,data,share);
        if(payload.json!=null){
            JSONTokener parser=new JSONTokener(payload.json);
            Object value=parser.nextValue();
            if(!(value instanceof JSONObject||value instanceof JSONArray)||parser.nextClean()!=0)
                throw new IOException();
        }
        return payload;
    }
    static void reply(WebView view,String status){
        view.post(()->{
            if(!view.isAttachedToWindow()||!AssetClient.HOME.equals(view.getUrl()))return;
            String message="saved".equals(status)?"Файл сохранён":"busy".equals(status)?"Завершите выбор файла":
                    "error".equals(status)?"Не удалось подготовить или сохранить файл":null;
            if(message!=null)Toast.makeText(view.getContext(),message,Toast.LENGTH_SHORT).show();
            view.evaluateJavascript("window.studioFileResult?.('"+status+"')",null);
        });
    }
    void start(MainActivity host,WebView view,StudioPayload payload,boolean share){
        if(!view.hasWindowFocus()||!AssetClient.HOME.equals(view.getUrl())||host.pickerBusy()){
            reply(view,"busy");return;
        }
        pending=payload;
        if(!share){
            Intent intent=new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                    .setType(payload.mime).putExtra(Intent.EXTRA_TITLE,payload.name);
            try{host.startActivityForResult(intent,SAVE);}
            catch(RuntimeException noPicker){pending=null;reply(view,"error");}
            return;
        }
        new Thread(()->{
            try{
                Uri uri=StudioShare.create(host,payload);
                view.post(()->{
                    if(!view.hasWindowFocus()||!AssetClient.HOME.equals(view.getUrl())){
                        pending=null;reply(view,"busy");return;
                    }
                    Intent intent=new Intent(Intent.ACTION_SEND).setType("application/json")
                            .putExtra(Intent.EXTRA_STREAM,uri)
                            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    intent.setClipData(ClipData.newRawUri("FireLamp",uri));
                    try{
                        host.startActivityForResult(Intent.createChooser(intent,"Поделиться проектом"),SHARE);
                        reply(view,"chooser");
                    }catch(RuntimeException unavailable){pending=null;reply(view,"error");}
                });
            }catch(IOException|RuntimeException e){
                view.post(()->{pending=null;reply(view,"error");});
            }
        },"Studio share").start();
    }
    void result(Activity host,WebView view,int code,int result,Intent intent){
        StudioPayload payload=pending;
        pending=null;
        if(payload==null||view==null||code==SHARE)return;
        if(result!=Activity.RESULT_OK){reply(view,"cancel");return;}
        Uri uri=intent==null?null:intent.getData();
        if(uri==null||!"content".equals(uri.getScheme())){reply(view,"error");return;}
        new Thread(()->{
            try{
                try(OutputStream out=host.getContentResolver().openOutputStream(uri,"wt")){
                    if(out==null)throw new IOException();
                    out.write(payload.bytes);
                }
                reply(view,"saved");
            }catch(IOException|RuntimeException failed){reply(view,"error");}
        },"Studio save").start();
    }
}
