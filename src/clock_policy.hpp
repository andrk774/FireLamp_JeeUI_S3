#pragma once

#include <cstdint>
#include <ctime>
#include <cstring>

namespace lamp_time {

// The local and UTC dates differ by at most one civil day, including at New Year.
inline int offsetMinutes(const std::tm &local,const std::tm &utc){
    const int day=local.tm_year!=utc.tm_year ? local.tm_year-utc.tm_year :
                                             local.tm_yday-utc.tm_yday;
    return (day*24+local.tm_hour-utc.tm_hour)*60+local.tm_min-utc.tm_min;
}
inline bool offsetAt(std::time_t epoch,int &minutes){
    std::tm local{},utc{};
    if(!localtime_r(&epoch,&local)||!gmtime_r(&epoch,&utc))return false;
    minutes=offsetMinutes(local,utc);
    return minutes>=-14*60&&minutes<=14*60;
}
inline bool civil(const std::tm &t){
    const int days[]={31,28,31,30,31,30,31,31,30,31,30,31};
    return t.tm_year>=120&&t.tm_year<200&&t.tm_mon>=0&&t.tm_mon<12&&
        t.tm_mday>=1&&t.tm_mday<=days[t.tm_mon]+(t.tm_mon==1&&t.tm_year%4==0)&&
        t.tm_hour>=0&&t.tm_hour<24&&t.tm_min>=0&&t.tm_min<60&&t.tm_sec>=0&&t.tm_sec<60;
}
enum class Rtc : unsigned { absent, sampling, valid, invalid, stalled, backwards, drift };
struct RtcWindow {
    Rtc state=Rtc::absent;
    int64_t firstMs=0,firstTime=0,lastMs=0,lastTime=0,changed=0;
    Rtc observe(int64_t nowMs,int64_t rtcSeconds){
        if(state!=Rtc::absent && state!=Rtc::sampling)return state;
        if(rtcSeconds<1577836800LL || rtcSeconds>=4102444800LL)return state=Rtc::invalid;
        if(state==Rtc::absent){
            changed=firstMs=lastMs=nowMs;
            firstTime=lastTime=rtcSeconds;
            return state=Rtc::sampling;
        }
        if(nowMs<=lastMs||rtcSeconds<lastTime)return state=Rtc::backwards;
        if(rtcSeconds!=lastTime)changed=nowMs;
        if(nowMs-changed>=2000)return state=Rtc::stalled;
        // Seconds-only hardware has up to one second of quantization error.
        const auto bad=[](int64_t n){return n>1100||n< -1100;};
        if(bad((rtcSeconds-firstTime)*1000-(nowMs-firstMs))||
           bad((rtcSeconds-lastTime)*1000-(nowMs-lastMs)))return state=Rtc::drift;
        lastMs=nowMs;
        lastTime=rtcSeconds;
        if(nowMs-firstMs>=3000)state=Rtc::valid;
        return state;
    }
};

// Independent estimates of Unix milliseconds at monotonic time zero.
// The fixed electorate is three configured servers, including timeouts.
struct Consensus {
    uint32_t peers[3]{};
    int64_t estimates[3]{};
    unsigned count=0;
    bool add(uint32_t peer,int64_t estimate){
        if(!peer||count>=3)return false;
        for(unsigned i=0;i<count;i++)if(peer==peers[i])return false;
        peers[count]=peer; estimates[count++]=estimate;
        return true;
    }
    unsigned decide(int64_t &estimate) const{
        if(count<2)return 0;
        int64_t a=estimates[0],b=estimates[1],c=estimates[2];
        auto order=[](int64_t &x,int64_t &y){if(x>y){auto t=x;x=y;y=t;}};
        order(a,b);
        if(count==2){
            if(b-a>500)return 0;
            estimate=a+(b-a)/2;
            return 2;
        }
        order(b,c);order(a,b);
        const bool left=b-a<=250,right=c-b<=250;
        if(!left&&!right)return 0;
        if(left&&right){estimate=b;return 3;}
        estimate=left?a+(b-a)/2:b+(c-b)/2;
        return 2;
    }
};
inline uint32_t be32(const uint8_t *p){
    return uint32_t(p[0])<<24 | uint32_t(p[1])<<16 | uint32_t(p[2])<<8 | p[3];
}
inline bool reply(const uint8_t *packet,size_t n,const uint8_t *nonce,
                  int64_t sentMs,int64_t recvMs,int64_t &estimate){
    if(n<48 || (packet[0]&7)!=4 || ((packet[0]>>3)&7)<3 || ((packet[0]>>3)&7)>4 ||
        (packet[0]>>6)==3 || !packet[1] || packet[1]>15 ||
        std::memcmp(packet+24,nonce,8)!=0 || recvMs<sentMs || recvMs-sentMs>1000)return false;
    uint32_t seconds=be32(packet+40);
    if(!seconds&&!be32(packet+44))return false;
    // NTP seconds wrap in February 2036. Only 2020..2099 is supported.
    int64_t unixSec=int64_t(seconds)-2208988800LL;
    if(unixSec<0)unixSec+=4294967296LL;
    if(unixSec<1577836800LL||unixSec>=4102444800LL)return false;
    estimate=unixSec*1000+((uint64_t(be32(packet+44))*1000)>>32)-sentMs-(recvMs-sentMs)/2;
    return true;
}
}
