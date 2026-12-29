#pragma once
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstring>

namespace field {

struct Hand {
    // Two deliberate approach-and-release cycles. Require the far background
    // before arming, then two stable readings per transition.
    enum Stage {Clear,FirstNear,FirstAway,SecondNear,SecondAway} phase=Clear;
    uint32_t started=0,last=0;
    int previous=0;
    unsigned stable=0;
    void reset(){*this=Hand{};}
    bool feed(int mm,uint32_t now){
        if(mm<40||mm>1800){reset();return false;}
        if(now-last>450 || (phase>=FirstAway && now-started>3000))reset();
        last=now;
        int side=mm<=170?1:mm>=280?2:0;
        if(!side){stable=0;previous=0;return false;}
        if(side!=previous){stable=0;previous=side;}
        if(stable<2)++stable;
        if(stable<2)return false;
        switch(phase){
            case Clear:
                if(side==2)phase=FirstNear;
                break;
            case FirstNear:
                if(side==1){phase=FirstAway;started=now;}
                break;
            case FirstAway:
                if(side==2)phase=SecondNear;
                break;
            case SecondNear:
                if(side==1)phase=SecondAway;
                break;
            case SecondAway:
                if(side==2){phase=Clear;stable=0;return true;}
                break;
        }
        return false;
    }
};

struct Lid {
    int raw=-1,zero=0;
    int64_t travel=0;
    uint32_t when=0;
    int left=0;
    bool valid(uint32_t t)const{return raw>=0 && t-when<=250;}
    void invalidate(){raw=-1;left=0;}
    void aim(){
        // Two opposite indicator sectors. A continuous, periodic envelope
        // avoids abrupt changes at 4095 -> 0 in either direction.
        double radians=(raw-zero)*6.283185307179586/4096.;
        left=int(std::lround(50.+50.*std::cos(radians)));
    }
    bool center(uint32_t t){
        if(!valid(t))return false;
        zero=raw;travel=0;aim();return true;
    }
    bool feed(const uint8_t *statusAngle,uint32_t now){
        const unsigned flags=statusAngle[0]&0x38;
        if(flags!=0x20 || (statusAngle[1]&0xf0)){invalidate();return false;}
        const int next=256*statusAngle[1]+statusAngle[2];
        if(valid(now)){
            int d=next-raw;
            if(d>2048)d-=4096;
            if(d< -2048)d+=4096;
            travel+=d;
        }else travel=next-zero;
        raw=next;when=now;
        aim();
        return true;
    }
    int apply(unsigned side,int allowed,uint32_t now)const{
        if(!valid(now))return 0;
        return (allowed*(side?100-left:left)+50)/100;
    }
};

inline int32_t signed24(uint32_t value){
    return int32_t(value&0x7fffffu)-int32_t(value&0x800000u);
}
struct Platform {
    static constexpr unsigned count=12;
    int32_t ring[count]{};
    unsigned used=0,next=0;
    int32_t zero=0,span=0,noise=0;
    bool tared=false,armed=false,entering=false;
    uint32_t edge=0,last=0;
    unsigned high=0,clear=0;
    void disarm(){armed=entering=false;clear=high=0;}
    bool stable(int32_t &mean,int32_t &spread)const{
        if(used<count)return false;
        int32_t low=ring[0],peak=low;
        int64_t sum=0;
        for(auto x:ring){sum+=x;low=std::min(low,x);peak=std::max(peak,x);}
        spread=peak-low;
        mean=int32_t(sum/count);
        return spread<=2000;
    }
    bool tare(uint32_t now){
        int32_t mean,spread;
        if(now-last>350||!stable(mean,spread))return false;
        zero=mean;noise=spread;tared=true;span=0;
        used=next=0;disarm();return true;
    }
    bool reference(uint32_t now){
        int32_t mean,spread;
        if(!tared||span||now-last>350||!stable(mean,spread))return false;
        if(std::abs(mean-zero)<std::max<int32_t>(256,8*(noise+spread)))return false;
        span=mean-zero;
        // The calibration weight must be removed before the first event.
        disarm();return true;
    }
    int permille(int32_t raw)const{
        return span?int((int64_t(raw)-zero)*1000/span):0;
    }
    bool feed(int32_t raw,uint32_t now){
        if(raw<=-8388608||raw>=8388607){
            *this=Platform{};
            return false;
        }
        if(used&&now-last>350){disarm();used=next=0;}
        ring[next]=raw;
        next=(next+1)%count;
        if(used<count)++used;
        last=now;
        if(!span)return false;
        const int ratio=permille(raw);
        if(std::abs(ratio)<=200){
            entering=false;high=0;
            if(clear<4)++clear;
            if(clear==4){
                armed=true;
                // Track a slow zero drift only in the empty band.
                zero+=(raw-zero)/64;
            }
            return false;
        }
        clear=0;
        if(!armed || ratio<0){disarm();return false;}
        if(!entering){entering=true;edge=now;}
        if(now-edge>1000){disarm();return false;}
        if(ratio<600){high=0;return false;}
        if(++high<3)return false;
        disarm();
        return true;
    }
};

using Rom=uint64_t;
constexpr unsigned thermometers=4;
inline uint8_t crc8(const uint8_t *data,unsigned length){
    uint8_t value=0;
    for(unsigned n=0;n<length;++n){
        value^=data[n];
        for(int j=0;j<8;++j)value=(value>>1)^((value&1)?0x8c:0);
    }
    return value;
}
inline void toBytes(Rom rom,uint8_t (&out)[8]){
    for(unsigned i=0;i<8;++i)out[i]=uint8_t(rom>>(8*i));
}
inline bool validRom(Rom rom){
    uint8_t data[8];
    toBytes(rom,data);
    return data[0]==0x28&&crc8(data,7)==data[7];
}
inline void printId(Rom rom,char (&out)[17]){
    constexpr char digits[]="0123456789ABCDEF";
    for(unsigned i=0;i<8;++i){
        uint8_t n=uint8_t(rom>>(8*i));
        out[i*2]=digits[n>>4];
        out[i*2+1]=digits[n&15];
    }
    out[16]=0;
}
inline void nameKey(Rom rom,char (&out)[14]){
    // NVS keys allow 15 characters. The family and CRC are verified on
    // input. The middle 48 bits are the unique DS18B20 serial number.
    char code[17];
    printId(rom,code);
    out[0]='d';
    std::memcpy(out+1,code+2,12);
    out[13]=0;
}
inline bool label(const char *text){
    auto n=std::strlen(text);
    if(!n||n>16)return false;
    for(;*text;++text){
        auto c=*text;
        if(!(c>='a'&&c<='z')&&!(c>='A'&&c<='Z')&&!(c>='0'&&c<='9')&&c!='_'&&c!='-')return false;
    }
    return true;
}
inline bool temperature(const uint8_t (&scratch)[9],int16_t &sixteenths){
    if(crc8(scratch,8)!=scratch[8] || (scratch[4]&0x9f)!=0x1f)return false;
    const unsigned resolution=(scratch[4]>>5)&3;
    uint16_t raw=uint16_t(scratch[0])|(uint16_t(scratch[1])<<8);
    raw&=uint16_t(0xffffU<<(3-resolution));
    // Conservatively reject the power-on value. Never show it as a live reading.
    if(raw==0x0550)return false;
    int v=int(raw&0x7fff)-int(raw&0x8000);
    if(v< -55*16||v>125*16)return false;
    sixteenths=int16_t(v);
    return true;
}

struct Inventory {
    Rom ids[thermometers]{};
    unsigned n=0;
    Rom lookup(const char *wireId)const{
        for(unsigned i=0;i<n;++i){
            char out[17];
            printId(ids[i],out);
            if(!std::strcmp(out,wireId))return ids[i];
        }
        return 0;
    }
};
// 1-Wire search ROM, bit 0 first. Abort the whole conversion if a foreign
// family, CRC error, missing branch or fifth device is seen.
template<class Line> bool enumerate(Line &wire,Inventory &list){
    list={};
    Rom previous=0;
    unsigned discrepancy=0;
    do {
        if(list.n==thermometers||!wire.reset())return false;
        wire.byte(0xf0);
        Rom next=0;
        unsigned split=0;
        for(unsigned pos=1;pos<=64;++pos){
            const bool bit=wire.readBit(),inverse=wire.readBit();
            if(bit&&inverse)return false;
            const Rom mask=Rom(1)<<(pos-1);
            bool chosen=bit;
            if(bit==inverse){
                chosen=pos<discrepancy?bool(previous&mask):pos==discrepancy;
                if(!chosen)split=pos;
            }
            if(chosen)next|=mask;
            wire.writeBit(chosen);
        }
        if(!validRom(next))return false;
        for(unsigned i=0;i<list.n;++i)if(list.ids[i]==next)return false;
        list.ids[list.n++]=next;
        previous=next;
        discrepancy=split;
    }while(discrepancy);
    return true;
}
template<class Line> bool convert(Line &line){
    if(!line.reset())return false;
    line.byte(0xcc);
    line.byte(0xb4);
    if(!line.readBit())return false; // External VDD only, no strong pull-up
    if(!line.reset())return false;
    line.byte(0xcc);
    line.byte(0x44);
    return true;
}
template<class Line> bool readOne(Line &line,Rom rom,int16_t &value){
    if(!validRom(rom)||!line.reset())return false;
    line.byte(0x55);
    for(unsigned i=0;i<8;i++)line.byte(uint8_t(rom>>(8*i)));
    line.byte(0xbe);
    uint8_t scratch[9]{};
    for(auto &b:scratch)for(unsigned bit=0;bit<8;bit++)if(line.readBit())b|=1<<bit;
    return temperature(scratch,value);
}
}
