package ru.firelamp.remote;

import java.util.Arrays;

/** Local TV calibration. Relies on a physical, clockwise visual order, independently of DDP wiring. */
final class TvOptics {
    final int[] count, depth, corners, gain;
    final int size, gap, mode, floor, logo, flags;
    static final int BARS=1, CUT=2, BLEND=4, SUBTITLES=8, SPORT=16, WARM=32, GLARE=64;
    private int[] last, still;
    private int candidate, border, stable, cooling;
    private long motion, recoverAt;
    private float warmth;

    TvOptics(int h, int v) {
        this(new int[]{h,v,h,v},new int[]{8,8,8,8}, new int[8], new int[]{100,100,100},0,0,0,0,0);
    }
    TvOptics(int[] count,int[] depth,int[] corners,int[] gain,int gap,int mode,int floor,int logo,int flags) {
        this.count=range(count,4,0,480);
        this.depth=range(depth,4,1,30);
        this.corners=range(corners,8,0,30);
        this.gain=range(gain,3,30,150);
        this.size=count[0]+count[1]+count[2]+count[3];
        if (size<4 || size>480 || count[0]==0 || count[1]==0 || count[3]==0 || gap<0 || gap>70 ||
            mode<0 || mode>2 || floor<0 || floor>25 || logo<0 || logo>4 || flags<0 || flags>127)
            throw new IllegalArgumentException("Проверьте параметры ТВ");
        this.gap=gap; this.mode=mode; this.floor=floor; this.logo=logo; this.flags=flags;
    }
    private static int[] range(int[] values,int n,int a,int b) {
        if (values.length!=n) throw new IllegalArgumentException();
        for (int v:values) if (v<a || v>b) throw new IllegalArgumentException();
        return values.clone();
    }
    boolean enabled(int bit) {return (flags & bit)!=0;}
    float edge(int side,float t) {
        if (side!=2) return t;
        float ratio=gap*.01f;
        return t*(1-ratio)+(t<.5f?0:ratio);
    }
    // Bilinear map from a rectangular sample grid into the four user-calibrated corners.
    float mapped(float u,float v,int axis) {
        float a=corners[axis]*.01f,b=corners[axis+2]*.01f,c=corners[axis+4]*.01f,d=corners[axis+6]*.01f;
        if (axis==0) {b=1-b;c=1-c;} else {c=1-c;d=1-d;}
        return ((1-u)*a+u*b)*(1-v)+((1-u)*d+u*c)*v;
    }
    int rate(int target,int thermal,long now) {
        int goal=thermal>=4?3:thermal>=3?5:thermal>=2?8:target;
        goal=Math.min(target,goal);
        if (cooling==0 || cooling>goal) {cooling=goal;recoverAt=now+5000;}
        if (cooling<goal && now>=recoverAt) {cooling++;recoverAt=now+5000;}
        return cooling;
    }
    int bars(int value) {
        if (value!=candidate) {candidate=value;stable=0;}
        if (++stable>=6) border=candidate;
        return border;
    }
    int color(int[] pixels,int n,int side) {
        if (n<1) return 0xff000000;
        int chosen=-1,best=0;
        if (mode==2) {
            for(int i=0;i<n;i++){
                int votes=0;
                for(int j=0;j<n;j++) if(distance(pixels[i],pixels[j])<=72) votes++;
                if(votes>best) {best=votes;chosen=i;}
            }
        }
        int result=0xff000000;
        int[] values=new int[n];
        for(int k=0;k<3;k++) {
            int sum=0,used=0,shift=16-k*8;
            for(int i=0;i<n;i++) {
                int pixel=pixels[i];
                if(chosen>=0 && distance(pixels[chosen],pixel)>72) continue;
                int v=(pixel>>>shift)&255;
                values[used++]=v;sum+=v;
            }
            int value=sum/used;
            if(mode==1 || (side==2 && enabled(SUBTITLES))) {
                Arrays.sort(values,0,used);
                value=values[(used-1)/2];
            }
            value=Math.min(255,value*gain[k]/100);
            result|=Math.max(floor,value)<<shift;
        }
        return result;
    }
    private static int distance(int a,int b) {
        int d=0;
        for(int s=0;s<=16;s+=8) d+=Math.abs(((a>>>s)&255)-((b>>>s)&255));
        return d;
    }
    private static int mix(int a,int b,int pct) {
        int v=0xff000000;
        for(int s=0;s<=16;s+=8)
            v|=((((a>>>s)&255)*(100-pct)+((b>>>s)&255)*pct+50)/100)<<s;
        return v;
    }
    void reset() {last=null;still=null;motion=0;warmth=0;candidate=border=stable=0;}
    // Called on the frame worker only. The previous frame is retained before optional corrections.
    int correct(int[] pixels,int smoothing,long now) {
        int jumps=0,changes=0;
        if (last==null) {still=new int[size];motion=now;}
        else for (int i=0;i<size;i++) {
            int d=distance(last[i],pixels[i]);
            if(d>120) jumps++;
            if(d>30) changes++;
            still[i]=d>12?0:Math.min(120,still[i]+1);
        }
        last=pixels.clone();
        if(changes>size/10) motion=now;
        int start=0;
        for(int side=0;side<4;side++) {
            int n=count[side];
            if(n==0) continue;
            for(int j=0;j<n;j++) {
                int i=start+j;
                boolean first=side==logo-1 && j*5<n, end=(side+1)%4==logo-1 && j*5>=4*n;
                if(first || end) pixels[i]=last[start+(first?n/3:2*n/3)];
                else if(enabled(GLARE) && changes>size/5 && still[i]>20 && (last[i]&0xf0f0f0)==0xf0f0f0)
                    pixels[i]=mix(last[(i+size-1)%size],last[(i+1)%size],50);
            }
            if(enabled(BLEND) && (side==0?count[3]:count[side-1])>0) {
                int prev=(start+size-1)%size;
                int c=mix(pixels[prev],pixels[start],50);pixels[prev]=pixels[start]=c;
            }
            start+=n;
        }
        if(enabled(WARM)) {
            warmth=Math.max(0,Math.min(100,warmth+(now-motion>30000?3:-15)));
            if(warmth>0) for(int i=0;i<size;i++)pixels[i]=mix(pixels[i],0xff402112,(int)warmth);
        }
        return enabled(CUT) && jumps>size/2 ? Math.min(12,smoothing):smoothing;
    }
}
