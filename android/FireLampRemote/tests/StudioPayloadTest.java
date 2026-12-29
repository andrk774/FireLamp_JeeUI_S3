package ru.firelamp.remote;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Base64;

public final class StudioPayloadTest {
    private static String encode(String text){
        return Base64.getEncoder().encodeToString(text.getBytes(StandardCharsets.UTF_8));
    }
    private static void reject(String name,String data,boolean share)throws Exception{
        try{StudioPayload.parse(name,data,share);}
        catch(IOException expected){return;}
        throw new AssertionError("Should reject "+name);
    }
    public static void main(String[] args)throws Exception{
        StudioPayload.Input bundle=StudioPayload.Input.choose(new String[]{".json,application/json"});
        StudioPayload.Input palette=StudioPayload.Input.choose(new String[]{"text/plain",".gpl"});
        if(bundle!=StudioPayload.Input.JSON||!bundle.accepts("application/json","file.json")||
           !bundle.accepts("application/octet-stream","file.JSON")||bundle.accepts("text/plain","file.txt")||
           palette!=StudioPayload.Input.GPL||!palette.accepts("application/octet-stream","file.gpl")||
           palette.accepts("application/octet-stream","file.svg")||palette.accepts("image/png","file.gpl")||
           StudioPayload.Input.IMAGE.accepts("image/gif","a.gif")||
           !StudioPayload.Input.choose(new String[]{"image/gif"}).accepts("image/gif","a.gif"))throw new AssertionError();
        String prefix="data:application/json;base64,";
        String doc="{\"title\":\"Рюкзак\",\"data\":[1,2,3],\"escaped\":\"{\\\"\"}";
        String json=prefix+encode(doc);
        StudioPayload p=StudioPayload.parse("Мой проект 1.json",json,true);
        if(!doc.equals(p.json)||!"application/json".equals(p.mime))throw new AssertionError();
        String html="data:text/html;charset=UTF-8;base64,"+encode("<!DOCTYPE html><title>Test</title>");
        StudioPayload.parse("FireLamp.html",html,false);
        String png="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO6jR9sAAAAASUVORK5CYII=";
        StudioPayload.parse("FireLamp-1.png",png,false);
        reject("FireLamp.png",png,true);
        reject("FireLamp.html",html,true);
        for(String name:new String[]{"","../../x.json","123.png","abc.svg","x.json.exe","x%2ejson",
                ".json","x\u0000.json","foo/bar.json","C:\\user.json","x\u202Eexe.json","x.json\n"})
            reject(name,json,false);
        for(String bad:new String[]{"https://example.invalid/a.json","data:application/json,{}",
                "data:text/plain;base64,e30=",prefix+"e30",prefix+"e3$=",prefix+"e30=\n",prefix+"e31=",
                prefix+encode("hello"),prefix+encode("{{}"),prefix+encode("{\u0000}"),prefix+"/w=="})
            reject("FireLamp.json",bad,false);
        reject("Test.png","data:image/png;base64,"+encode("not an image"),false);
        reject("Test.html","data:text/html;base64,"+encode("<svg/>"),false);
        reject("Test.json",prefix+Base64.getEncoder().encodeToString(new byte[StudioPayload.LIMIT+1]),false);
        System.out.println("Studio exports OK. Strict file names, MIME, base64, size, text and JSON-only sharing.");
    }
}
