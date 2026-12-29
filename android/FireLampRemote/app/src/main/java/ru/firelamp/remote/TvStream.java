package ru.firelamp.remote;

import java.io.IOException;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;
import java.net.UnknownHostException;
import java.nio.ByteBuffer;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Extracts a ring of RGB values from NV21. Camera buffers never leave preview(). */
final class TvStream implements AutoCloseable {
    interface Listener {
        void preview(int[] argb);
        void status(String message);
    }
    interface Binder {
        void bind(InetAddress ip, DatagramSocket socket) throws IOException;
    }

    private static final int PORT = 4048;
    private final Listener listener;
    private final Binder binder;
    private final InetAddress address;
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private Config config = new Config(30, 18, 0, false, 25, 60, 12);
    private DatagramSocket socket;
    private long generation;
    private long lastFrame;
    volatile int thermal;
    private boolean busy, running, closed;
    private int sequence;
    // Only the worker touches these. Keep fractional values for slow fades.
    private long smoothedGeneration = -1;
    private int[] history;

    static final class Config {
        final int h, v, corner, level, smooth, fps;
        final boolean reverse;
        final TvOptics optics;

        Config(int h, int v, int start, boolean reverse, int level, int smooth, int fps) {
            this(new TvOptics(h,v),start,reverse,level,smooth,fps);
        }
        Config(TvOptics optics,int start,boolean reverse,int level,int smooth,int fps) {
            if (start < 0 || start > 3 ||
                    level < 1 || level > 100 || smooth < 0 || smooth > 90 || fps < 5 || fps > 20)
                throw new IllegalArgumentException("Проверьте параметры подсветки");
            this.optics=optics;
            int h=optics.count[0],v=optics.count[1];
            this.h = h;
            this.v = v;
            this.corner = start == 0 ? 0 : start == 1 ? h : start == 2 ? h + v : h+v+optics.count[2];
            this.reverse = reverse;
            this.level = level;
            this.smooth = smooth;
            this.fps = fps;
        }
    }

    TvStream(String host, boolean demo, Listener listener, Binder binder) {
        this.listener = listener;
        this.binder = binder;
        address = demo ? null : privateIp(host);
    }

    // Numeric literals only, no DNS resolution and no broadcast addresses.
    private static InetAddress privateIp(String host) {
        if (host == null || !host.matches("[0-9]{1,3}(\\.[0-9]{1,3}){3}")) return null;
        byte[] ip = new byte[4];
        String[] parts = host.split("\\.");
        for (int i = 0; i < 4; i++) {
            int value = Integer.parseInt(parts[i]);
            if (value > 255 || (parts[i].length() > 1 && parts[i].startsWith("0"))) return null;
            ip[i] = (byte) value;
        }
        int a = ip[0] & 255, b = ip[1] & 255;
        if (!(a == 10 || (a == 172 && b >= 16 && b <= 31) || (a == 192 && b == 168) ||
                "127.0.0.1".equals(host)) || (ip[3] & 255) == 255) return null;
        try { return InetAddress.getByAddress(ip); }
        catch (UnknownHostException invalid) { return null; }
    }

    synchronized void configure(int h, int v, int start, boolean reverse, int level, int smooth, int fps) {
        configure(new Config(h,v,start,reverse,level,smooth,fps));
    }
    synchronized void configure(Config settings) {
        config=settings;
        generation++;
        lastFrame = 0;
    }

    synchronized boolean start() {
        if (closed || address == null || binder == null) return false;
        if (!running) {
            generation++;
            lastFrame = 0;
            running = true;
        }
        return true;
    }

    synchronized boolean isRunning() { return running; }
    synchronized void stop() {
        generation++;
        lastFrame = 0;
        running = false;
        if (socket != null) socket.close();
        socket = null;
    }

    @Override public synchronized void close() {
        if (closed) return;
        closed = true;
        stop();
        worker.shutdownNow();
    }

    // The crop is normalized to the displayed image after clockwise rotation.
    // A slow network drops frames instead of queuing stale lighting changes.
    void preview(byte[] nv21, int width, int height, int rotation,
                 float left, float top, float right, float bottom) {
        if (nv21 == null || width <= 0 || height <= 0 || (width & 1) != 0 || (height & 1) != 0 ||
                (long) width * height > nv21.length * 2L / 3 ||
                rotation < 0 || rotation > 270 || rotation % 90 != 0 ||
                !(0 <= left && left < right && right <= 1 && 0 <= top && top < bottom && bottom <= 1))
            return;

        final Config c;
        final long epoch;
        synchronized (this) {
            long now = System.nanoTime();
            if (closed || busy || (lastFrame != 0 && now - lastFrame < 1_000_000_000L / config.optics.rate(config.fps,thermal,now/1000000))) return;
            busy = true;
            lastFrame = now;
            epoch = generation;
            c = config;
        }

        // At most 480 * 16 sampled pixels. The camera may immediately reuse its buffer.
        int[] ring = sample(nv21, width, height, rotation, left, top, right, bottom, c);
        synchronized (this) {
            if (closed || generation != epoch) { busy = false; return; }
            worker.execute(() -> process(epoch, c, ring));
        }
    }

