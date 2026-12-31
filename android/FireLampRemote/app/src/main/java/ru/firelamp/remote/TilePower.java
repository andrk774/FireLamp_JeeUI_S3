package ru.firelamp.remote;

import java.io.IOException;

/** Only write an explicit target based on a fresh read. Never retry an uncertain write. */
final class TilePower {
    static final String WLED="/json/state";
    interface Fields { Object get(String key); }
    interface Endpoint {
        // Return null only for 404. Authentication and transport failures are final.
        Fields call(String method,String path,String body) throws Exception;
    }
    interface Lamp {
        boolean read() throws Exception;
        void send(boolean target) throws Exception;
    }
    // Detect on the first read, then keep the same protocol through confirmation.
    static Lamp remote(Endpoint endpoint) {
        return new Lamp() {
            private String path;
            private boolean power(Fields fields,boolean mini) throws IOException {
                if(fields==null || (mini && !"FireLamp Mini".equals(fields.get("profile"))))
                    throw new IOException();
                Object value=fields.get(mini?"pwr":"on");
                if(!(value instanceof Boolean))throw new IOException();
                return (Boolean)value;
            }
            @Override public boolean read() throws Exception {
                String next=path==null?WLED:path;
                Fields fields=endpoint.call("GET",next,"");
                if(path==null && fields==null){
                    next="/state";
                    fields=endpoint.call("GET",next,"");
                }
                boolean result=power(fields,!WLED.equals(next));
                path=next;
                return result;
            }
            @Override public void send(boolean target) throws Exception {
                if(path==null)throw new IOException();
                if(WLED.equals(path)){
                    Fields result=endpoint.call("POST",path,"{\"v\":false,\"on\":"+target+"}");
                    if(result==null || !Boolean.TRUE.equals(result.get("success")))throw new IOException();
                }else if(power(endpoint.call("POST","/cmd",target?"on=1":"off=1"),true)!=target){
                    throw new IOException();
                }
            }
        };
    }

    static boolean switchOnce(Lamp lamp) throws Exception {
        boolean target = !lamp.read();
        lamp.send(target);
        for (int i=0; i<3; ++i) {
            Thread.sleep(180);
            if (lamp.read()==target) return target;
        }
        throw new IOException("Unconfirmed state");
    }
}
