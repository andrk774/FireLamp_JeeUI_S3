package ru.firelamp.remote;
import android.app.SearchManager;
import android.app.Application;
import android.app.AlarmManager;
import android.appwidget.AppWidgetProviderInfo;
import android.widget.RemoteViews;
import org.robolectric.shadows.ShadowAlarmManager;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetHostView;
import android.os.Bundle;
import android.os.SystemClock;
import android.view.View;
import android.widget.Chronometer;
import android.widget.LinearLayout;
import android.widget.TextView;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.shadows.ShadowApplication;
import org.robolectric.shadows.ShadowAppWidgetManager;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Parcel;
import android.webkit.WebView;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.android.controller.ActivityController;
import org.robolectric.annotation.Config;
import org.robolectric.annotation.LooperMode;
import org.robolectric.shadows.ShadowWebView;
import org.robolectric.shadow.api.Shadow;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;
import java.lang.reflect.Field;
import static org.junit.Assert.*;

@RunWith(RobolectricTestRunner.class)
@Config(sdk={28,35})
@LooperMode(LooperMode.Mode.PAUSED)
public class IntentReplayTest {
 static Object field(MainActivity a,String name) throws Exception {
   Field f=MainActivity.class.getDeclaredField(name);f.setAccessible(true);return f.get(a);
 }
 static Intent sent(Intent intent) {
  Parcel parcel=Parcel.obtain();
  try{intent.writeToParcel(parcel,0);parcel.setDataPosition(0);return Intent.CREATOR.createFromParcel(parcel);}
  finally{parcel.recycle();}
 }
 static int resource(String type,String name){
  Application app=RuntimeEnvironment.getApplication();
  int id=app.getResources().getIdentifier(name,type,app.getPackageName());
  assertNotEquals(name,0,id);
  return id;
 }
 static <T extends View> T view(View parent,String name){
  T result=parent.findViewById(resource("id",name));
  assertNotNull(name,result);
  return result;
 }
 static void resize(Application app,int slot,int width,int height){
  Bundle options=new Bundle();
  options.putInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH,width);
  options.putInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT,height);
  AppWidgetManager manager=AppWidgetManager.getInstance(app);
  manager.updateAppWidgetOptions(slot,options);
  new RoomWidget().onAppWidgetOptionsChanged(app,manager,slot,options);
 }
 static void countdown(View root,int minutes){
  Chronometer clock=view(root,"sleep_remaining");
  if(minutes==0){assertEquals(View.GONE,clock.getVisibility());return;}
  assertEquals(View.VISIBLE,clock.getVisibility());
  assertTrue(clock.isCountDown());
  // Host inflation consumes real time while Robolectric pauses elapsedRealtime.
  android.content.SharedPreferences p=root.getContext().getSharedPreferences("room-widgets",0);
  String id="a".repeat(24);
  long end=p.getLong("until."+id,0),remaining=clock.getBase()-SystemClock.elapsedRealtime();
  assertEquals(minutes*60000L,end-p.getLong("time."+id,0));
  assertTrue(remaining>=end-System.currentTimeMillis()-100&&remaining<=minutes*60000L);
 }
 static AppWidgetHostView createHost(Application app,int slot){
  AppWidgetHostView host=new AppWidgetHostView(app);
  AppWidgetProviderInfo provider=new AppWidgetProviderInfo();
  provider.provider=new android.content.ComponentName(app,RoomWidget.class);
  host.setAppWidget(slot,provider);
  return host;
 }
 static void hostLayout(Application app,AppWidgetHostView host,int slot,int width,int height,int columns){
  resize(app,slot,width,height);
  // Parcel the complete hierarchy to catch missing RemoteViews actions in a launcher.
  Parcel data=Parcel.obtain();
  try{
   RoomWidget.render(app,slot).writeToParcel(data,0);
   data.setDataPosition(0);
   host.updateAppWidget(RemoteViews.CREATOR.createFromParcel(data));
  }finally{data.recycle();}
  float density=app.getResources().getDisplayMetrics().density;
  host.measure(View.MeasureSpec.makeMeasureSpec(Math.round(width*density),View.MeasureSpec.EXACTLY),
    View.MeasureSpec.makeMeasureSpec(Math.round(height*density),View.MeasureSpec.EXACTLY));
  host.layout(0,0,host.getMeasuredWidth(),host.getMeasuredHeight());
  LinearLayout rooms=view(host,"rooms");
  assertEquals(columns,rooms.getChildCount());
  int right=0;
  for(int i=0;i<columns;i++){
   View column=rooms.getChildAt(i);
   assertTrue(column.getLeft()>=right);
   assertTrue(column.getWidth()>=120*density);
   assertTrue(view(column,"power").getWidth()>=47*density);
   right=column.getRight();
  }
  assertTrue(right<=rooms.getWidth());
 }
 @Test public void widgetRoomsAndTimer() throws Exception {
  Application app=RuntimeEnvironment.getApplication();
  ShadowApplication actions=Shadow.extract(app);
  ShadowAppWidgetManager widgets=Shadow.extract(AppWidgetManager.getInstance(app));
  int slot=widgets.createWidget(RoomWidget.class,resource("layout","room_widget"));
  resize(app,slot,150,95);
  String a="a".repeat(24),b="b".repeat(24);
  assertTrue(RoomWidget.bind(app,slot,a,"Кухня"));
  assertTrue(RoomWidget.configure(app,a,"Кухня","10,40,80","999999",true,false));
  assertTrue(RoomWidget.configure(app,b,"Сад","20,50,100","111111",true,false));
  RoomWidget.report(app,a,"Кухня",true,128,15);
  RoomWidget.report(app,b,"Сад",false,0,0);
  AppWidgetHostView host=createHost(app,slot);
  hostLayout(app,host,slot,150,95,1);
  View root=widgets.getViewFor(slot);
  LinearLayout rooms=view(root,"rooms");
  assertEquals(1,rooms.getChildCount());
  assertEquals(View.VISIBLE,view(root,"power").getVisibility());
  assertEquals(View.GONE,view(root,"steps").getVisibility());
  countdown(root,15);
  RoomWidget.report(app,a,"Кухня",true,128,25);
  countdown(widgets.getViewFor(slot),25);
  hostLayout(app,host,slot,400,200,2);
  hostLayout(app,host,slot,150,95,1);
  assertEquals(View.GONE,view(host,"steps").getVisibility());
  hostLayout(app,host,slot,400,200,2);
  rooms=view(widgets.getViewFor(slot),"rooms");
  assertEquals(2,rooms.getChildCount());
  View first=rooms.getChildAt(0),second=rooms.getChildAt(1);
  assertEquals("Кухня",((TextView)view(first,"room_label")).getText());
  assertEquals("Сад",((TextView)view(second,"room_label")).getText());
  assertEquals(View.VISIBLE,view(second,"steps").getVisibility());
  assertEquals(0xff000000,((TextView)view(first,"shade")).getCurrentTextColor());
  assertEquals(0xffffffff,((TextView)view(second,"shade")).getCurrentTextColor());
  assertEquals("50%",((TextView)view(second,"normal")).getText());
  countdown(second,0);
  for(View col:new View[]{first,second}){
   String id=col==first?a:b;
   for(String key:new String[]{"power","extend","normal"}){
    assertTrue(view(col,key).performClick());
    assertEquals("review:"+id+":"+(key.equals("normal")?(col==first?"bri40":"bri50"):key),
         RoomWidget.target(app,actions.getNextStartedActivity()));
   }
  }
  android.content.SharedPreferences prefs=app.getSharedPreferences("room-widgets",0);
  // The firmware rounds a live countdown up to a whole minute. Polling again
  // within that minute must not indefinitely reset the countdown.
  long deadline=System.currentTimeMillis()+25*60000L-20000L;
  prefs.edit().putLong("until."+a,deadline).apply();
  RoomWidget.report(app,a,"Кухня",true,128,25);
  assertEquals(deadline,prefs.getLong("until."+a,0));
  prefs.edit().putLong("until."+a,System.currentTimeMillis()-1).apply();
  ShadowAlarmManager alarms=Shadow.extract(app.getSystemService(AlarmManager.class));
  assertEquals(1,alarms.getScheduledAlarms().size());
  alarms.fireAlarm(alarms.peekNextScheduledAlarm());
  org.robolectric.shadows.ShadowLooper.idleMainLooper();
  countdown(widgets.getViewFor(slot),0);
  RoomWidget.report(app,a,"Кухня",true,128,60);
  prefs.edit().putLong("time."+a,System.currentTimeMillis()-1800001L).apply();
  alarms.fireAlarm(alarms.peekNextScheduledAlarm());
  org.robolectric.shadows.ShadowLooper.idleMainLooper();
  root=widgets.getViewFor(slot);
  countdown(root,0);
  assertTrue(((TextView)view(root,"room_state")).getText().toString().contains("Устарело"));
  RoomWidget.report(app,a,"Кухня",true,128,10);
  RoomWidget.offline(app,a);
  countdown(widgets.getViewFor(slot),0);
  assertTrue(view(second,"power").performClick());
  Intent previousRoom=actions.getNextStartedActivity();
  RoomWidget.scope(app,new JSONArray().put(a));
  assertEquals("invalid",RoomWidget.target(app,previousRoom));
  assertEquals(1,((LinearLayout)view(widgets.getViewFor(slot),"rooms")).getChildCount());
  RoomWidget.report(app,a,"Кухня",false,0,0);
  assertFalse(alarms.getScheduledAlarms().isEmpty());
  RoomWidget.scope(app,new JSONArray());
  root=widgets.getViewFor(slot);
  assertEquals(View.GONE,view(root,"power").getVisibility());
  assertEquals(View.GONE,view(root,"steps").getVisibility());
  new RoomWidget().onDeleted(app,new int[]{slot});
  assertTrue(alarms.getScheduledAlarms().isEmpty());
 }
 @Test public void sendAndConsumeRoomIntents() throws Exception {
  JSONArray packet=new JSONArray();
  Intent first=sent(new Intent(Intent.ACTION_SEARCH).putExtra(SearchManager.QUERY," КУХНЯ "));
  ActivityController<MainActivity> controller=Robolectric.buildActivity(MainActivity.class,first).create().start().resume();
  try{
   MainActivity activity=controller.get();
   NativeBridge nativeBridge=(NativeBridge)field(activity,"bridge");
   WebView web=(WebView)field(activity,"browser");
   ShadowWebView shadow=Shadow.extract(web);
   assertSame(nativeBridge,shadow.getJavascriptInterface("Native"));
   assertEquals("find: КУХНЯ ",nativeBridge.takeRoom());assertEquals("",nativeBridge.takeRoom());
   for(String action:new String[]{Intent.ACTION_SEARCH,Intent.ACTION_VIEW}){
    for(String name:new String[]{"Кухня","Детская","Зимний сад"}){
     Intent intent=new Intent(action);
     if(action.equals(Intent.ACTION_SEARCH))intent.putExtra(SearchManager.QUERY,name);
     else intent.setData(Uri.parse("firelamp://room/"+Uri.encode(name)));
     android.content.ComponentName component=intent.resolveActivity(activity.getPackageManager());
     assertNotNull("Must resolve an implicit "+action+" through the installed manifest",component);
     assertEquals(MainActivity.class.getName(),component.getClassName());
     controller.newIntent(sent(intent));
     String value=nativeBridge.takeRoom();
     assertEquals("find:"+name,value);assertEquals("",nativeBridge.takeRoom());
     assertEquals("window.openRequestedRoom?.()",shadow.getLastEvaluatedJavascript());
     packet.put(new JSONObject().put("action",action).put("route",value));
    }
   }
   for(Intent invalid:new Intent[]{
       new Intent(Intent.ACTION_SEARCH).putExtra(SearchManager.QUERY,new String(new char[61]).replace((char)0,'x')),
       new Intent(Intent.ACTION_VIEW,Uri.parse("firelamp://room/First/off")),
       new Intent(Intent.ACTION_VIEW,Uri.parse("firelamp://room/First?on=1"))}){
     controller.newIntent(sent(invalid));assertEquals("invalid",nativeBridge.takeRoom());
   }
   Files.write(Paths.get("routes-"+Build.VERSION.SDK_INT+".json"),packet.toString(2).getBytes(StandardCharsets.UTF_8));
   System.out.println("Robolectric API "+Build.VERSION.SDK_INT+" dispatched SEARCH and VIEW to Remote MainActivity and the registered Native bridge.");
  }finally{controller.pause().stop().destroy();}
 }
}
