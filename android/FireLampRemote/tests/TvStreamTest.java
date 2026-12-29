package ru.firelamp.remote;

import java.io.IOException;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;
import java.net.SocketTimeoutException;
import java.nio.ByteBuffer;
import java.util.Arrays;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

/** Synthetic NV21 input. No camera, Android runtime, DNS or non-loopback traffic. */
public final class TvStreamTest {
    private static final int W = 96, H = 64;
    private static final String LOCAL = "127.0.0.1";
    private static final TvStream.Config C = new TvStream.Config(2, 2, 0, false, 100, 0, 20);
    private static final AtomicInteger bindings = new AtomicInteger();
    private static final TvStream.Binder BIND = (ip, socket) -> {
        check(ip.isLoopbackAddress());
        bindings.incrementAndGet();
    };

    private static void check(boolean ok) {
        if (!ok) throw new AssertionError();
    }

    private static void bad(Runnable action) {
        try { action.run(); }
        catch (IllegalArgumentException expected) { return; }
        throw new AssertionError("Invalid settings accepted");
    }

    private static byte[] solid(int y, int u, int v) {
        byte[] frame = new byte[W * H * 3 / 2];
        Arrays.fill(frame, 0, W * H, (byte) y);
        for (int i = W * H; i < frame.length; i += 2) {
            frame[i] = (byte) v;
            frame[i+1] = (byte) u;
        }
        return frame;
    }

    private static void sampling() {
        int[] levels = {48,80,120,190};
        byte[] frame = solid(16,128,128);
        for (int y = H/4; y < 3*H/4; y++)
            for (int x = W/4; x < 3*W/4; x++)
                frame[y*W+x] = (byte) levels[y < H/2 ? x < W/2 ? 0 : 1 : x < W/2 ? 3 : 2];
        int[] corners = {0,1,1,2,2,3,3,0};
        for (int r=0; r<4; ++r) {
            int[] rgb = TvStream.sample(frame,W,H,90*r,.25f,.25f,.75f,.75f,C);
            check(rgb.length == 8);
            for (int i=0; i<8; ++i) {
                int gray = (298*(levels[(corners[i]+4-r)%4]-16)+128)>>8;
                check(rgb[i] == (0xff000000 | gray*0x010101));
            }
        }
        int[] red = TvStream.sample(solid(82,90,240),W,H,90,0,0,1,1,C);
        int[] blue = TvStream.sample(solid(41,240,110),W,H,270,0,0,1,1,C);
        for (int i=0;i<8;i++) {
            check(red[i] == 0xffff0100);
            check(blue[i] == 0xff0000ff);
        }
    }

    private static ByteBuffer quadrants(){
        // Simulate an Image.Plane with position offset, padded rows and a six-byte step.
        int stride=6,rowStride=W*stride+24;
        ByteBuffer plane=ByteBuffer.allocateDirect(H*rowStride+10);
        plane.position(10);
        for(int y=0;y<H;y++)for(int x=0;x<W;x++){
            int offset=10+y*rowStride+x*stride;
            plane.put(offset,(byte)(x<W/2?255:0));
            plane.put(offset+1,(byte)(y<H/2?255:0));
            plane.put(offset+2,(byte)(x>=W/2?255:0));
            plane.put(offset+3,(byte)255);
        }
        return plane.asReadOnlyBuffer();
    }

    private static void screenSample(){
        ByteBuffer plane=quadrants();
        int[] colors=TvStream.screenSample(plane,W,H,6*W+24,6,C);
        int a=0xffffff00,b=0xff00ffff,c=0xff0000ff,d=0xffff0000;
        check(Arrays.equals(colors,new int[]{a,b,b,c,c,d,d,a}));
        check(plane.position()==10);
        bad(()->TvStream.screenSample(plane,W,H+1,W*6+24,6,C));
        bad(()->TvStream.screenSample(plane,W,H,W*6-1,6,C));
        bad(()->TvStream.screenSample(plane,W,H,W*6,3,C));
        bad(()->TvStream.screenSample(plane,W,0,W*6,6,C));
        check(TvStream.screenSample(ByteBuffer.wrap(new byte[]{1,2,3,4}),1,1,4,4,C)[0]==0xff010203);
    }

    private static void screenNetwork() throws Exception {
        Events callback=new Events();
        InetAddress ip=InetAddress.getByAddress(new byte[]{127,0,0,1});
        try(DatagramSocket server=new DatagramSocket(4048,ip);
            TvStream stream=new TvStream(LOCAL,false,callback,BIND)){
            server.setSoTimeout(2000);
            stream.configure(C);
            check(stream.start());
            ByteBuffer frame=quadrants();
            stream.screen(frame,W,H,6*W+24,6);
            byte[] packet=receive(server);
            check(Arrays.equals(packet,TvStream.packet(C,callback.next(),1)));
            stream.stop();
            stream.screen(frame,W,H,6*W+24,6);
            server.setSoTimeout(250);
            try{receive(server);throw new AssertionError("Frame sent after projection stop");}
            catch(SocketTimeoutException expected){check(callback.errors.isEmpty());}
        }
    }

