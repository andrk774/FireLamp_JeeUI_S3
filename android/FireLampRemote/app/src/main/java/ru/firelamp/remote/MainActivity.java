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
    private boolean backPending;
    private android.webkit.ValueCallback<android.net.Uri[]> selection;

    @Override protected void onActivityResult(int code,int result,android.content.Intent intent) {
        super.onActivityResult(code,result,intent);
        if(code!=40 || selection==null)return;
        android.net.Uri uri=result==RESULT_OK && intent!=null ? intent.getData():null;
        boolean valid=false;
        if(uri!=null && "content".equals(uri.getScheme())){
            try{
                String mime=getContentResolver().getType(uri);
                valid="image/png".equals(mime)||"image/jpeg".equals(mime)||"image/gif".equals(mime);
            }catch(SecurityException ignored){}
        }
        selection.onReceiveValue(valid ? new android.net.Uri[]{uri}:null);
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
                if(selection!=null || !AssetClient.HOME.equals(view.getUrl()))return false;
                android.content.Intent picker=new android.content.Intent(android.content.Intent.ACTION_OPEN_DOCUMENT)
                        .addCategory(android.content.Intent.CATEGORY_OPENABLE).setType("image/*")
                        .putExtra(android.content.Intent.EXTRA_MIME_TYPES,new String[]{"image/png","image/jpeg","image/gif"});
                selection=callback;
                try{startActivityForResult(picker,40);return true;}
                catch(android.content.ActivityNotFoundException ex){selection=null;return false;}
            }
            @Override public boolean onConsoleMessage(ConsoleMessage message){return true;}
        });
        bridge=new NativeBridge(browser);
        browser.addJavascriptInterface(bridge,"Native");
        frame.addView(browser,new FrameLayout.LayoutParams(-1,-1));
        setContentView(frame);
        browser.loadUrl(AssetClient.HOME);
        if(Build.VERSION.SDK_INT>=33)
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT,this::back);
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
    @Override protected void onResume(){super.onResume();if(browser!=null)browser.onResume();}
    @Override protected void onPause(){if(browser!=null)browser.onPause();super.onPause();}

    @Override protected void onDestroy(){
        if(selection!=null){selection.onReceiveValue(null);selection=null;}
        if(bridge!=null)bridge.close();
        if(browser!=null){
            browser.removeJavascriptInterface("Native");
            browser.stopLoading();
            ((FrameLayout)browser.getParent()).removeView(browser);
            browser.destroy();
            browser=null;
        }
        super.onDestroy();
    }
}
