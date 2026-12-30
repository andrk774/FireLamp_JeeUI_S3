package ru.firelamp.remote;

import android.app.Activity;
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
import android.view.WindowInsets;
import android.webkit.ConsoleMessage;
import android.webkit.CookieManager;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.widget.FrameLayout;

public final class MainActivity extends Activity {
    private static final int BAR=0xff10151c;
    private WebView browser;
    private NativeBridge bridge;
    private LampDiscovery discovery;
    private boolean backPending;
    final StudioDocument studio=new StudioDocument();
    private boolean checkingOwner;
    final SceneTag tagWriter=new SceneTag(this);
    private String screenTarget,screenConfig;
    private String waitingPanel;
    private int panelLow,panelHigh;
    boolean pickerBusy(){return checkingOwner||screenTarget!=null||waitingPanel!=null||tagWriter.busy()||selection!=null || playlist.busy() || studio.busy();}
    final RadioDocument playlist = new RadioDocument();
    private android.webkit.ValueCallback<android.net.Uri[]> selection;

    private StudioPayload.Input input;
    private boolean multiple;

    private android.net.Uri[] selectedUris(android.content.Intent intent){
        if(input==null||intent==null)return null;
        android.content.ClipData items=intent.getClipData();
        int count=items==null?1:items.getItemCount();
        if(count<1||count>(multiple?10:1))return null;
        android.net.Uri[] files=new android.net.Uri[count];
        long remaining=input==StudioPayload.Input.JSON?StudioPayload.LIMIT:
                input==StudioPayload.Input.GPL?65536L:6000000L;
        try{
            for(int i=0;i<count;i++){
                android.net.Uri uri=items==null?intent.getData():items.getItemAt(i).getUri();
                if(uri==null||!"content".equals(uri.getScheme()))return null;
                String mime=getContentResolver().getType(uri),name="";
                if(input==StudioPayload.Input.JSON||input==StudioPayload.Input.GPL){
                    String[] columns={android.provider.OpenableColumns.DISPLAY_NAME,android.provider.OpenableColumns.SIZE};
                    try(android.database.Cursor cursor=getContentResolver().query(uri,columns,null,null,null)){
                        if(cursor!=null&&cursor.moveToFirst()){
                            int n=cursor.getColumnIndex(columns[0]),b=cursor.getColumnIndex(columns[1]);
                            if(n>=0)name=cursor.getString(n);
                            if(b>=0&&!cursor.isNull(b)){
                                long size=cursor.getLong(b);
                                if(size<0||size>remaining)return null;
                                remaining-=size;
                            }
                        }
                    }
                }
                if(!input.accepts(mime,name))return null;
                files[i]=uri;
            }
        }catch(RuntimeException invalid){return null;}
        return files;
    }

