#pragma once
#include "src/ranger.h"
#include <cassert>
#include <cstdio>
#include <vector>
#include <map>
#include <string>

namespace selftest {
struct WireBus {
    uint8_t regs[512]{};
    bool failing=false;
    unsigned writes=0;
    WireBus(){
        regs[0x10f]=0xea;regs[0x110]=0xcc;
        regs[0xe5]=1;regs[0xdf]=42;
    }
    bool get(unsigned at,uint8_t *p,size_t n){
        if(failing||at+n>sizeof(regs))return false;
        std::memcpy(p,regs+at,n);
        return true;
    }
    bool put(unsigned at,const uint8_t *p,size_t n){
        if(failing||at+n>sizeof(regs))return false;
        ++writes;
        std::memcpy(regs+at,p,n);
        return true;
    }
    bool set(unsigned at,uint8_t val){
        if(at==0x86 && val==1)regs[0x31]&=0xfe;
        return put(at,&val,1);
    }
    void packet(int mm,uint8_t status=9){
        regs[0x31]|=1;
        ++regs[0x8b];
        regs[0x89]=status;
        regs[0x96]=uint8_t(mm>>8);
        regs[0x97]=uint8_t(mm);
    }
};
void gesture(){
    WireBus bus;
    field::Ranger ranger;
    bus.regs[0x110]=0;
    assert(!ranger.start(bus,0)&&!bus.writes);
    bus.regs[0x110]=0xcc;
    uint32_t now=0xffffff00;
    assert(ranger.start(bus,now));
    assert(bus.regs[0x5f]==0xad&&bus.regs[0x62]==0xc6);
    assert(bus.regs[0x87]==0x40&&bus.regs[0x30]==1);
    auto reading=[&](int mm,int status=9){
        now+=90;
        bus.packet(mm,status);
        return ranger.poll(bus,now);
    };
    assert(!reading(90)&&!ranger.calibrating&&bus.regs[8]==9);
    for(int n=0;n<100;++n)assert(!reading(90));
    for(int n=0;n<4;++n)assert(!reading(600));
    // A stationary object can hold the first approach indefinitely.
    for(int n=0;n<80;++n)assert(!reading(80));
    for(int n=0;n<6;++n)assert(!reading(600));
    assert(!reading(100));
    bus.regs[0x31]|=1;
    assert(!ranger.poll(bus,now+25));
    assert(ranger.hand.phase==field::Hand::FirstNear);
    assert(!reading(105,4)&&ranger.millimeters==-1);
    int fired=0;
    for(int mm:{350,400,120,95,240,390,420,110,80,310,320})fired+=reading(mm);
    assert(fired==1);
    for(int n=0;n<20;++n)assert(!reading(600));
    assert(ranger.poll(bus,now+700)<0&&!ranger.active&&!bus.regs[0x87]);
    assert(ranger.start(bus,0));
    bus.failing=true;
    assert(ranger.poll(bus,100)<0&&!ranger.active);
    puts("VL53L1X startup, double approach, stale data, timeout and invalid status OK");
}
void direction(){
    field::Lid lid;
    uint32_t t=0xfffffff0;
    auto update=[&](int angle,uint8_t status=0x20){
        uint8_t r[]={status,uint8_t(angle>>8),uint8_t(angle)};
        return lid.feed(r,t+=40);
    };
    assert(!lid.center(t));
    assert(update(4094));
    assert(lid.center(t)&&lid.left==100);
    assert(update(1)&&lid.travel==3&&lid.left==100);
    assert(update(4095)&&lid.travel==1);
    assert(update(1022)&&lid.left==50);
    assert(update(2046)&&lid.left==0&&lid.apply(0,17,t)==0&&lid.apply(1,17,t)==17);
    for(unsigned angle=0;angle<4096;++angle){
        assert(update(angle));
        assert(lid.left>=0&&lid.left<=100);
        for(unsigned side=0;side<2;++side)assert(lid.apply(side,17,t)<=17);
    }
    assert(lid.apply(0,90,t+251)==0);
    for(int status:{0,0x28,0x30,0x38}){
        assert(!update(0,status)&&!lid.valid(t)&&lid.apply(1,90,t)==0);
    }
    assert(!update(4096));
    puts("AS5600 full rotation, both zero crossings, weak and stale magnet OK");
}
void platform(){
    assert(field::signed24(0xffffff)==-1&&field::signed24(0x800000)==-8388608);
    assert(field::signed24(0x7fffff)==8388607&&field::signed24(123)==123);
    for(int sign:{1,-1}){
        uint32_t t=0xfffffff0;
        field::Platform scale;
        auto feed=[&](int offset){return scale.feed(3000+sign*offset,t+=100);};
        assert(!scale.tare(t));
        for(int i=0;i<12;++i)assert(!feed(i%2));
        assert(scale.tare(t)&&!scale.reference(t));
        for(int i=0;i<12;++i)assert(!feed(12));
        assert(!scale.reference(t));
        for(int i=0;i<12;++i)assert(!feed(10000));
        assert(scale.reference(t));
        for(int i=0;i<20;++i)assert(!feed(10000));
        for(int i=0;i<10;++i)assert(!feed(0));
        assert(scale.armed);
        for(int i=0;i<60;++i)assert(!feed(100*i)); // slow rise beyond the empty band
        for(int i=0;i<12;++i)assert(!feed(10000));
        for(int i=0;i<10;++i)assert(!feed(0));
        assert(!feed(7000)&&!feed(5000)&&!feed(8000)&&!feed(8200)&&feed(7900));
        for(int i=0;i<30;++i)assert(!feed(8000));
        for(int i=0;i<10;++i)assert(!feed(0));
        for(int i=0;i<1000;++i)assert(!feed(i)); // zero drift
        assert(!feed(10000)&&!feed(10001)&&feed(10002));
        assert(!scale.feed(8388607,t+1)&&!scale.tared);
    }
    puts("HX711 both polarities, noise, tare, drift, placement and rearm OK");
}

field::Rom rom(unsigned serial){
    field::Rom value=0x28|(field::Rom(serial)<<8);
    uint8_t raw[8];
    field::toBytes(value,raw);
    return value|(field::Rom(field::crc8(raw,7))<<56);
}
// A stateful wired-AND search bus. Scramble enumeration and drive both
// discrepancy branches. Check the MATCH ROM sequence byte by byte.
struct Line {
    std::vector<field::Rom> devices,live;
    std::vector<uint8_t> sent;
    unsigned bit=0;
    bool inverse=false,powered=true;
    uint8_t scratch[9]{};
    bool reset(){
        live=devices;
        sent.clear();
        bit=0;inverse=false;
        return !live.empty();
    }
    void byte(uint8_t c){sent.push_back(c);}
    bool readBit(){
        if(sent.back()==0xb4)return powered;
        if(sent.back()==0xbe){
            assert(bit<72);
            bool result=scratch[bit/8]&(1<<(bit%8));
            ++bit;return result;
        }
        assert(sent.back()==0xf0&&bit<64);
        bool result=true;
        for(auto n:live)if(bool((n>>bit)&1)==inverse)result=false;
        inverse=!inverse;
        return result;
    }
    void writeBit(bool selected){
        assert(!inverse&&bit<64);
        live.erase(std::remove_if(live.begin(),live.end(),[&](field::Rom id){
            return bool((id>>bit)&1)!=selected;
        }),live.end());
        ++bit;
    }
};
void probes(){
    using namespace field;
    Line line;
    Inventory first,second;
    assert(!enumerate(line,first));
    line.devices={rom(1),rom(37),rom(2),rom(256)};
    assert(enumerate(line,first)&&first.n==4);
    std::map<std::string,std::string> names;
    for(auto id:line.devices){
        char key[14],wireId[17];
        nameKey(id,key);
        printId(id,wireId);
        assert(first.lookup(wireId)==id&&std::strlen(key)==13);
        names[key]=wireId;
    }
    assert(names.size()==4);
    assert(label("lid-3")&&!label("")&&!label("no spaces")&&!label("morethan16letters"));
    std::reverse(line.devices.begin(),line.devices.end());
    assert(enumerate(line,second)&&second.n==4);
    for(auto id:second.ids){
        char key[14],wireId[17];
        nameKey(id,key);printId(id,wireId);
        assert(names.at(key)==wireId);
    }
    line.powered=false;
    assert(!convert(line));
    line.powered=true;
    assert(convert(line)&&line.sent==std::vector<uint8_t>({0xcc,0x44}));
    int16_t value;
    uint8_t block[]={0x5e,0xff,0x4b,0x46,0x7f,0xff,0x0c,0x10,0};
    block[8]=crc8(block,8);
    std::memcpy(line.scratch,block,sizeof(block));
    assert(readOne(line,rom(37),value)&&value==-162);
    assert(line.sent.size()==10&&line.sent[0]==0x55&&line.sent[9]==0xbe);
    for(unsigned n=0;n<8;++n)assert(line.sent[n+1]==uint8_t(rom(37)>>(n*8)));
    line.scratch[8]^=1;
    assert(!readOne(line,rom(37),value));
    block[0]=0x50;block[1]=5;block[8]=crc8(block,8);
    assert(!temperature(block,value));
    block[0]=0x93;block[1]=1;block[4]=0x1f;block[8]=crc8(block,8);
    assert(temperature(block,value)&&value==0x190);
    line.devices.push_back(rom(5));
    assert(!enumerate(line,first));
    line.devices={rom(42)^0x8000};
    assert(!enumerate(line,first));
    puts("1-Wire ROM search, name keys, temperature CRC, power and probe limit OK");
}
inline void extensions(){gesture();direction();platform();probes();}
}
