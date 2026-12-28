package ru.firelamp.remote;

import java.io.IOException;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;
import java.net.SocketTimeoutException;
import java.util.Arrays;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

public final class GarlandStreamTest {
    private static final String[] HOSTS={"http://127.0.0.1","http://127.0.0.2"};
    private static final class Events implements GarlandStream.Listener {
        final CountDownLatch frame=new CountDownLatch(1);
        final CountDownLatch error=new CountDownLatch(1);
        public void preview(byte[][] rgb) { frame.countDown(); }
        public void failed() { error.countDown(); }
    }

    private interface Action { void run() throws Exception; }

    private static void bad(Action action) throws Exception {
        try { action.run(); }
        catch (IllegalArgumentException | IOException expected) { return; }
        throw new AssertionError("Invalid parameters accepted");
    }

    private static void check(boolean ok) {
        if (!ok)throw new AssertionError();
    }

    private static GarlandStream.Config config(String... hosts) throws IOException {
        return new GarlandStream.Config(hosts,30,16,0,20,true,"-5",true);
    }

    private static void validate() throws Exception {
        bad(()->config("http://8.8.8.8"));
        bad(()->config("http://10.0.0.255"));
        bad(()->config("http://192.168.0.1","https://192.168.0.1:8080"));
        bad(()->config("http://127.0.0.1/path"));
        bad(()->config("http://127.0.0.1","http://127.0.0.2","http://127.0.0.3",
                "http://127.0.0.4","http://127.0.0.5"));
        bad(()->new GarlandStream.Config(HOSTS,31,16,0,20,true,"-5",false));
        bad(()->new GarlandStream.Config(HOSTS,30,16,0,101,true,"-5",false));
        bad(()->new GarlandStream.Config(HOSTS,30,16,4,20,true,"-5",false));
        bad(()->new GarlandStream.Config(HOSTS,30,16,0,20,true,"-81",false));
        check(config().temperature.equals(" -5°C"));
        bad(()->GarlandStream.packet(new byte[1439],480,1));
        bad(()->GarlandStream.packet(new byte[3],1,16));
        byte[] frame={4,5,6};
        check(Arrays.equals(GarlandStream.packet(frame,1,15),new byte[]{65,15,11,1,0,0,0,0,0,3,4,5,6}));
    }

    private static void quiet(DatagramSocket socket) throws IOException {
        socket.setSoTimeout(190);
        try { socket.receive(new DatagramPacket(new byte[1500],1500)); }
        catch(SocketTimeoutException expected) { return; }
        throw new AssertionError("Unexpected datagram");
    }

    private static byte[] receive(DatagramSocket socket) throws IOException {
        socket.setSoTimeout(2000);
        DatagramPacket packet=new DatagramPacket(new byte[1500],1500);
        socket.receive(packet);
        check(packet.getLength()==1450 && packet.getAddress().isLoopbackAddress());
        byte[] bytes=packet.getData();
        check(bytes[0]==65 && bytes[2]==11 && bytes[3]==1 && bytes[8]==5 && (bytes[9]&255)==160);
        return bytes;
    }

    private static void network() throws Exception {
        GarlandStream.Config c=config(HOSTS);
        Events events=new Events();
        AtomicInteger bound=new AtomicInteger();
        try (DatagramSocket a=new DatagramSocket(4048,c.targets[0]);
             DatagramSocket b=new DatagramSocket(4048,c.targets[1]);
             GarlandStream stream=new GarlandStream(c,(ip,s)->{
                 check(ip.isLoopbackAddress() && !s.getBroadcast());
                 bound.incrementAndGet();
             },events)) {
            stream.preview();
            check(events.frame.await(2,TimeUnit.SECONDS));
            quiet(a);
            check(bound.get()==0 && !stream.active());
            check(stream.start());
            for (int i=0;i<3;i++) {
                byte[] one=receive(a),two=receive(b);
                check(one[1]==i+1 && one[1]==two[1]);
            }
            stream.stop();
            check(bound.get()==2 && !stream.active());
            quiet(a);
            quiet(b);
        }
    }

    private static void demoAndFailure() throws Exception {
        Events events=new Events();
        GarlandStream.Binder reject=(ip,socket)->{ throw new IOException(); };
        try (GarlandStream stream=new GarlandStream(config(),reject,events)) {
            stream.preview();
            check(!stream.start() && events.frame.await(2,TimeUnit.SECONDS));
            check(events.error.getCount()==1);
        }
        try (GarlandStream stream=new GarlandStream(config(HOSTS),reject,events)) {
            check(stream.start());
            stream.preview();
            check(events.error.await(2,TimeUnit.SECONDS) && !stream.active());
        }
    }

    public static void main(String[] args) throws Exception {
        validate();
        demoAndFailure();
        network();
        System.out.println("GarlandStreamTest OK");
    }
}
