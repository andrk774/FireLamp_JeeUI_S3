#include "../../src/clock_policy.hpp"
#include <cassert>
#include <cstdlib>
#include <cstdio>

using namespace lamp_time;

static int offset(const char *tz,time_t t){
    setenv("TZ",tz,1);
    tzset();
    int out=0;
    assert(offsetAt(t,out));
    return out;
}
int main(){
    assert(offset("UTC+5",1704067200)==-300);
    assert(offset("UTC-5:45",1704067199)==345);
    const char *dst="EST5EDT,M3.2.0,M11.1.0";
    assert(offset(dst,1710053999)==-300 && offset(dst,1710054000)==-240);
    assert(offset(dst,1730613599)==-240 && offset(dst,1730613600)==-300);

    std::tm broken{};
    broken.tm_year=125;broken.tm_mon=1;broken.tm_mday=29;
    assert(!civil(broken));
    broken.tm_year=124;assert(civil(broken));
    broken.tm_sec=60;assert(!civil(broken));
    RtcWindow rtc;
    const int64_t t=1773212400;
    assert(rtc.state==Rtc::absent);
    assert(rtc.observe(0,0)==Rtc::invalid);
    rtc={};
    assert(rtc.observe(0,t)==Rtc::sampling && rtc.observe(2500,t)==Rtc::stalled);
    rtc={};
    assert(rtc.observe(0,t)==Rtc::sampling && rtc.observe(2000,t-1)==Rtc::backwards);
    rtc={};
    assert(rtc.observe(0,t)==Rtc::sampling && rtc.observe(2000,t+30)==Rtc::drift);
    rtc={};
    assert(rtc.observe(0,t)==Rtc::sampling && rtc.observe(1003,t+1)==Rtc::sampling &&
           rtc.observe(2030,t+2)==Rtc::sampling && rtc.observe(3089,t+3)==Rtc::valid);

    int64_t correction=0;
    Consensus samples;
    assert(!samples.decide(correction));
    assert(samples.add(1,100)&&!samples.add(1,101)&&!samples.decide(correction));
    assert(samples.add(2,200)&&samples.decide(correction)==2&&correction==150);
    assert(samples.add(3,12000)&&samples.decide(correction)==2&&correction==150);
    samples={};
    assert(samples.add(1,12000)&&samples.add(2,0)&&samples.add(3,-12000));
    correction=42;assert(!samples.decide(correction)&&correction==42);
    samples={};
    assert(samples.add(1,-150)&&samples.add(2,110)&&samples.add(3,-40));
    assert(samples.decide(correction)==3&&correction==-40);

    uint8_t response[48]{},nonce[8]={1,2,3,4,5,6,7,8};
    response[0]=0x24;response[1]=3;
    std::memcpy(response+24,nonce,8);
    const int64_t epochs[]={t,2250000000LL};
    for(auto epoch:epochs){
        const uint32_t stamp=uint32_t(epoch+2208988800LL);
        for(unsigned i=0;i<4;++i)response[40+i]=uint8_t(stamp>>(24-8*i));
        response[44]=128;
        assert(reply(response,48,nonce,450,550,correction)&&correction==epoch*1000);
        assert(!reply(response,47,nonce,0,10,correction));
        assert(!reply(response,48,nonce,0,1500,correction));
        nonce[3]^=1;assert(!reply(response,48,nonce,0,10,correction));nonce[3]^=1;
        response[0]|=0xc0;assert(!reply(response,48,nonce,0,10,correction));response[0]=0x24;
        response[1]=0;assert(!reply(response,48,nonce,0,10,correction));response[1]=3;
    }
    puts("Time: midnight, DST, RTC reliability, unique NTP majority, rejected packets, NTP era rollover OK");
}