    private static void protocol() {
        int[] ring = new int[8], starts = {0,3,4,7};
        for (int i = 0; i < ring.length; i++) ring[i] = 0xff102000 | i;
        for (int start = 0; start < 4; start++) {
            for (boolean reverse : new boolean[]{true,false}) {
                TvStream.Config cfg = new TvStream.Config(3,1,start,reverse,100,0,10);
                byte[] data = TvStream.packet(cfg,ring,15);
                check(Arrays.equals(Arrays.copyOf(data,10), new byte[]{0x41,15,11,1,0,0,0,0,0,24}));
                for (int i = 0; i < ring.length; i++) {
                    check(data[10+3*i] == 16 && data[11+3*i] == 32);
                    check(data[12+3*i] == Math.floorMod(starts[start] + (reverse ? -i-1 : i),8));
                }
            }
        }
        TvStream.Config max = new TvStream.Config(150,90,0,true,25,90,5);
        int[] white = new int[480];
        Arrays.fill(white,0xffffffff);
        byte[] data = TvStream.packet(max, white, 1);
        check(data.length == 1450 && (data[8]&255) == 5 && (data[9]&255) == 160);
        for (int i=10;i<data.length;i++) check(data[i]==64);
        bad(() -> new TvStream.Config(Integer.MAX_VALUE,10,0,false,1,1,10));
        bad(() -> new TvStream.Config(150,91,0,false,25,90,5));
        bad(() -> new TvStream.Config(1,1,4,false,100,0,5));
        bad(() -> new TvStream.Config(1,1,0,false,101,0,20));
        bad(() -> new TvStream.Config(1,1,0,false,1,91,20));
        bad(() -> new TvStream.Config(1,1,0,false,1,0,21));
        bad(() -> TvStream.packet(max,ring,3));
    }

    private static final class Events implements TvStream.Listener {
        final BlockingQueue<int[]> rings = new LinkedBlockingQueue<>();
        final BlockingQueue<String> errors = new LinkedBlockingQueue<>();
        public void preview(int[] colors) { rings.add(colors); }
        public void status(String message) { errors.add(message); }
        int[] next() throws InterruptedException {
            int[] colors = rings.poll(2,TimeUnit.SECONDS);
            check(colors != null);
            return colors;
        }
    }

    private static void feed(TvStream stream, byte[] frame) {
        stream.preview(frame,W,H,0,0,0,1,1);
    }

    private static void isolation() throws Exception {
        Events events = new Events();
        for (String host : new String[]{"local", "8.8.8.8", "10.2.0.255", "10.00.2.3", "0.0.0.0",
                "224.0.0.1", "172.15.1.9", "172.32.1.9", "192.168.1.256", "10.0.0.1:80", "::1"}) {
            try (TvStream stream = new TvStream(host,false,events,BIND)) {
                check(!stream.start());
            }
        }
        try (TvStream stream = new TvStream(LOCAL,true,events,BIND)) {
            check(!stream.start());
            byte[] white = solid(235,128,128);
            stream.preview(white,W,H,45,0,0,1,1);
            stream.preview(white,W,H,0,0,0,1,Float.NaN);
            feed(stream,new byte[15]);
            feed(stream,white);
            Arrays.fill(white,(byte)0);
            int[] ring = events.next();
            check(ring.length == 96 && ring[0] == 0xffffffff);
            check(events.rings.isEmpty());
        }
        check(bindings.get() == 0);

        try (TvStream stream = new TvStream(LOCAL,false,events,(ip,socket) -> { throw new IOException(); })) {
            check(stream.start());
            feed(stream,solid(16,128,128));
            check(events.errors.poll(2,TimeUnit.SECONDS)!=null && !stream.isRunning());
        }
    }

    private static byte[] receive(DatagramSocket server) throws IOException {
        byte[] data = new byte[1500];
        DatagramPacket packet = new DatagramPacket(data,data.length);
        server.receive(packet);
        check(packet.getAddress().isLoopbackAddress());
        return Arrays.copyOf(data,packet.getLength());
    }

    private static void network() throws Exception {
        Events events = new Events();
        byte[] black = solid(16,128,128), white = solid(235,128,128);
        InetAddress ip = InetAddress.getByAddress(new byte[]{127,0,0,1});
        try (DatagramSocket server = new DatagramSocket(4048,ip);
             TvStream stream = new TvStream(LOCAL,false,events,BIND)) {
            server.setSoTimeout(2000);
            stream.configure(2,2,0,false,100,50,5);
            check(stream.start());
            feed(stream,white);
            feed(stream,black); // busy or throttled
            byte[] data = receive(server);
            check(data.length == 34 && data[1] == 1 && (data[10]&255) == 255);
            check(events.next()[0] == 0xffffffff);
            Thread.sleep(220);
            feed(stream,black);
            data = receive(server);
            check(data[1] == 2 && (data[10]&255) == 128);
            check(events.next()[0] == 0xff808080 && bindings.get() == 1);
            Thread.sleep(10);
            stream.stop();
            check(!stream.isRunning());
            feed(stream,black);
            check(events.next()[0] == 0xff000000);
            // Cancel before a slow network binding completes. The frame must never be sent.
            CountDownLatch bound = new CountDownLatch(1), release = new CountDownLatch(1);
            try (TvStream slow = new TvStream(LOCAL,false,events,(addr,socket) -> {
                bound.countDown();
                try { release.await(2,TimeUnit.SECONDS); }
                catch (InterruptedException cancelled) { throw new IOException(); }
            })) {
                check(slow.start());
                feed(slow,white);
                check(bound.await(2,TimeUnit.SECONDS));
                slow.stop();
                release.countDown();
                server.setSoTimeout(200);
                try { receive(server); throw new AssertionError("Transmission continued after stop"); }
                catch (SocketTimeoutException expected) { check(events.errors.isEmpty()); }
            }
        }
    }

    public static void main(String[] args) throws Exception {
        sampling();
        protocol();
        screenSample();
        isolation();
        network();
        screenNetwork();
        System.out.println("TV OK: RGBA screen, padded rows, projection stop, NV21, crop, four rotations, RGB order, DDP, dimming, smoothing, stop, loopback");
    }
}