    /** The borrowed RGBA buffer remains inside this callback. Only LED samples survive. */
    void screen(ByteBuffer pixels,int width,int height,int rowStride,int pixelStride){
        final Config c;
        final long epoch;
        synchronized(this){
            long now=System.nanoTime();
            if(closed||!running||busy||(lastFrame!=0 &&
                    now-lastFrame<1_000_000_000L/config.optics.rate(config.fps,thermal,now/1000000)))return;
            busy=true;
            lastFrame=now;
            epoch=generation;
            c=config;
        }
        int[] ring;
        try{
            ring=screenSample(pixels,width,height,rowStride,pixelStride,c);
        }catch(RuntimeException error){
            synchronized(this){busy=false;}
            throw error;
        }
        synchronized(this){
            if(closed||generation!=epoch){busy=false;return;}
            worker.execute(()->process(epoch,c,ring));
        }
    }

    static int[] screenSample(ByteBuffer data,int width,int height,int rowStride,int stride,Config c){
        if(data==null||width<1||height<1||stride<4||(long)width*stride>rowStride||
                (long)(height-1)*rowStride+(long)(width-1)*stride+4>data.remaining())
            throw new IllegalArgumentException("Invalid RGBA plane");
        final int start=data.position();
        TvOptics o=c.optics;
        int[] ring=new int[o.size],pixels=new int[16];
        int index=0;
        float margin=0;
        if(o.enabled(TvOptics.BARS)){
            int rows=0;
            for(int k=0;k<22;k++){
                int dark=0;
                for(int x=0;x<12;x++)for(int edge=0;edge<2;edge++){
                    int col=Math.min(width-1,(int)((x+.5f)*width/12));
                    int row=(int)((k+.5f)*height/100);
                    if(edge==1)row=height-1-row;
                    int pos=start+row*rowStride+col*stride;
                    if((data.get(pos)&255)+(data.get(pos+1)&255)+(data.get(pos+2)&255)<48)dark++;
                }
                if(dark<22)break;
                rows++;
            }
            margin=o.bars(rows==22?0:rows)/100f;
        }
        for(int side=0;side<4;side++)for(int led=0;led<o.count[side];led++){
            int count=0;
            for(int a=0;a<4;a++){
                float t=o.edge(side,(led+(a+.5f)*.25f)/o.count[side]);
                for(int b=0;b<4;b++){
                    float d=(b+.5f)*o.depth[side]/400;
                    float u=side==0?t:side==1?1-d:side==2?1-t:d;
                    float v=side==0?d:side==1?t:side==2?1-d:1-t;
                    int col=Math.min(width-1,(int)(width*o.mapped(u,v,0)));
                    int row=Math.min(height-1,(int)(height*(margin+(1-2*margin)*o.mapped(u,v,1))));
                    int pos=start+row*rowStride+col*stride;
                    int r=data.get(pos)&255,g=data.get(pos+1)&255,blue=data.get(pos+2)&255;
                    if(o.enabled(TvOptics.SPORT)&&a>0&&g>r+25&&g>blue+25)continue;
                    pixels[count++]=0xff000000|(r<<16)|(g<<8)|blue;
                }
            }
            ring[index++]=o.color(pixels,count,side);
        }
        return ring;
    }

    private void process(long epoch, Config c, int[] ring) {
        try {
            if (smoothedGeneration != epoch) {
                smoothedGeneration = epoch;
                history = null;
                c.optics.reset();
            }
            int smoothing=c.optics.correct(ring,c.smooth,System.nanoTime()/1000000);
            if (smoothing > 0) {
                boolean first = history == null;
                if (first) history = new int[3 * ring.length];
                for (int i = 0; i < ring.length; ++i) {
                    int value = 0xff000000;
                    for (int j = 0; j < 3; ++j) {
                        int index = 3 * i + j;
                        int current = ((ring[i] >>> (8*j)) & 255) << 8;
                        history[index] = first ? current :
                            (history[index] * smoothing + current * (100 - smoothing) + 50) / 100;
                        value |= ((history[index] + 128) >> 8) << (8*j);
                    }
                    ring[i] = value;
                }
            }
            boolean send;
            synchronized (this) {
                if (closed || generation != epoch) return;
                send = running;
            }
            if (send) {
                try { transmit(epoch, c, ring); }
                catch (IOException | SecurityException e) {
                    synchronized (this) {
                        if (closed || generation != epoch) return;
                        stop();
                    }
                    listener.status("Передача остановлена. Проверьте локальную сеть и адрес лампы.");
                }
            }
            synchronized (this) {
                if (closed || generation != epoch) return;
            }
            listener.preview(ring);
        } finally {
            synchronized (this) { busy = false; }
        }
    }

