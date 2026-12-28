package ru.firelamp.remote;

import java.io.IOException;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.TimeZone;
import java.util.concurrent.ScheduledThreadPoolExecutor;
import java.util.concurrent.TimeUnit;

/** A common renderer clock, a complete RGB datagram per display, no frame queue. */
final class GarlandStream implements AutoCloseable {
    interface Listener {
        void preview(byte[][] rgb);
        void failed();
    }

    interface Binder {
        void bind(InetAddress ip, DatagramSocket socket) throws IOException;
    }

    static final class Config {
        final int w,h,mode,level;
        final boolean clock,snake;
        final String temperature;
        final InetAddress[] targets;

        Config(String[] bases,int w,int h,int mode,int level,boolean clock,String temp,boolean snake)
                throws IOException {
            if (bases==null || bases.length>4 || w<1 || h<1 || (long)w*h>480 ||
                    mode<0 || mode>3 || level<1 || level>100) throw new IllegalArgumentException();
            this.w=w; this.h=h; this.mode=mode; this.level=level;
            this.clock=clock; this.snake=snake;
            if (temp==null || temp.isEmpty()) temperature="";
            else {
                if (!temp.matches("[+-]?[0-9]{1,2}")) throw new IllegalArgumentException();
                int value=Integer.parseInt(temp);
                if (Math.abs(value)>80) throw new IllegalArgumentException();
                temperature=" " + (value>0?"+":"")+value+"°C";
            }
            targets=new InetAddress[bases.length];
            Set<String> hosts=new HashSet<>();
            for (int i=0;i<bases.length;i++) {
                String host=LocalHttp.base(bases[i]).getHost();
                if (!hosts.add(host) || host.endsWith(".255") || host.endsWith(".0"))
                    throw new IllegalArgumentException();
                // LocalHttp accepts only canonical private/loopback IPv4 literals.
                String[] parts=host.split("\\.");
                byte[] bytes=new byte[4];
                for (int j=0;j<4;j++) bytes[j]=(byte)Integer.parseInt(parts[j]);
                targets[i]=InetAddress.getByAddress(bytes);
            }
        }

        int panels() { return Math.max(1,targets.length); }
        boolean demo() { return targets.length==0; }
    }

    private static final long INTERVAL=1_000_000_000L/12;
    private final ScheduledThreadPoolExecutor worker=new ScheduledThreadPoolExecutor(1);
    private final Config config;
    private final Binder binder;
    private final Listener listener;
    private final SimpleDateFormat time=new SimpleDateFormat("HH:mm",Locale.ROOT);
    private final long start=System.nanoTime();
    private volatile boolean closed;
    private volatile Output output;
    private int sequence;

    GarlandStream(Config config,Binder binder,Listener listener) {
        this.config=config;
        this.binder=binder;
        this.listener=listener;
    }

    void preview() { worker.execute(this::tick); }

    synchronized boolean start() {
        if (closed || config.demo()) return false;
        if (output==null) output=new Output();
        return true;
    }

    boolean active() { return output!=null; }

    synchronized void stop() {
        Output old=output;
        output=null;
        if (old!=null) old.close();
    }

    @Override public synchronized void close() {
        closed=true;
        stop();
        worker.shutdownNow();
    }

    private void tick() {
        if (closed) return;
        final Output session=output;
        long now=System.nanoTime();
        long ms=TimeUnit.NANOSECONDS.toMillis(now-start);
        String text="";
        if (config.clock && config.h>=5) {
            time.setTimeZone(TimeZone.getDefault());
            text=time.format(new Date())+config.temperature;
        }
        byte[][] frame=new byte[config.panels()][];
        for (int i=0;i<frame.length;i++) {
            frame[i]=GarlandRenderer.frame(config.w,config.h,frame.length,i,
                    config.mode,config.level,ms,text,config.snake);
        }
        if (closed) return;
        listener.preview(frame);
        if (session!=null && output==session) {
            try {
                sequence=sequence%15+1;
                session.send(frame,sequence);
            } catch (IOException | RuntimeException failure) {
                synchronized (this) {
                    if (output==session) {
                        stop();
                        listener.failed();
                    }
                }
            }
        }
        long span=System.nanoTime()-now;
        synchronized (this) {
            if(!closed)worker.schedule(this::tick,span>=INTERVAL?INTERVAL:INTERVAL-span,TimeUnit.NANOSECONDS);
        }
    }

    // A session owns its sockets. A bind returning after Stop cannot revive a stream.
    private final class Output {
        final DatagramSocket[] sockets=new DatagramSocket[config.panels()];

        synchronized void close() {
            for (DatagramSocket s:sockets) if (s!=null) s.close();
        }

        void send(byte[][] frame,int sequence) throws IOException {
            for (int i=0;i<sockets.length;i++) {
                if (output!=this) return;
                if (sockets[i]!=null) continue;
                DatagramSocket fresh=new DatagramSocket(null);
                try {
                    fresh.setBroadcast(false);
                    binder.bind(config.targets[i],fresh);
                    synchronized (this) {
                        if (output!=this) return;
                        sockets[i]=fresh;
                        fresh=null;
                    }
                } finally {
                    if (fresh!=null) fresh.close();
                }
            }
            for (int i=0;i<sockets.length;i++) {
                if (output!=this) return;
                byte[] packet=packet(frame[i],config.w*config.h,sequence);
                sockets[i].send(new DatagramPacket(packet,packet.length,config.targets[i],4048));
            }
        }
    }

    static byte[] packet(byte[] rgb,int count,int sequence) {
        if (count<1 || count>480 || rgb==null || rgb.length!=count*3 || sequence<1 || sequence>15)
            throw new IllegalArgumentException();
        byte[] data=new byte[10+rgb.length];
        data[0]=0x41; // DDP v1 PUSH
        data[1]=(byte)sequence;
        data[2]=0x0b; // RGB8
        data[3]=1;
        data[8]=(byte)(rgb.length>>>8);
        data[9]=(byte)rgb.length;
        System.arraycopy(rgb,0,data,10,rgb.length);
        return data;
    }
}
