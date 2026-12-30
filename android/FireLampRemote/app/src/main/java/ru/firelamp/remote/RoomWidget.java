package ru.firelamp.remote;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.graphics.Color;
import android.os.SystemClock;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ShortcutInfo;
import android.content.pm.ShortcutManager;
import android.graphics.drawable.Icon;
import android.widget.RemoteViews;
import java.util.Collections;
import java.util.ArrayList;
import java.util.List;
import java.util.HashSet;
import java.util.Set;
import android.os.Bundle;
import android.view.View;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Home controls only open a room. They never contain an endpoint or send a command. */
public final class RoomWidget extends AppWidgetProvider {
    private static final String WIDGET="ru.firelamp.remote.WIDGET";
    private static final String SHORTCUT="ru.firelamp.remote.SHORTCUT";
    private static final long FRESH_MS=30*60_000L;
    private static final String REFRESH="ru.firelamp.remote.REFRESH_WIDGET";
    private static final String PROJECT="projectId";
    private static SharedPreferences prefs(Context c){
        return c.getSharedPreferences("room-widgets",Context.MODE_PRIVATE);
    }
    private static int[] slots(Context c){
        return AppWidgetManager.getInstance(c).getAppWidgetIds(new ComponentName(c,RoomWidget.class));
    }
    private static String room(Context c,int slot){return prefs(c).getString("room."+slot,"");}
    private static int resource(Context c,String type,String key){
        return c.getResources().getIdentifier(key,type,c.getPackageName());
    }
    static String target(Context c,Intent intent){
        if(intent==null)return "";
        if(Intent.ACTION_SEND.equals(intent.getAction())&&"text/plain".equals(intent.getType())){
            CharSequence message=intent.getCharSequenceExtra(Intent.EXTRA_TEXT);
            if(message!=null&&message.length()>0&&message.length()<=4096)return "text:"+message;
            return "invalid";
        }
        if(Intent.ACTION_SEARCH.equals(intent.getAction())){
            String query=intent.getStringExtra(android.app.SearchManager.QUERY);
            if(query!=null&&query.length()<=60)return "find:"+query;
            return "invalid";
        }
        if(Intent.ACTION_VIEW.equals(intent.getAction())||android.nfc.NfcAdapter.ACTION_NDEF_DISCOVERED.equals(intent.getAction())){
            String link=intent.getDataString();
            if(link!=null&&link.matches("firelamp://room/[^/?#]{1,360}"))
                return "find:"+android.net.Uri.decode(link.substring("firelamp://room/".length()));
            if(link!=null&&link.matches("firelamp://project/[a-f0-9]{24}/(home|settings|ir|workshop|routine-[a-f0-9]{24})"))
                return "review:"+link.substring("firelamp://project/".length()).replace('/',':');
            return "invalid";
        }
        if(WIDGET.equals(intent.getAction())){
            String id=room(c,intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID,-1));
            if(id.isEmpty())return "settings";
            String column=intent.getStringExtra(PROJECT);
            if(column!=null){
                Set<String> active=prefs(c).getStringSet("summary",Collections.emptySet());
                if(!valid(column)||!active.contains(id)||!active.contains(column))return "invalid";
                id=column;
            }
            return action(id,intent);
        }
        if(SHORTCUT.equals(intent.getAction())){
            String id=intent.getStringExtra(PROJECT);
            if(valid(id))return action(id,intent);
        }
        return "";
    }
    private static boolean valid(String id){return id!=null && id.matches("[a-f0-9]{24}");}
    private static String action(String id,Intent intent){
        String key=intent.getStringExtra("control");
        if(key==null)return id;
        if(!key.matches("bri[0-9]{1,3}|extend|shade[0-9a-f]{6}|away|on|off|sleep|fx|home|power"))return "invalid";
        return "review:"+id+":"+key;
    }
    private static PendingIntent launch(Context c,int slot,String project,String control){
        Intent route=new Intent(c,MainActivity.class).setAction(WIDGET)
            .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID,slot)
            .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP|Intent.FLAG_ACTIVITY_SINGLE_TOP);
        // Extras do not distinguish PendingIntents. Include the column even for its title.
        if(project!=null){
            route.putExtra(PROJECT,project);
            route.setData(android.net.Uri.parse("firelamp-widget://controls/"+slot+"/"+project+"/"+(control==null?"open":control)));
        }
        if(control!=null)route.putExtra("control",control);
        return PendingIntent.getActivity(c,slot,route,PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE);
    }
    private static void button(Context c,RemoteViews v,int slot,String id,String key,String label,String operation){
        int view=resource(c,"id",key);
        v.setTextViewText(view,label);
        v.setContentDescription(view,label);
        v.setOnClickPendingIntent(view,launch(c,slot,id,operation));
    }
    static void scope(Context c,JSONArray ids) throws JSONException{
        Set<String> active=new HashSet<>();
        for(int i=0;i<ids.length();i++){
            String id=ids.getString(i);
            if(!valid(id))throw new JSONException("Invalid project id");
            if(prefs(c).getBoolean("advanced."+id,false))active.add(id);
        }
        prefs(c).edit().putStringSet("summary",active).apply();
        for(int n:slots(c))paint(c,n);
    }
    private static boolean fresh(long stamp,long now){
        return stamp>0&&now>=stamp&&now-stamp<FRESH_MS;
    }
    // Compare the two WCAG ratios for opaque sRGB, including mid-tone shades.
    private static int ink(int background){
        float luminance=Color.luminance(background)+0.05f;
        return luminance/0.05f>=1.05f/luminance?Color.BLACK:Color.WHITE;
    }
    private static RemoteViews column(Context c,int slot,String id,String name,boolean enabled,
            int width,int height,int accent,long now){
        SharedPreferences p=prefs(c);
        RemoteViews v=new RemoteViews(c.getPackageName(),resource(c,"layout","room_column"));
        long readAt=p.getLong("time."+id,0),until=p.getLong("until."+id,0);
        boolean known=fresh(readAt,now);
        String state=id.isEmpty()?"Настроить · № "+slot:readAt==0?"Открыть пульт":
                known?p.getString("state."+id,""):"Устарело";
        v.setTextViewText(resource(c,"id","room_label"),name);
        v.setTextViewText(resource(c,"id","room_state"),state);
        v.setOnClickPendingIntent(resource(c,"id","open_room"),launch(c,slot,enabled?id:null,null));
        boolean sleeping=known&&until>now;
        int timer=resource(c,"id","sleep_remaining"),stamp=resource(c,"id","room_stamp");
        v.setViewVisibility(stamp,!sleeping&&readAt>0?View.VISIBLE:View.GONE);
        if(!sleeping&&readAt>0)v.setTextViewText(stamp,android.text.format.DateFormat.getTimeFormat(c)
                .format(new java.util.Date(readAt)));
        if(sleeping){
            v.setChronometerCountDown(timer,true);
            v.setChronometer(timer,SystemClock.elapsedRealtime()+(until-now),"Сон · %s",true);
            v.setViewVisibility(timer,View.VISIBLE);
        }
        if(!enabled)return v;
        int power=resource(c,"id","power");
        v.setViewVisibility(power,View.VISIBLE);
        v.setContentDescription(power,"Переключить свет · "+name);
        v.setOnClickPendingIntent(power,launch(c,slot,id,"power"));
        v.setTextColor(timer,accent);
        if(height<144||width<180)return v;
        v.setViewVisibility(resource(c,"id","steps"),View.VISIBLE);
        String[] levels=p.getString("levels."+id,"10,40,80").split(",");
        String[] keys={"low","normal","high"};
        for(int i=0;i<3;i++)button(c,v,slot,id,keys[i],levels[i]+"%","bri"+levels[i]);
        button(c,v,slot,id,"extend","+10 м","extend");
        for(String key:new String[]{"low","normal","high","extend","away"})
            v.setTextColor(resource(c,"id",key),accent);
        if(height>=194){
            v.setViewVisibility(resource(c,"id","extras"),View.VISIBLE);
            String color=p.getString("shade."+id,"ffa966");
            button(c,v,slot,id,"shade","● Цвет","shade"+color);
            button(c,v,slot,id,"away","Ухожу","away");
            int background=Color.parseColor("#"+color);
            v.setInt(resource(c,"id","shade"),"setBackgroundColor",background);
            v.setTextColor(resource(c,"id","shade"),ink(background));
        }
        return v;
    }
    // A Chronometer runs inside the launcher. Repaint at expiry or at the freshness
    // boundary without starting a service, waking the phone or requesting exact alarms.
    private static void schedule(Context c,int slot,long deadline){
        AlarmManager alarms=c.getSystemService(AlarmManager.class);
        if(alarms==null)return;
        Intent i=new Intent(c,RoomWidget.class).setAction(REFRESH).putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID,slot);
        PendingIntent event=PendingIntent.getBroadcast(c,slot,i,PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
        if(deadline==Long.MAX_VALUE)alarms.cancel(event);
        else alarms.setAndAllowWhileIdle(AlarmManager.RTC,deadline,event);
    }
    @Override public void onReceive(Context c,Intent intent){
        if(!REFRESH.equals(intent.getAction())){super.onReceive(c,intent);return;}
        int slot=intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID,-1);
        for(int current:slots(c))if(current==slot)paint(c,slot);
    }
    static RemoteViews render(Context c,int slot){
        SharedPreferences p=prefs(c);
        String id=room(c,slot);
        long now=System.currentTimeMillis(),deadline=Long.MAX_VALUE;
        Bundle config=AppWidgetManager.getInstance(c).getAppWidgetOptions(slot);
        int height=config.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT);
        int width=config.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH);
        Set<String> summary=p.getStringSet("summary",Collections.emptySet());
        boolean enabled=summary.contains(id);
        RemoteViews v=new RemoteViews(c.getPackageName(),resource(c,"layout","room_widget"));
        v.setOnClickPendingIntent(resource(c,"id","launch_room"),launch(c,slot,null,null));
        int lit=0,unknown=0;
        List<String> others=new ArrayList<>();
        if(enabled)for(String k:summary){
            long stamp=p.getLong("time."+k,0);
            if(!fresh(stamp,now))unknown++;
            else{
                if(p.getBoolean("on."+k,false))lit++;
                deadline=Math.min(deadline,stamp+FRESH_MS);
            }
            if(!id.equals(k))others.add(k);
        }
        Collections.sort(others);
        int count=Math.min(1+others.size(),Math.max(1,Math.min(4,width/150)));
        String title=enabled?"Вкл. "+lit+" · нет данных "+unknown:"FIRELAMP";
        v.setTextViewText(resource(c,"id","widget_brand"),title);
        boolean dynamic=p.getBoolean("dynamic."+id,false)&&android.os.Build.VERSION.SDK_INT>=31;
        int dark=dynamic?c.getColor(android.R.color.system_neutral1_900):0xff182631;
        int accent=dynamic?c.getColor(android.R.color.system_accent1_100):0xff68ebbd;
        v.setInt(resource(c,"id","launch_room"),"setBackgroundColor",dark);
        v.setTextColor(resource(c,"id","widget_brand"),accent);
        int rooms=resource(c,"id","rooms");
        v.removeAllViews(rooms);
        for(int i=0;i<count;i++){
            String key=i==0?id:others.get(i-1);
            String label=i==0?(id.isEmpty()?"Выбрать пульт":p.getString("title."+slot,"FireLamp")):
                    p.getString("name."+key,"Комната");
            v.addView(rooms,column(c,slot,key,label,enabled,width/count,height,accent,now));
            long stamp=p.getLong("time."+key,0),until=p.getLong("until."+key,0);
            if(fresh(stamp,now)){
                deadline=Math.min(deadline,stamp+FRESH_MS);
                if(until>now)deadline=Math.min(deadline,until);
            }
        }
        schedule(c,slot,deadline);
        return v;
    }
    static void paint(Context c,int slot){
        AppWidgetManager.getInstance(c).updateAppWidget(slot,render(c,slot));
    }
    @Override public void onAppWidgetOptionsChanged(Context c,AppWidgetManager m,int slot,Bundle options){
        paint(c,slot);
    }
    static boolean configure(Context c,String id,String title,String levels,String shade,
                             boolean enabled,boolean dynamic){
        if(!valid(id)||title==null||title.length()>28||levels==null||shade==null||
                !levels.matches("[0-9]{1,3},[0-9]{1,3},[0-9]{1,3}")||!shade.matches("[0-9a-f]{6}"))return false;
        for(String value:levels.split(","))if(Integer.parseInt(value)>100||Integer.parseInt(value)<1)return false;
        SharedPreferences p=prefs(c);
        Set<String> summary=new HashSet<>(p.getStringSet("summary",Collections.emptySet()));
        if(enabled)summary.add(id);else summary.remove(id);
        p.edit().putStringSet("summary",summary).putString("name."+id,title)
            .putString("levels."+id,levels).putString("shade."+id,shade)
            .putBoolean("advanced."+id,enabled).putBoolean("dynamic."+id,dynamic).apply();
        for(int n:slots(c))paint(c,n);
        return true;
    }
    static String list(Context c){
        JSONArray result=new JSONArray();
        for(int n:slots(c)){
            try{result.put(new JSONObject().put("slot",n).put("project",room(c,n)));}
            catch(JSONException ignored){}
        }
        return result.toString();
    }
    static boolean bind(Context c,int slot,String id,String title){
        if(id==null || title==null || title.length()>28 || (!id.isEmpty()&&!valid(id)))return false;
        for(int n:slots(c))if(n==slot){
            if(!prefs(c).edit().putString("room."+slot,id).putString("title."+slot,title).commit())return false;
            paint(c,slot);
            return true;
        }
        return false;
    }
    static void report(Context c,String id,String title,boolean on,int brightness,int sleep){
        if(!valid(id)||title==null||title.length()>28||brightness<0||brightness>255||sleep<0||sleep>1440)return;
        SharedPreferences p=prefs(c);
        long now=System.currentTimeMillis(),previous=p.getLong("until."+id,0);
        // Lamp::getSleepTimer rounds up. Repeated reads within a minute must not
        // restart the countdown. A changed duration or stale sample resets the estimate.
        long until=sleep==0?0:now+sleep*60_000L;
        if(previous>now&&fresh(p.getLong("time."+id,0),now)&&(previous-now+59_999L)/60_000L==sleep)
            until=previous;
        SharedPreferences.Editor edit=p.edit().putLong("time."+id,now)
            .putBoolean("on."+id,on).putLong("until."+id,until)
            .putString("state."+id,on?"Свет "+Math.round(brightness*100f/255)+"%":"Выключено");
        if(p.getBoolean("advanced."+id,false))edit.putString("name."+id,title);
        int[] widgets=slots(c);
        for(int n:widgets)if(id.equals(room(c,n)))edit.putString("title."+n,title);
        edit.apply();
        for(int n:widgets)paint(c,n);
    }
    static void offline(Context c,String id){
        if(!valid(id))return;
        prefs(c).edit().remove("time."+id).apply();
        for(int n:slots(c))paint(c,n);
    }
    static boolean shortcut(Context c,String id,String name,String op,boolean pinned){
        if(!valid(id)||name==null||name.trim().isEmpty()||name.length()>28||
                op==null||!op.matches("on|off|sleep|fx|bri[0-9]{1,3}|shade[0-9a-f]{6}|away"))return false;
        ShortcutManager sm=c.getSystemService(ShortcutManager.class);
        if(sm==null)return false;
        String action=op.equals("on")?"Вкл.":op.equals("off")?"Выкл.":op.equals("sleep")?"Таймер":
            op.equals("fx")?"Эффекты":op.startsWith("bri")?op.substring(3)+"%":op.equals("away")?"Ухожу":"Цвет";
        String label=action+" · "+name;
        String sid="act-"+id+"-"+op;
        Intent intent=new Intent(c,MainActivity.class).setAction(SHORTCUT).putExtra(PROJECT,id)
            .putExtra("control",op).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP|Intent.FLAG_ACTIVITY_SINGLE_TOP);
        Icon symbol=Icon.createWithResource(c,c.getApplicationInfo().icon);
        if(op.startsWith("shade")){
            android.graphics.Bitmap tile=android.graphics.Bitmap.createBitmap(144,144,android.graphics.Bitmap.Config.ARGB_8888);
            android.graphics.Canvas canvas=new android.graphics.Canvas(tile);
            android.graphics.Paint pen=new android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG);
            pen.setColor(0xff1b2c36);
            canvas.drawCircle(72,72,70,pen);
            pen.setColor(android.graphics.Color.parseColor("#"+op.substring(5)));
            canvas.drawCircle(72,72,52,pen);
            symbol=Icon.createWithBitmap(tile);
        }
        ShortcutInfo entry=new ShortcutInfo.Builder(c,sid).setShortLabel(label).setLongLabel(label)
            .setIntent(intent).setRank(0).setIcon(symbol).build();
        if(pinned)return sm.isRequestPinShortcutSupported()&&sm.requestPinShortcut(entry,null);
        List<ShortcutInfo> list=new ArrayList<>();
        list.add(entry);
        List<ShortcutInfo> previous=new ArrayList<>(sm.getDynamicShortcuts());
        previous.sort((a,b)->Integer.compare(a.getRank(),b.getRank()));
        for(ShortcutInfo old:previous)if(!sid.equals(old.getId())&&list.size()<Math.min(3,sm.getMaxShortcutCountPerActivity()))
            list.add(new ShortcutInfo.Builder(c,old.getId()).setShortLabel(old.getShortLabel())
                .setRank(list.size()).setIntent(old.getIntent()).setIcon(Icon.createWithResource(c,c.getApplicationInfo().icon)).build());
        return sm.setDynamicShortcuts(list);
    }
    static void clear(Context c,String id){
        ShortcutManager sm=c.getSystemService(ShortcutManager.class);
        if(sm==null)return;
        List<String> ids=new ArrayList<>();
        for(ShortcutInfo old:sm.getDynamicShortcuts())if(old.getId().startsWith("act-"+id+"-"))ids.add(old.getId());
        if(!ids.isEmpty())sm.removeDynamicShortcuts(ids);
    }
    private static final int SESSION=55241;
    static void dismiss(Context c){
        c.getSystemService(android.app.NotificationManager.class).cancel(SESSION);
    }
    private static PendingIntent intent(Context c,String id,String operation){
        Intent i=new Intent(c,MainActivity.class).setAction(SHORTCUT).putExtra(PROJECT,id)
            .putExtra("control",operation).setData(android.net.Uri.parse("firelamp-panel://open/"+id+"/"+operation))
            .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP|Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(c,0,i,PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
    }
    static boolean panel(Context c,String id,int low,int high){
        if("".equals(id)){dismiss(c);return true;}
        if(!valid(id)||low<1||high>100||low>=high)return false;
        android.app.NotificationManager manager=c.getSystemService(android.app.NotificationManager.class);
        if(!manager.areNotificationsEnabled())return false;
        String key="lamp-session";
        manager.createNotificationChannel(new android.app.NotificationChannel(key,"Пульт на время сеанса",
                android.app.NotificationManager.IMPORTANCE_LOW));
        if(manager.getNotificationChannel(key).getImportance()==android.app.NotificationManager.IMPORTANCE_NONE)return false;
        SharedPreferences p=prefs(c);
        long stamp=p.getLong("time."+id,0);
        boolean fresh=stamp>0&&System.currentTimeMillis()>=stamp&&System.currentTimeMillis()-stamp<1800000L;
        String line=fresh?(p.getBoolean("on."+id,false)?"Свет включён":"Свет выключен"):"Нет свежих данных";
        int icon=resource(c,"drawable","ic_tile");
        android.app.Notification notice=new android.app.Notification.Builder(c,key)
            .setSmallIcon(icon).setContentTitle("FireLamp · "+line)
            .setContentText("Показание на момент закрепления")
            .setVisibility(android.app.Notification.VISIBILITY_PUBLIC).setOnlyAlertOnce(true).build();
        android.app.Notification.Builder b=new android.app.Notification.Builder(c,key)
            .setSmallIcon(icon).setContentTitle("FireLamp · "+line)
            .setContentText("Снимок на момент закрепления · до 30 минут")
            .setPublicVersion(notice).setVisibility(android.app.Notification.VISIBILITY_PRIVATE)
            .setContentIntent(intent(c,id,"home")).setOnlyAlertOnce(true)
            .setTimeoutAfter(1800000L).setOngoing(true);
        for(int value:new int[]{low,high})
            b.addAction(new android.app.Notification.Action.Builder(Icon.createWithResource(c,icon),value+"%",
                    intent(c,id,"bri"+value)).build());
        b.addAction(new android.app.Notification.Action.Builder(Icon.createWithResource(c,icon),"Выкл.",
                intent(c,id,"off")).build());
        manager.notify(SESSION,b.build());
        return true;
    }
    static boolean pin(Context c,String id,String name){
        if(!valid(id)||name==null||name.trim().isEmpty()||name.length()>28)return false;
        ShortcutManager sm=c.getSystemService(ShortcutManager.class);
        if(sm==null||!sm.isRequestPinShortcutSupported())return false;
        Intent intent=new Intent(c,MainActivity.class).setAction(SHORTCUT).putExtra(PROJECT,id)
            .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP|Intent.FLAG_ACTIVITY_SINGLE_TOP);
        String label=name.codePointCount(0,name.length())<=10?name:name.substring(0,name.offsetByCodePoints(0,9))+"…";
        return sm.requestPinShortcut(new ShortcutInfo.Builder(c,"room-"+id)
            .setShortLabel(label).setLongLabel(name).setIntent(intent)
            .setIcon(Icon.createWithResource(c,c.getApplicationInfo().icon)).build(),null);
    }
    static void forget(Context c,String id){
        dismiss(c);
        if(!valid(id))return;
        for(int slot:slots(c))if(id.equals(room(c,slot)))bind(c,slot,"","");
        configure(c,id,"","10,40,80","ffa966",false,false);
        prefs(c).edit().remove("time."+id).remove("state."+id).remove("until."+id).remove("on."+id)
            .remove("advanced."+id).remove("dynamic."+id).remove("name."+id).remove("shade."+id).remove("levels."+id).apply();
        clear(c,id);
        ShortcutManager sm=c.getSystemService(ShortcutManager.class);
        if(sm!=null)sm.disableShortcuts(Collections.singletonList("room-"+id),"Проект удалён");
    }
    @Override public void onUpdate(Context c,AppWidgetManager manager,int[] ids){
        for(int n:ids)paint(c,n);
    }
    @Override public void onDeleted(Context c,int[] ids){
        SharedPreferences.Editor editor=prefs(c).edit();
        for(int n:ids){
            schedule(c,n,Long.MAX_VALUE);
            editor.remove("room."+n).remove("title."+n);
        }
        editor.apply();
    }
}