    private void transmit(long epoch, Config c, int[] ring) throws IOException {
        DatagramSocket out;
        synchronized (this) {
            if (!running || generation != epoch) return;
            out = socket;
        }
        if (out == null) {
            DatagramSocket fresh = new DatagramSocket(null);
            try {
                fresh.setBroadcast(false);
                binder.bind(address, fresh);
                synchronized (this) {
                    if (!running || generation != epoch) return;
                    socket = out = fresh;
                    fresh = null;
                }
            } finally {
                if (fresh != null) fresh.close();
            }
        }
        sequence = sequence % 15 + 1;
        byte[] data = packet(c, ring, sequence);
        out.send(new DatagramPacket(data, data.length, address, PORT));
    }

    // DDP v1 PUSH, RGB8, display 1, zero byte offset. A complete frame fits
    // a single IPv4 datagram below the usual Ethernet MTU (1450 bytes + headers).
    static byte[] packet(Config c, int[] ring, int sequence) {
        int n = c.optics.size;
        if (ring.length != n || sequence < 1 || sequence > 15) throw new IllegalArgumentException();
        byte[] data = new byte[10 + 3*n];
        data[0] = 0x41;
        data[1] = (byte) sequence;
        data[2] = 0x0b;
        data[3] = 1;
        data[8] = (byte) ((3*n) >>> 8);
        data[9] = (byte) (3*n);
        int pos = 10;
        for (int i = 0; i < n; i++) {
            int index = c.reverse ? c.corner + n - 1 - i : c.corner + i;
            int argb = ring[index % n];
            for (int shift = 16; shift >= 0; shift -= 8) {
                data[pos++] = (byte) ((((argb >>> shift) & 255) * c.level + 50) / 100);
            }
        }
        return data;
    }

    /** Four samples along each LED cell, four depths from 1% to 7% inside the crop.
     * Preview always runs clockwise from top left, before wiring and output level. */
    static int[] sample(byte[] data, int w, int h, int rotation,
                        float left, float top, float right, float bottom, Config c) {
        int dw = rotation % 180 == 0 ? w : h;
        int dh = rotation % 180 == 0 ? h : w;
        TvOptics o=c.optics;
        if(o.enabled(TvOptics.BARS)){
            int rows=0;
            for(int k=0;k<22;k++){
                int dark=0;
                for(int a=0;a<12;a++)for(int edge=0;edge<2;edge++){
                    int dx=(int)((left+(right-left)*(a+.5f)/12)*dw);
                    int dy=(int)((top+(bottom-top)*(edge==0?(k+.5f)/100:1-(k+.5f)/100))*dh);
                    int x=rotation==0?dx:rotation==90?dy:rotation==180?w-1-dx:w-1-dy;
                    int y=rotation==0?dy:rotation==90?h-1-dx:rotation==180?h-1-dy:dx;
                    if((data[y*w+x]&255)<30)dark++;
                }
                if(dark<22)break;
                rows++;
            }
            float margin=o.bars(rows==22?0:rows)*(bottom-top)/100;
            top+=margin;bottom-=margin;
        }
        int[] pixels=new int[16];
        int[] ring = new int[c.optics.size];
        int index = 0;
        for (int side = 0; side < 4; side++) {
            int count = c.optics.count[side];
            for (int i = 0; i < count; i++) {
                int samples=0, fallback=0xff000000;
                for (int a = 0; a < 4; a++) {
                    float t = o.edge(side,(i + (a + .5f) * .25f) / count);
                    for (int b = 0; b < 4; b++) {
                        float depth = (b+.5f)*o.depth[side]/400;
                        float u = side == 0 ? t : side == 1 ? 1-depth : side == 2 ? 1-t : depth;
                        float v = side == 0 ? depth : side == 1 ? t : side == 2 ? 1-depth : 1-t;
                        int dx = Math.min(dw-1, (int) ((left + o.mapped(u,v,0) * (right-left)) * dw));
                        int dy = Math.min(dh-1, (int) ((top + o.mapped(u,v,1) * (bottom-top)) * dh));
                        // Invert the clockwise display rotation into sensor coordinates.
                        int x, y;
                        switch (rotation) {
                            case 90: x = dy; y = h-1-dx; break;
                            case 180: x = w-1-dx; y = h-1-dy; break;
                            case 270: x = w-1-dy; y = dx; break;
                            default: x = dx; y = dy;
                        }
                        int uv = w*h + (y >> 1) * w + (x & ~1);
                        int lum = 298*Math.max(0,(data[y*w+x]&255)-16);
                        int cr=(data[uv]&255)-128,cb=(data[uv+1]&255)-128;
                        int r=channel(lum+409*cr),g=channel(lum-100*cb-208*cr),blue=channel(lum+516*cb);
                        fallback=0xff000000|(r<<16)|(g<<8)|blue;
                        if(o.enabled(TvOptics.SPORT) && g>r+25 && g>blue+25 && a!=0)continue;
                        pixels[samples++]=fallback;
                    }
                }
                ring[index++]=samples>0?o.color(pixels,samples,side):fallback;
            }
        }
        return ring;
    }

    private static int channel(int sum) {
        return Math.max(0, Math.min(255, (sum + 128) >> 8));
    }
}
