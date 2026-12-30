// Host regression and an example synthetic run. No network or GPIO.
#include "src/deck.h"
#include "extension_test.h"
#include <cassert>
#include <cstdio>
#include <initializer_list>

static void controls() {
    deck::Encoder enc;
    int steps=0;
    for(int click=0;click<10;click++)
        for(int ab:{0,1,0,1,3,2,0})steps+=enc.step(ab,4);
    assert(steps==10);
    for(int ab:{2,3,1,0})steps+=enc.step(ab,4);
    assert(steps==9);
    deck::Button key;
    int hits=0;
    for(int i=0;i<16;i++) {
        bool down=i%2==0;
        for(int t=0;t<100;t++)hits+=key.poll((t==2)?!down:down,100*i+t);
    }
    assert(key.window==8&&hits==8);
    for(int t=0;t<120;t++)hits+=key.poll((t/30)%2==0,t+1600);
    assert(hits==10);
    deck::Pair group;
    int outcome=0;
    for(int t=0;t<250;t++) {
        int action=group.poll(t<180,t>=50&&t<150,t);
        if(action) {assert(action==3);++outcome;}
    }
    assert(outcome==1);
    for(int t=250;t<450;t++) {
        int action=group.poll(t<400,false,t);
        if(action) {assert(action==1);++outcome;}
    }
    assert(outcome==2);
    // Holding the first key past the chord window must not turn a later
    // second press into an additional favourite-mode command.
    for(bool reverse:{false,true})for(int gap:{0,60,90,91,300}) {
        deck::Pair pair;
        int seen=0;
        for(int t=0;t<620;++t) {
            const bool first=t>=50 && t<550;
            const bool second=t>=50+gap && t<500;
            const int action=reverse?pair.poll(second,first,t):pair.poll(first,second,t);
            if(action)seen=10*seen+action;
        }
        assert(seen==(gap<=90?3:reverse?21:12));
    }
    deck::Controls model;
    model.press(2);model.turn(3);model.press(1);
    assert(model.selected[model.mode]==0);
    model.press(1);model.press(1);
    assert(model.selected[model.mode]==1&&model.level[0][1]==53&&!model.turn(50));
    deck::Swipe slider;
    slider.feed(1);assert(slider.feed(0)==2);
    slider.feed(1);slider.feed(6);slider.feed(64);assert(slider.feed(0)==1);
    slider.feed(128);slider.feed(4);assert(slider.feed(0)==-1);
    puts("Controls OK, 10 detents and one chord");
}

static void power() {
    deck::Zone a,b;
    for(int i=0;i<30;i++) {
        a.update(750,1400,1200,true,100);
        b.update(750,1400,1200,true,100);
    }
    assert(a.update(1020,1400,1200,true,100)==20&&b.limit==100);
    assert(b.update(760,0,1200,true,100)==10);
    assert(a.update(750,1200,1200,false,100)==5);
    assert(a.update(0,1200,1200,false,100)==0);
    for(int i=0;i<8;i++)assert(!a.update(i%2?900:899,1200,1200,true,100));
    for(int i=0;i<4;i++)assert(!a.update(750,1200,1200,true,100));
    assert(a.update(750,1200,1200,true,100)==5);
    assert(!a.update(1100,1500,1200,true,100));
    puts("Zones OK, stopped fan 10%, no external source 5%, open sensor 0%");
}

static void air() {
    assert(deck::crc(0xbeef)==0x92);
    deck::Baseline base={8123,1000,0x9898,0x8787};
    assert(base.valid(8123,1500)&&!base.valid(8124,1500)&&!base.valid(8123,999));
    assert(!base.valid(8123,1000+7*86400));
    assert(deck::saturated(42000,42)&&!deck::saturated(37000,42));
    assert(deck::saturated(1000,1));
    const int k[12]={27504,26435,-1000,36477,-10685,3024,2855,140,-7,15500,-14600,6000};
    uint8_t coeff[24];
    for(int i=0;i<12;i++){coeff[i*2]=k[i];coeff[i*2+1]=k[i]>>8;}
    assert(deck::pressure(coeff,519888,415148)==1007);
    assert(deck::pressure(coeff,0x80000,415148)==0);
    puts("SGP30 CRC and expiry, TCS clipping, BMP280 reference 1007 hPa OK");
}
static void radar() {
    deck::Radar r;
    uint8_t p[]={244,243,242,241,13,0,2,170,2,0,0,0,120,0,55,120,0,85,0,248,247,246,245};
    int events=0;
    for(auto b:p)events+=r.push(b,100);
    assert(events==1&&r.current(100)==1);
    p[12]=220;
    for(auto b:p)events+=r.push(b,1200);
    assert(events==2&&r.current(1250)==2&&r.current(3000)==0);
    p[22]=0;
    for(auto b:p)events+=r.push(b,3100);
    assert(events==2&&r.current(3200)==0);
    puts("UART radar stationary near, far, stale and malformed OK");
}
static void infrared() {
    deck::Dual pair;
    assert(pair.accept(0,15)&&!pair.accept(1,20)&&pair.accept(1,130));
    deck::Receiver normal,noisy;
    uint16_t sample[67];
    for(int f=0;f<100;f++) {
        for(int i=0;i<67;i++)sample[i]=deck::nominal(i)*115/100;
        normal.ingest(sample,f%20==0?63:67);
        if(f%2)for(int i=0;i<67;i++)sample[i]=deck::nominal(i)*85/100;
        noisy.ingest(sample,67);
    }
    assert(normal.accepted==95&&normal.correction(0)==110&&normal.correction(1)==110);
    assert(noisy.correction(0)==100&&noisy.correction(1)==100);
    puts("Synthetic NEC burst OK, five misses, excessive variance rejected");
}
int main(){controls();power();air();radar();infrared();selftest::extensions();}