    @SuppressWarnings("deprecation")
    void unlockAlbum(){
        if(browser==null||checkingOwner)return;
        if(pickerBusy()||!browser.hasWindowFocus()){
            browser.evaluateJavascript("window.albumResponse?.(false)",null);
            return;
        }
        android.app.KeyguardManager keys=getSystemService(android.app.KeyguardManager.class);
        if(keys!=null&&keys.isDeviceSecure()){
            android.content.Intent confirm=keys.createConfirmDeviceCredentialIntent(
                    "FireLamp · личный альбом","Подтвердите доступ к сохранённым работам");
            if(confirm!=null){
                try{checkingOwner=true;startActivityForResult(confirm,71);return;}
                catch(RuntimeException unavailable){checkingOwner=false;}
            }
        }
        browser.evaluateJavascript("window.albumResponse?.(false)",null);
    }
    private void report(String status){
        android.widget.Toast.makeText(this,status,android.widget.Toast.LENGTH_LONG).show();
    }
    void askPanel(String id,int low,int high){
        if(Build.VERSION.SDK_INT<33||pickerBusy()||!hasWindowFocus()){
            report("Не удалось запросить разрешение. Повторите после возврата в приложение.");
            return;
        }
        waitingPanel=id;panelLow=low;panelHigh=high;
        try{requestPermissions(new String[]{android.Manifest.permission.POST_NOTIFICATIONS},73);}
        catch(RuntimeException denied){waitingPanel=null;report("Уведомления недоступны.");}
    }
    @Override public void onRequestPermissionsResult(int request,String[] permissions,int[] results){
        super.onRequestPermissionsResult(request,permissions,results);
        if(request!=73||waitingPanel==null)return;
        String id=waitingPanel;waitingPanel=null;
        try{
            if(results.length==1&&results[0]==android.content.pm.PackageManager.PERMISSION_GRANTED&&
                    RoomWidget.panel(this,id,panelLow,panelHigh)){
                report("Панель закреплена на время сеанса.");return;
            }
        }catch(RuntimeException ignored){}
        report("Панель не закреплена. Проверьте разрешение на уведомления.");
    }
    void requestScreen(String address,String config){
        if(ScreenLightService.inUse()){report(ScreenLightService.ACTIVE);return;}
        if(pickerBusy()||!hasWindowFocus())return;
        try{
            LocalHttp.base(address);
            ScreenLightService.parse(config);
            screenTarget=address;screenConfig=config;
            android.media.projection.MediaProjectionManager manager=
                    getSystemService(android.media.projection.MediaProjectionManager.class);
            startActivityForResult(manager.createScreenCaptureIntent(),72);
        }catch(Exception ex){
            screenTarget=screenConfig=null;
            report("Режим экрана недоступен или неверны настройки.");
        }
    }
    void protectAlbum(boolean active){
        int flag=android.view.WindowManager.LayoutParams.FLAG_SECURE;
        if(active)getWindow().addFlags(flag);else getWindow().clearFlags(flag);
    }
    @Override protected void onActivityResult(int code,int result,android.content.Intent intent) {
        super.onActivityResult(code,result,intent);
        if(code==72){
            String address=screenTarget,config=screenConfig;
            screenTarget=screenConfig=null;
            if(address==null||intent==null||result!=RESULT_OK){report("Доступ к экрану не предоставлен.");return;}
            try{
                startForegroundService(new android.content.Intent(this,ScreenLightService.class)
                    .putExtra("grant",intent).putExtra("target",address).putExtra("config",config));
            }catch(RuntimeException ex){report("Система запретила запуск подсветки.");}
            return;
        }
        if(code==71){
            if(checkingOwner&&browser!=null){
                checkingOwner=false;
                browser.evaluateJavascript("window.albumResponse?.("+(result==RESULT_OK)+")",null);
            }
            return;
        }
        if(code==StudioDocument.SAVE||code==StudioDocument.SHARE){
            studio.result(this,browser,code,result,intent);
            return;
        }
        if (code == RadioDocument.PICK) { playlist.result(this, browser, result, intent); return; }
        if(code!=40 || selection==null)return;
        android.net.Uri[] files=result==RESULT_OK?selectedUris(intent):null;
        if(files==null&&result==RESULT_OK)android.widget.Toast.makeText(this,
                "Проверьте тип, размер и количество файлов",android.widget.Toast.LENGTH_SHORT).show();
        selection.onReceiveValue(files);
        input=null;
        selection=null;
    }

