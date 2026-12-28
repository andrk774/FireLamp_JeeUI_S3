package ru.firelamp.remote;
import java.awt.*;
import java.awt.image.*;
import java.io.*;
import static java.lang.Math.*;

/** A silent simulation. Actual device algorithms supply all lamp colors. */
public class Preview {
    static final int W=960,H=540, sw=320,sh=180;
    static final TvStream.Config cfg=new TvStream.Config(32,18,0,false,100,0,12);
    static void text(Graphics2D g,String caption,int x,int y,int size,boolean bold,int col){
        g.setColor(new Color(col)); g.setFont(new Font("SansSerif",bold?Font.BOLD:Font.PLAIN,size)); g.drawString(caption,x,y);
    }
    static int clamp(int v){return max(0,min(255,v));}
    static void tv(Graphics2D g,double time){
        byte[] nv=new byte[sw*sh*3/2];
        BufferedImage scene=new BufferedImage(sw,sh,BufferedImage.TYPE_INT_RGB);
        for(int y=0;y<sh;y++)for(int x=0;x<sw;x++){
            double t=time*1.3, u=x/(double)sw, v=y/(double)sh;
            double wave=.45+.27*sin(4*u+t)+.15*cos(7*v-t*1.4);
            double band=sin(6*(wave-v)+t);
            int color=Color.HSBtoRGB((float)(.64+.4*wave+.2*u+.2*cos(t*.8+v)),(float)(.82-.35*pow(max(0,band),5)),(float)(.62+.31*band));
            scene.setRGB(x,y,color);
            int r=color>>16&255,gr=color>>8&255,b=color&255;
            nv[y*sw+x]=(byte)clamp(((66*r+129*gr+25*b+128)>>8)+16);
            if((x&1)==0&&(y&1)==0){
                int n=sw*sh+(y/2)*sw+x;
                nv[n]=(byte)clamp(((112*r-94*gr-18*b+128)>>8)+128);
                nv[n+1]=(byte)clamp(((-38*r-74*gr+112*b+128)>>8)+128);
            }
        }
        int[] colors=TvStream.sample(nv,sw,sh,0,0,0,1,1,cfg);
        for(int i=0;i<colors.length;i++){
            int x=i<32?201+18*i:i<50?779:i<82?759-(i-50)*18:181;
            int y=i<32?114:i<50?134+18*(i-32):i<82?449:422-18*(i-82);
            int c=colors[i]&0xffffff;
            g.setPaint(new RadialGradientPaint(x,y,78,new float[]{0,1},new Color[]{new Color(c|0x6f000000,true),new Color(c,true)}));
            g.fillRect(x-78,y-78,156,156);
        }
        g.setColor(new Color(0x080d16));g.fillRoundRect(185,113,590,338,9,9);
        g.setRenderingHint(RenderingHints.KEY_INTERPOLATION,RenderingHints.VALUE_INTERPOLATION_BILINEAR);
        g.drawImage(scene,192,120,576,324,null);
        text(g,"Подсветка ТВ",40,69,28,true,0xf4f8ff);
        text(g,"Тестовый кадр камеры     /     100 светодиодов по периметру",40,505,18,false,0xc3d3e4);
    }
    static void windows(Graphics2D g,int frame){
        String[] names={"Северное сияние","Огоньки","Снег","Радуга"};
        int mode=frame/30;
        text(g,"Гирлянда на окнах",40,69,28,true,0xf4f8ff);
        for(int index=0;index<3;index++){
            int x0=57+index*291;
            byte[] rgb=GarlandRenderer.frame(22,16,3,index,mode,100,1000L*frame/12,mode==1?"":"21:36 -5°C",false);
            g.setColor(new Color(0x22303b));g.fillRoundRect(x0-15,151,294,228,14,14);
            g.setColor(new Color(0x080e17));g.fillRoundRect(x0-11,155,286,220,13,13);
            for(int i=0;i<rgb.length/3;i++){
                int x=x0+12*(i%22)+6,y=175+12*(i/22);
                int c=((rgb[3*i]&255)<<16)|((rgb[3*i+1]&255)<<8)|(rgb[3*i+2]&255);
                g.setPaint(new RadialGradientPaint(x,y,13,new float[]{0,1},new Color[]{new Color(c|0xbe000000,true),new Color(c,true)}));
                g.fillRect(x-13,y-13,26,26);
                g.setColor(new Color(c));g.fillOval(x-4,y-4,8,8);
            }
        }
        text(g,names[mode]+"     /     3 панели по 22 × 16",40,505,18,false,0xc3d3e4);
    }
    public static void main(String[] args)throws Exception{
        BufferedImage img=new BufferedImage(W,H,BufferedImage.TYPE_3BYTE_BGR);
        OutputStream out=new BufferedOutputStream(System.out);
        for(int i=0;i<180;i++){
            Graphics2D g=img.createGraphics();
            g.setRenderingHint(RenderingHints.KEY_ANTIALIASING,RenderingHints.VALUE_ANTIALIAS_ON);
            g.setColor(new Color(0x10151c));g.fillRect(0,0,W,H);
            text(g,"FIRELAMP REMOTE    /    МОДЕЛИРОВАНИЕ",40,31,13,true,0x68ebbd);
            if(i<60)tv(g,i/12.0);else windows(g,i-60);
            g.setColor(new Color(0x68ebbd));g.fillRect(0,H-4,W*(i+1)/180,4);
            g.dispose();out.write(((DataBufferByte)img.getRaster().getDataBuffer()).getData());
        }
        out.flush();
    }
}
