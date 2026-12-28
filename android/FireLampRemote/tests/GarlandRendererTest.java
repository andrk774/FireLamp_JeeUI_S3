package ru.firelamp.remote;

import java.util.Arrays;

public final class GarlandRendererTest {
    private static void check(boolean ok) {
        if (!ok) throw new AssertionError();
    }

    private static void reject(Runnable action) {
        try { action.run(); }
        catch (IllegalArgumentException expected) { return; }
        throw new AssertionError("Invalid settings accepted");
    }

    private static byte[] frame(int w, int h, int mode, int level, long ms, String text) {
        return GarlandRenderer.frame(w,h,1,0,mode,level,ms,text,false);
    }

    // A stitched scene must match a single panel pixel-for-pixel, including letters at seams.
    private static void seams(int w, int h, int panels, int mode, long ms, String text) {
        byte[] full = frame(w*panels,h,mode,37,ms,text);
        for (int panel=0;panel<panels;panel++) {
            for (boolean snake : new boolean[]{false,true}) {
                byte[] part = GarlandRenderer.frame(w,h,panels,panel,mode,37,ms,text,snake);
                check(part.length == w*h*3);
                for (int y=0;y<h;y++)
                    for (int x=0;x<w;x++) {
                        int target = 3*(y*w*panels + panel*w + x);
                        int index = 3*(y*w + (snake && y%2==1 ? w-1-x : x));
                        for (int j=0;j<3;j++) check(full[target+j]==part[index+j]);
                    }
            }
        }
    }

    private static int pixel(byte[] data, int w, int x, int y) {
        int i = 3*(y*w+x);
        return (data[i]&255)<<16 | (data[i+1]&255)<<8 | (data[i+2]&255);
    }

    private static void text() {
        byte[] compact = frame(17,5,2,100,0,"00:00");
        byte[] later = frame(17,5,2,100,4313,"00:00");
        for (int y=0;y<5;y++) {
            for (int x=0;x<17;x++) {
                int p = pixel(compact,17,x,y);
                check((p==0xffffff)==(pixel(later,17,x,y)==0xffffff));
                if (p!=0xffffff) check((p>>16)<=51 && ((p>>8)&255)<=51 && (p&255)<=51);
            }
            check((pixel(compact,17,8,y)==0xffffff)==(y==1 || y==3));
        }
        check(pixel(compact,17,0,0)==0xffffff && pixel(compact,17,1,1)!=0xffffff);
        // Large digits and a two-pixel scale.
        byte[] large = frame(25,7,0,25,0,"00:00");
        check(pixel(large,25,1,0)==0x404040 && pixel(large,25,0,0)!=0x404040);
        byte[] zoom = frame(10,14,3,100,0,"8");
        for (int y=0;y<14;y+=2)
            for (int x=0;x<10;x+=2) {
                boolean stroke = pixel(zoom,10,x,y)==0xffffff;
                check(stroke==(pixel(zoom,10,x+1,y+1)==0xffffff));
            }
        for (char c : "0123456789:+-°C".toCharArray()) {
            byte[] glyph = frame(5,7,1,100,5,Character.toString(c));
            int white = 0;
            for (int i=0;i<35;i++) if (pixel(glyph,5,i%5,i/5)==0xffffff) white++;
            check(white > 0 && white < 35);
        }
        check(Arrays.equals(frame(28,9,0,100,1,"−12°С"),frame(28,9,0,100,1,"-12°C")));
        check(Arrays.equals(frame(12,4,0,100,1,"00:01"),frame(12,4,0,100,1,"")));
        // A stroke at x=0 moves halfway in 125 ms, then fully out of this column.
        int first = pixel(frame(8,5,1,100,0,"00:00"),8,0,1)>>16;
        int half = pixel(frame(8,5,1,100,125,"00:00"),8,0,1)>>16;
        int end = pixel(frame(8,5,1,100,250,"00:00"),8,0,1)>>16;
        check(first==255 && half>=127 && half<155 && end<=51);
        check(pixel(frame(8,5,1,100,5000,"00:00"),8,0,1)==0xffffff);
    }

    public static void main(String[] args) {
        byte[][] modes = new byte[4][];
        for (int m=0;m<4;m++) {
            seams(8,8,4,m,2505,"19:48 -3°C");
            seams(15,8,3,m,72107,"12:34 +25°C");
            seams(8,16,3,m,1327,"12:34");
            seams(20,1,4,m,15,"");
            modes[m] = frame(24,20,m,100,100,"");
            check(!Arrays.equals(modes[m],frame(24,20,m,100,1300,"")));
            check(Arrays.equals(modes[m],frame(24,20,m,100,100,null)));
            for (int k=0;k<m;k++) check(!Arrays.equals(modes[k],modes[m]));
            for (int level : new int[]{1,25,100}) {
                byte[] strip = GarlandRenderer.frame(480,1,4,3,m,level,85001,"",true);
                check(strip.length==1440);
                for(byte v:strip) check((v&255)<=(255*level+50)/100);
            }
        }
        text();
        reject(() -> frame(481,1,0,100,0,""));
        reject(() -> frame(Integer.MAX_VALUE,2,0,100,0,""));
        reject(() -> frame(1,1,0,0,0,""));
        reject(() -> frame(1,1,4,100,0,""));
        reject(() -> frame(1,1,1,1,-1,""));
        reject(() -> GarlandRenderer.frame(10,10,0,0,1,1,0,"",false));
        reject(() -> GarlandRenderer.frame(10,10,4,4,1,1,0,"",false));
        System.out.println("Garland OK: four modes, joined panels, snake, dimmer, static clock and smooth scroll");
    }
}
