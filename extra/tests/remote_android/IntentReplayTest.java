package ru.firelamp.remote;
import android.app.SearchManager;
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
