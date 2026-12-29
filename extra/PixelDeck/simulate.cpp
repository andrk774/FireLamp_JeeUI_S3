// Host execution of the same algorithms used on the fixture.
#include "src/pixel.h"
#include <cassert>
#include <cstdio>
#include <vector>

namespace {
using namespace pixel;
struct Probe {
    std::vector<unsigned> events;
    bool good;
    bool black() {events.push_back(1000);return good;}
    void buffer(bool value){assert(!value);events.push_back(1001);}
    void pause(unsigned ms){events.push_back(ms);}
    void power(bool value){assert(!value);events.push_back(1002);}
};

void stopTest() {
    for(bool success:{false,true}) {
        Probe pin={{},success};
        assert(shutdown(pin)==success);
        assert((pin.events==std::vector<unsigned>{1000,25,1001,10,1002}));
    }
    puts("Black, 25 ms, disable, 10 ms, power off, including failed write");
}
void budget() {
    Lease a,b;
    assert(!a.offer(121,0)&&!a.offer(47,0));
    assert(a.limit(0)==48&&a.level(0)==4);
    constexpr uint32_t start=UINT32_MAX-900;
    assert(a.offer(120,start)&&b.offer(90,start));
    assert(a.limit(start+1199)==120&&a.limit(start+1200)==48);
    for(unsigned i=0;i<3000;i++) {
        uint32_t t=start+i;
        if(i%300==0)b.offer(90,t);
        assert(a.limit(t)+b.limit(t)<=210);
        for(const Lease &l:{a,b})
            assert(255*reserveMA+count*60*l.level(t)<=255*l.limit(t));
    }
    puts("Two LED branches under 210 mA model including rollover, timeout and asymmetric link loss");
}
void optics() {
    uint8_t bytes[profileSize];
    Profile one={128,70,100,60},two;
    assert(pack(one,bytes)&&parse(bytes,two)&&two.id==128&&two.b==60);
    auto corrected=convert(20,20,20,two,false);
    assert(corrected.r==14&&corrected.g==20&&corrected.b==12&&corrected.w==0);
    auto white=convert(20,20,20,Profile{},true);
    assert(!white.r&&!white.b&&!white.g&&white.w==20);
    bytes[8]^=1;
    assert(!parse(bytes,two));
    assert(!pack(Profile{},bytes));
    for(unsigned i=0;i<=255;i++) {
        unsigned observed=0;
        for(unsigned slot=0;slot<=10;slot++)if(markerBit(i,slot))observed|=1<<slot;
        assert(markerID(observed)==int(i));
        for(unsigned j=0;j<=10;j++)assert(markerID(observed^(1<<j))<0);
    }
    puts("RGBW extraction, profile CRC and 256 optical IDs with single-bit errors");
}
void clockTest() {
    uint8_t data[400]={};
    assert(apa(data,maxLength+1,4)==0);
    for(unsigned length:{24u,96u}) {
        size_t bytes=apa(data,length,12);
        assert(bytes==4+4*length+(length+15)/16);
        assert(data[0]==0&&data[3]==0&&data[4]==0xe1&&data[6+4*12]==24&&data[bytes-1]==255);
        printf("APA102 %u pixels, %zu clock bits (not a measured duration)\n",length,bytes*8);
    }
}
}
int main(){stopTest();budget();optics();clockTest();}
