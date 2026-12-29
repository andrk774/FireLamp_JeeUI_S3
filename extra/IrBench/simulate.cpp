// No hardware. Exercise the exact packet, decoder and report code with
// controlled corruptions. CPU counters below are deliberately synthetic.
#include "src/timing.h"
#include "../../src/radio_logic.hpp"
#include <cassert>
#include <cstdio>
#include <vector>
#include <fstream>
#include <iterator>
using namespace irlab;

namespace {
struct Sink {
    template<class... Args>
    void printf(const char* fmt,Args... values){std::printf(fmt,values...);}
    void print(const char* data){std::fputs(data,stdout);}
    void println(const char* data){std::puts(data);}
};
void checkFixture(){
    std::ifstream file("tone.mp3",std::ios::binary);
    assert(file);
    const std::vector<uint8_t> bytes(std::istreambuf_iterator<char>(file),{});
    unsigned frames=0;
    size_t offset=0;
    while(offset<bytes.size()){
        assert(bytes.size()-offset>=7);
        auto data=bytes.data()+offset;
        auto head=radio_fw::header(data);
        assert(head.type==radio_fw::Codec::mp3 && (head.bytes==417||head.bytes==418));
        assert(data[1]==0xfb && (data[2]&0xfc)==0x90 && (data[3]&0xc0)==0xc0);
        // No bit reservoir. Each frame can start playback independently.
        assert(data[4]==0 && (data[5]&0x80)==0);
        offset+=head.bytes;
        ++frames;
    }
    assert(offset==bytes.size()&&frames>10);
}

Capture synthetic(uint8_t key,bool rmt){
    Capture result;
    auto word=message(key);
    if(rmt)result.append(true,30);
    uint32_t now=0xfffffff0u;
    for(unsigned i=0;i<34;++i){
        uint32_t next=now+mark(i);
        result.append(false,next-now);
        now=next;
        if(i<33||rmt){
            next=now+space(word,i);
            result.append(true,next-now);
            now=next;
        }
    }
    return result;
}

void verify(){
    checkFixture();
    assert(message(1)==0xfe01ad52u);
    for(unsigned key=0;key<256;++key){
        auto gpio=synthetic(key,false);
        auto rmt=synthetic(key,true);
        assert(gpio.count==67&&rmt.count==68);
        assert(grade(gpio,key)=='K'&&grade(rmt,key)=='K');
        assert(grade(gpio,uint8_t(key+1))=='W');
        for(unsigned n=0;n<67;++n){
            auto shortFrame=gpio;
            shortFrame.count=n;
            assert(grade(shortFrame,key)==(n?'B':'N'));
            auto damaged=rmt;
            damaged.times[n]=50;
            assert(grade(damaged,key)=='B');
            // The tolerance is symmetric. The boundary itself is valid.
            auto early=gpio,late=rmt;
            early.times[n]=gpio.times[n]*3/4;
            late.times[n]=rmt.times[n]*5/4;
            assert(grade(early,key)=='K'&&grade(late,key)=='K');
        }
        // Flip one valid NEC duration, violating the inverse byte.
        gpio.times[3]=gpio.times[3]==560?1690:560;
        assert(grade(gpio,key)=='B');
        rmt.append(false,560);
        assert(grade(rmt,key)=='X');
        for(unsigned k=0;k<100;++k)rmt.append(false,560);
        assert(rmt.overflow&&rmt.count==pulseCapacity);
    }
    Capture duplicated;
    duplicated.append(false,9000);
    duplicated.append(false,4500);
    assert(duplicated.badEdge);
}
}

int main(){
    verify();
    constexpr unsigned n=100;
    Results rows[passCount]{};
    for(unsigned i=0;i<passCount;++i){
        auto &row=rows[i];
        const auto mode=sequence[i];
        row.duration=n*periodUs;
        if(mode!=Mode::quiet)row.bytes=n*1760;
        const unsigned lostCapacity=mode==Mode::quiet?0:mode==Mode::radio?10:mode==Mode::rmt?11:12;
        row.idle[0]=110000*(100-lostCapacity);
        row.idle[1]=55000*(100-lostCapacity);
        for(unsigned key=1;key<=n;++key){
            if(!receiving(mode)){row.record('-',periodUs);continue;}
            auto signal=synthetic(key,mode==Mode::rmt);
            if(key==1)signal.count=0;
            if(mode==Mode::gpio && key==2)signal.overflow=true;
            if(mode==Mode::gpio && key==3)signal.times[0]=2;
            if(mode==Mode::rmt && key==4)signal=synthetic(5,true);
            row.record(grade(signal,key),periodUs);
        }
        assert(row.trace[n]==0);
    }
    Sink output;
    report(output,rows,n,false,240);
}
