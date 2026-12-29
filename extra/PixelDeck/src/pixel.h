#pragma once
#include <stdint.h>
#include <stddef.h>

namespace pixel {
constexpr int count=16;
constexpr int maxLevel=24;
constexpr unsigned maxLength=96;
struct Profile {
    uint16_t id=0;
    uint8_t r=100,g=100,b=100;
    bool valid()const {
        return id!=0&&r>=25&&r<=100&&g>=25&&g<=100&&b>=25&&b<=100;
    }
};

constexpr int profileSize=12;
inline uint16_t checksum(const uint8_t *p,int n) {
    uint16_t check=0xffff;
    for(int i=0;i<n;i++) {
        check^=uint16_t(p[i])<<8;
        for(int j=0;j<8;j++)check=check&0x8000?(check<<1)^0x1021:check<<1;
    }
    return check;
}
inline bool pack(const Profile &profile,uint8_t *data) {
    if(!profile.valid())return false;
    data[0]='F';data[1]='L';data[2]='P';data[3]=1;
    data[4]=profile.id>>8;data[5]=profile.id;
    data[6]=profile.r;data[7]=profile.g;data[8]=profile.b;data[9]=count;
    uint16_t crc=checksum(data,10);
    data[10]=crc>>8;data[11]=crc;
    return true;
}
inline bool parse(const uint8_t *data,Profile &result) {
    if(data[0]!='F'||data[1]!='L'||data[2]!='P'||data[3]!=1||data[9]!=count||
       checksum(data,10)!=data[10]*256+data[11])return false;
    Profile candidate={uint16_t(data[4]*256+data[5]),data[6],data[7],data[8]};
    if(!candidate.valid())return false;
    result=candidate;
    return true;
}

struct GRBW {uint8_t g,r,b,w;};
inline GRBW convert(uint8_t red,uint8_t green,uint8_t blue,const Profile &p,bool white) {
    uint8_t r=red*p.r/100,g=green*p.g/100,b=blue*p.b/100;
    uint8_t common=white?(r<g?(r<b?r:b):(g<b?g:b)):0;
    return {uint8_t(g-common),uint8_t(r-common),uint8_t(b-common),common};
}

// Fixed partitions remain safe under arbitrary delay and dropped host messages.
// Illustrative model only, LED branches on a dedicated test supply.
constexpr unsigned totalMA=240;
constexpr unsigned hardMA=totalMA/2;
constexpr unsigned fallbackMA=48;
constexpr unsigned reserveMA=2*count;
struct Lease {
    uint32_t stamp=0;
    unsigned granted=0;
    bool offer(unsigned cap,uint32_t now) {
        if(cap<fallbackMA||cap>hardMA)return false;
        granted=cap;stamp=now;
        return true;
    }
    unsigned limit(uint32_t now)const {
        return granted&&now-stamp<1200?granted:fallbackMA;
    }
    unsigned level(uint32_t now)const {
        unsigned bound=(limit(now)-reserveMA)*255/(count*3*20);
        return bound<maxLevel?bound:maxLevel;
    }
};

constexpr unsigned darkDelay=25,disableDelay=10;
template<class Hardware>
bool shutdown(Hardware &pins) {
    bool sent=pins.black();
    pins.pause(darkDelay);
    pins.buffer(false);
    pins.pause(disableDelay);
    pins.power(false);
    return sent;
}

inline size_t apa(uint8_t *dst,unsigned length,unsigned step) {
    if(!length||length>maxLength)return 0;
    size_t n=0;
    for(int i=0;i<4;i++)dst[n++]=0;
    for(unsigned i=0;i<length;i++) {
        dst[n++]=0xe1;  // Global brightness 1/31
        dst[n++]=0;
        dst[n++]=step%length==i?24:0;
        dst[n++]=0;
    }
    for(unsigned i=0;i<(length+15)/16;i++)dst[n++]=255;
    return n;
}

inline bool markerBit(uint8_t id,unsigned slot) {
    if(slot==0)return true;
    if(slot==1||slot>10)return false;
    if(slot<=9)return (id>>(slot-2))&1;
    bool parity=false;
    for(int i=0;i<8;i++)parity^=bool((id>>i)&1);
    return parity;
}
inline int markerID(unsigned observed) {
    if((observed&3)!=1||observed>=2048)return -1;
    uint8_t value=observed>>2;
    return markerBit(value,10)==bool(observed&1024)?int(value):-1;
}
}
