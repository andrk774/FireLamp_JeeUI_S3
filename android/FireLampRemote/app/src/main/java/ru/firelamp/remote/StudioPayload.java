package ru.firelamp.remote;

import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.Locale;
import java.util.regex.Pattern;

/** Strict export formats only. No web URLs, paths, URI decoding or unbounded allocation. */
final class StudioPayload {
    enum Input {
        IMAGE("image/png","image/jpeg"), ANIMATION("image/png","image/jpeg","image/gif"),
        JSON("application/json","text/json","application/octet-stream","text/plain"),
        GPL("text/plain","application/x-gimp-palette","application/octet-stream");
        final String[] mimes;
        Input(String... types){this.mimes=types;}
        static Input choose(String[] types){
            Input result=IMAGE;
            if(types==null)return result;
            for(String type:types){
                if(type==null)continue;
                for(String part:type.toLowerCase(Locale.ROOT).split(",")){
                    String t=part.trim();
                    if(t.equals(".json")||t.equals("application/json")||t.equals("text/json"))return JSON;
                    if(t.equals(".gpl")||t.equals("text/plain")||t.equals("application/x-gimp-palette"))result=GPL;
                    if(t.equals("image/gif"))result=ANIMATION;
                }
            }
            return result;
        }
        boolean accepts(String mime,String name){
            boolean known=false;
            for(String m:mimes)if(m.equals(mime))known=true;
            if(!known)return false;
            String filename=name==null?"":name.toLowerCase(Locale.ROOT);
            if(this==JSON)return "application/json".equals(mime)||"text/json".equals(mime)||filename.endsWith(".json");
            if(this==GPL)return !"application/octet-stream".equals(mime)||filename.endsWith(".gpl");
            return true;
        }
    }
    static final int LIMIT=2*1024*1024;
    private static final Pattern NAME=Pattern.compile("[\\p{L}\\p{N}][\\p{L}\\p{N}_ -]{0,71}\\.(png|json|html)");
    private static final byte[] PNG={(byte)137,80,78,71,13,10,26,10};
    final String name,mime;
    final byte[] bytes;
    final String json;

    private StudioPayload(String name,String mime,byte[] bytes,String json){
        this.name=name;
        this.mime=mime;
        this.bytes=bytes;
        this.json=json;
    }
    static boolean validName(String value){
        return value!=null&&value.length()<=77&&NAME.matcher(value).matches();
    }
    static StudioPayload parse(String name,String data,boolean share) throws IOException {
        if(!validName(name)||data==null||data.length()>((LIMIT+2)/3)*4+64)throw new IOException();
        boolean json=name.endsWith(".json"),png=name.endsWith(".png");
        if(share&&!json)throw new IOException();
        String mime=json?"application/json":png?"image/png":"text/html";
        int split=data.indexOf(',');
        if(split<=0||split>64)throw new IOException();
        String header=data.substring(0,split).toLowerCase(Locale.ROOT);
        if(!header.equals("data:"+mime+";base64")&&
                (png||!header.equals("data:"+mime+";charset=utf-8;base64")))throw new IOException();
        String body=data.substring(split+1);
        if(body.isEmpty()||body.length()%4!=0)throw new IOException();
        byte[] bytes;
        try{bytes=Base64.getDecoder().decode(body);}
        catch(IllegalArgumentException bad){throw new IOException();}
        if(bytes.length>LIMIT||!Base64.getEncoder().encodeToString(bytes).equals(body))throw new IOException();
        if(png){
            if(bytes.length<45)throw new IOException();
            for(int i=0;i<PNG.length;i++)if(bytes[i]!=PNG[i])throw new IOException();
            ByteBuffer b=ByteBuffer.wrap(bytes);
            if(b.getInt(8)!=13||b.getInt(12)!=0x49484452||b.getInt(bytes.length-8)!=0x49454e44)
                throw new IOException();
            if(b.getInt(16)<=0||b.getInt(20)<=0)throw new IOException();
            return new StudioPayload(name,mime,bytes,null);
        }
        String text=StandardCharsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(bytes)).toString();
        if(text.indexOf('\0')>=0)throw new IOException();
        text=text.trim();
        if(json){
            if(!(text.startsWith("{")&&text.endsWith("}")||text.startsWith("[")&&text.endsWith("]")))
                throw new IOException();
            // Reject excessive nesting before passing data to Android's JSON parser.
            int depth=0;
            boolean quoted=false;
            for(int i=0;i<text.length();i++){
                char ch=text.charAt(i);
                if(quoted&&ch=='\\'){i++;continue;}
                if(ch=='"')quoted=!quoted;
                if(!quoted){
                    if((ch=='{'||ch=='[')&&++depth>64)throw new IOException();
                    if((ch=='}'||ch==']')&&--depth<0)throw new IOException();
                }
            }
            if(quoted||depth!=0)throw new IOException();
        }else{
            String lead=text.substring(0,Math.min(32,text.length())).toLowerCase(Locale.ROOT);
            if(!lead.startsWith("<!doctype html>")&&!lead.startsWith("<html")&&!lead.startsWith("<meta charset"))
                throw new IOException();
        }
        return new StudioPayload(name,mime,bytes,json?text:null);
    }
}
