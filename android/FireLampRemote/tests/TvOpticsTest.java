package ru.firelamp.remote;

public class TvOpticsTest {
    private static void check(boolean ok) {if(!ok) throw new AssertionError();}
    static TvOptics config(int mode) {
        return new TvOptics(new int[]{4,2,0,3},new int[]{8,9,5,4},new int[]{10,5,0,0,0,0,0,0},
                new int[]{100,100,100},20,mode,0,0,3);
    }
    public static void main(String[] args) {
        TvOptics c=config(1);
        TvStream.Config cfg=new TvStream.Config(c,3,false,100,50,20);
        check(c.size==9 && cfg.corner==6 && TvStream.packet(cfg,new int[9],1).length==37);
        check(Math.abs(c.mapped(0,0,0)-.1f)<.001 && c.mapped(1,1,1)==1);
        check(c.edge(2,.49f)<.4 && c.edge(2,.51f)>.6);
        int red=0xffff0000,white=0xffffffff;
        int[] colors={red,red,red,white};
        check(c.color(colors,4,0)==red && config(2).color(colors,4,0)==red && config(0).color(colors,4,0)!=red);
        for(int i=0;i<5;i++)check(c.bars(12)==0);
        check(c.bars(12)==12);
        int[] ring=new int[c.size];
        check(c.correct(ring,72,10)==72);
        java.util.Arrays.fill(ring,white);
        check(c.correct(ring,72,30)==12);
        check(c.rate(20,0,0)==20 && c.rate(20,3,30)==5 && c.rate(20,0,1000)==5 && c.rate(20,0,6000)==6);
        System.out.println("TV advanced zones, geometry, DDP, median, cluster, bars, cut response and thermal governor passed");
    }
}
