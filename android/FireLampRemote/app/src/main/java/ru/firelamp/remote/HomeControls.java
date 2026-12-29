package ru.firelamp.remote;

import android.app.PendingIntent;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.service.controls.Control;
import android.service.controls.ControlsProviderService;
import android.service.controls.DeviceTypes;
import android.service.controls.actions.ControlAction;
import android.service.controls.templates.ControlTemplate;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.Flow;
import java.util.function.Consumer;

/** Android 11+. App-intent controls only. No address or credential crosses this service. */
public final class HomeControls extends ControlsProviderService {
    private SharedPreferences prefs(){
        return getSharedPreferences("room-widgets",MODE_PRIVATE);
    }
    private Control create(String id,boolean preview){
        SharedPreferences data=prefs();
        Intent intent=new Intent(this,MainActivity.class).setAction(Intent.ACTION_VIEW)
            .setData(Uri.parse("firelamp://project/"+id+"/home"))
            .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP|Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent open=PendingIntent.getActivity(this,0,intent,PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
        String name=data.getString("name."+id,"FireLamp");
        if(preview)return new Control.StatelessBuilder(id,open)
                .setDeviceType(DeviceTypes.TYPE_LIGHT).setTitle(name).setSubtitle("Пульт FireLamp")
                .setStructure("FireLamp").build();
        long stamp=data.getLong("time."+id,0),age=System.currentTimeMillis()-stamp;
        String label=stamp<=0||age<0||age>=1800000L?"Открыть пульт":data.getString("state."+id,"Пульт");
        return new Control.StatefulBuilder(id,open).setDeviceType(DeviceTypes.TYPE_LIGHT)
                .setTitle(name).setSubtitle("Открыть приложение").setStructure("FireLamp")
                .setStatus(Control.STATUS_OK).setStatusText(label)
                .setControlTemplate(ControlTemplate.getNoTemplateObject()).build();
    }
    private Flow.Publisher<Control> provide(List<String> ids,boolean preview){
        List<Control> items=new ArrayList<>();
        for(String id:prefs().getStringSet("summary",Collections.emptySet()))
            if(id.matches("[a-f0-9]{24}")&&(preview||ids.contains(id)))items.add(create(id,preview));
        return consumer->consumer.onSubscribe(new Flow.Subscription(){
            private int at;
            private long wanted;
            private boolean done,draining;
            public synchronized void cancel(){done=true;}
            public synchronized void request(long n){
                if(done)return;
                if(n<=0){done=true;consumer.onError(new IllegalArgumentException("Demand"));return;}
                wanted=n>Long.MAX_VALUE-wanted?Long.MAX_VALUE:wanted+n;
                if(draining)return;
                draining=true;
                while(!done&&wanted>0&&at<items.size()){
                    --wanted;
                    consumer.onNext(items.get(at++));
                }
                draining=false;
                if(!done&&at>=items.size()){done=true;consumer.onComplete();}
            }
        });
    }
    @Override public Flow.Publisher<Control> createPublisherForAllAvailable(){
        return provide(Collections.emptyList(),true);
    }
    @Override public Flow.Publisher<Control> createPublisherFor(List<String> ids){
        return provide(ids,false);
    }
    @Override public void performControlAction(String id,ControlAction action,Consumer<Integer> callback){
        // Opening the full panel is the only action. Writes need foreground confirmation.
        callback.accept(ControlAction.RESPONSE_FAIL);
    }
}