    @SuppressWarnings({"deprecation","SetJavaScriptEnabled"})
    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        Window window=getWindow();
        window.setBackgroundDrawable(new ColorDrawable(Color.BLACK));
        FrameLayout frame=new FrameLayout(this);
        frame.setBackgroundColor(BAR);
        if(Build.VERSION.SDK_INT>=30) {
            window.setDecorFitsSystemWindows(false);
            frame.setOnApplyWindowInsetsListener((v,insets)->{
                android.graphics.Insets pad=insets.getInsets(WindowInsets.Type.systemBars() |
                        WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                v.setPadding(pad.left,pad.top,pad.right,pad.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        if(Build.VERSION.SDK_INT<35){
            window.setStatusBarColor(BAR);
            window.setNavigationBarColor(BAR);
        }
        WebView.setWebContentsDebuggingEnabled(false);
        browser=new WebView(this);
        browser.setBackgroundColor(Color.BLACK);
        browser.setSaveEnabled(false);
        browser.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        WebSettings settings=browser.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setBlockNetworkLoads(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setSupportMultipleWindows(false);
        settings.setGeolocationEnabled(false);
        CookieManager.getInstance().setAcceptCookie(false);
        browser.setDownloadListener((url,ua,disp,mime,size)->{});
        browser.setWebViewClient(new AssetClient(getAssets()));
        browser.setWebChromeClient(new WebChromeClient(){
            @Override public boolean onShowFileChooser(WebView view,
                    android.webkit.ValueCallback<android.net.Uri[]> callback,FileChooserParams params) {
                if(pickerBusy() || !AssetClient.HOME.equals(view.getUrl()))return false;
                input=StudioPayload.Input.choose(params.getAcceptTypes());
                multiple=input==StudioPayload.Input.JSON&&params.getMode()==FileChooserParams.MODE_OPEN_MULTIPLE;
                android.content.Intent picker=new android.content.Intent(android.content.Intent.ACTION_OPEN_DOCUMENT)
                        .addCategory(android.content.Intent.CATEGORY_OPENABLE).setType("*/*")
                        .putExtra(android.content.Intent.EXTRA_ALLOW_MULTIPLE,multiple)
                        .putExtra(android.content.Intent.EXTRA_MIME_TYPES,input.mimes);
                selection=callback;
                try{startActivityForResult(picker,40);return true;}
                catch(android.content.ActivityNotFoundException ex){selection=null;return false;}
            }
            @Override public boolean onConsoleMessage(ConsoleMessage message){return true;}
        });
        bridge=new NativeBridge(browser);
        browser.addJavascriptInterface(bridge,"Native");
        discovery=new LampDiscovery(browser);
        browser.addJavascriptInterface(discovery,"LampSearch");
        frame.addView(browser,new FrameLayout.LayoutParams(-1,-1));
        setContentView(frame);
        if(state==null)bridge.openRoom(getIntent());
        browser.loadUrl(AssetClient.HOME);
        if(Build.VERSION.SDK_INT>=33)
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT,this::back);
    }

    @SuppressWarnings("deprecation")
    @Override protected void onNewIntent(android.content.Intent intent){
        super.onNewIntent(intent);
        if(bridge!=null){
            bridge.openRoom(intent);
            browser.evaluateJavascript("window.openRequestedRoom?.()",null);
        }
    }

    @SuppressWarnings("deprecation")
    private void back(){
        if(backPending || browser==null)return;
        backPending=true;
        browser.evaluateJavascript("typeof window.onAppBack==='function' && window.onAppBack()===true",result->{
            backPending=false;
            if(browser!=null && !"true".equals(result))super.onBackPressed();
        });
    }

    @SuppressWarnings("deprecation")
    @Override public void onBackPressed(){back();}
    @Override protected void onResume(){
        super.onResume();
        if(browser!=null)browser.onResume();
        if(discovery!=null)discovery.resume();
    }
    @Override protected void onPause(){
        if(discovery!=null)discovery.pause();
        tagWriter.cancel();
        if(bridge!=null)bridge.closeSound();
        if(browser!=null){
            browser.evaluateJavascript("window.lockAlbum?.()",null);
            browser.onPause();
        }
        super.onPause();
    }

    @Override public boolean dispatchKeyEvent(android.view.KeyEvent event){
        int key=event.getKeyCode();
        if(bridge!=null&&browser!=null&&hasWindowFocus()&&bridge.lampKeys&&
                (key==android.view.KeyEvent.KEYCODE_VOLUME_DOWN||key==android.view.KeyEvent.KEYCODE_VOLUME_UP)){
            if(event.getAction()==android.view.KeyEvent.ACTION_DOWN&&event.getRepeatCount()==0)
                browser.evaluateJavascript(key==android.view.KeyEvent.KEYCODE_VOLUME_UP?
                        "window.lampKey?.(1)":"window.lampKey?.(-1)",null);
            return true;
        }
        return super.dispatchKeyEvent(event);
    }

    @Override protected void onDestroy(){
        tagWriter.cancel();
        if(selection!=null){selection.onReceiveValue(null);selection=null;}
        if(bridge!=null)bridge.close();
        if(discovery!=null)discovery.close();
        if(browser!=null){
            browser.removeJavascriptInterface("LampSearch");
            browser.removeJavascriptInterface("Native");
            browser.stopLoading();
            ((FrameLayout)browser.getParent()).removeView(browser);
            browser.destroy();
            browser=null;
        }
        super.onDestroy();
    }
}
