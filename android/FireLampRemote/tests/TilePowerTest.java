package ru.firelamp.remote;

import java.io.IOException;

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
    public static void main(String[] args)throws Exception{
        Fake lamp=new Fake();
        if(!TilePower.switchOnce(lamp)||TilePower.switchOnce(lamp)||lamp.sent!=2)throw new AssertionError();
        lamp=new Fake();lamp.offline=true;fails(lamp,0);
        lamp=new Fake();lamp.lost=true;fails(lamp,1);
        lamp=new Fake();lamp.stale=true;fails(lamp,1);
        System.out.println("Quick Settings power logic OK, including offline, lost reply and stale state");
    }
}
