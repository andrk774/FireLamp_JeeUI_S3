package ru.firelamp.remote;

import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

public final class TilePowerTest {
    private static final class Fake implements TilePower.Lamp {
        boolean state, offline, lost, stale;
        int sent;
        @Override public boolean read() throws IOException{
            if(offline)throw new IOException();
            return state;
        }
        @Override public void send(boolean next){
            ++sent;
            if(!stale)state=next;
            if(lost)offline=true;
        }
    }
    private static void fails(Fake lamp,int writes)throws Exception{
        try{TilePower.switchOnce(lamp);throw new AssertionError("Expected failure");}
        catch(IOException expected){if(lamp.sent!=writes)throw new AssertionError("Repeated or unexpected write");}
    }
    private static void protocol(boolean mini,boolean before)throws Exception{
        List<String> calls=new ArrayList<>();
        boolean[] state={before};
        TilePower.Lamp lamp=TilePower.remote((method,path,body)->{
            calls.add(method+" "+path+" "+body);
            if(mini && "/json/state".equals(path))return null;
            if("POST".equals(method)){
                state[0]=!before;
                if(!mini)return Map.of("success",true)::get;
            }
            if(mini)return Map.of("profile","FireLamp Mini","pwr",state[0])::get;
            return Map.of("on",state[0])::get;
        });
        if(TilePower.switchOnce(lamp)==before)throw new AssertionError();
        List<String> expected=mini
                ? List.of("GET /json/state ","GET /state ","POST /cmd "+(before?"off=1":"on=1"),"GET /state ")
                : List.of("GET /json/state ","POST /json/state {\"v\":false,\"on\":"+!before+"}","GET /json/state ");
        if(!expected.equals(calls))throw new AssertionError(calls);
    }
    private static void rejected(TilePower.Endpoint endpoint)throws Exception{
        try{TilePower.switchOnce(TilePower.remote(endpoint));throw new AssertionError("Expected rejected reply");}
        catch(IOException expected){/* No write without a recognized, complete state. */}
    }
    private static void invalidResponses()throws Exception{
        for(Map<String,?> invalid : List.of(Map.of("profile","FireLamp Lite","pwr",true),
                Map.of("profile","FireLamp Mini","pwr",1),Map.of("pwr",false))) {
            rejected((method,path,body)->{
                if(!"GET".equals(method))throw new AssertionError("Unexpected write");
                return "/json/state".equals(path)?null:invalid::get;
            });
        }
        rejected((method,path,body)->{
            if(!"GET".equals(method)||!"/json/state".equals(path))throw new AssertionError("Unexpected fallback");
            throw new IOException("Not a 404");
        });
        List<String> writes=new ArrayList<>();
        rejected((method,path,body)->{
            if("/json/state".equals(path))return null;
            if("POST".equals(method))writes.add(path);
            return Map.of("profile","FireLamp Mini","pwr",false)::get;
        });
        if(!writes.equals(List.of("/cmd")))throw new AssertionError(writes);
    }
    public static void main(String[] args)throws Exception{
        for(boolean before:new boolean[]{true,false}){
            protocol(true,before);
            protocol(false,before);
        }
        invalidResponses();
        Fake lamp=new Fake();
        if(!TilePower.switchOnce(lamp)||TilePower.switchOnce(lamp)||lamp.sent!=2)throw new AssertionError();
        lamp=new Fake();lamp.offline=true;fails(lamp,0);
        lamp=new Fake();lamp.lost=true;fails(lamp,1);
        lamp=new Fake();lamp.stale=true;fails(lamp,1);
        System.out.println("Quick Settings power logic OK, including offline, lost reply and stale state");
    }
}
