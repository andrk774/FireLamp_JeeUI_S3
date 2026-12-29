#pragma once
#include <cstdint>
#include <cstddef>

namespace irlab {
constexpr unsigned capacity=100;
constexpr unsigned pulseCapacity=80;
constexpr uint8_t address=0x52;
constexpr uint32_t periodUs=110000;
enum class Mode {quiet,radio,gpio,rmt};
constexpr Mode sequence[]={Mode::quiet,Mode::radio,Mode::gpio,Mode::rmt,
                           Mode::rmt,Mode::gpio,Mode::radio,Mode::quiet};
constexpr size_t passCount=sizeof(sequence)/sizeof(sequence[0]);
inline bool receiving(Mode m){return m==Mode::gpio||m==Mode::rmt;}
inline const char *name(Mode m){
    switch(m){
        case Mode::gpio:return "gpio";
        case Mode::rmt:return "rmt";
        case Mode::radio:return "radio";
        default:return "quiet";
    }
}
// One unique command per slot, with both NEC check bytes. LSB first.
inline uint32_t message(uint8_t sequenceNumber){
    return address|(uint32_t(255-address)<<8)|(uint32_t(sequenceNumber)<<16)
           |(uint32_t(255-sequenceNumber)<<24);
}
inline uint16_t mark(unsigned n){return n==0?9000:560;}
inline uint16_t space(uint32_t word,unsigned n){
    if(n==0)return 4500;
    if(n>32)return 2500;
    return (word>>(n-1))&1?1690:560;
}

struct Capture {
    uint16_t times[pulseCapacity]{};
    unsigned count=0;
    bool overflow=false,badEdge=false;
    // Normalize a leading high idle and a final high idle. GPIO snapshots
    // terminate on the last edge, RMT can supply a final idle interval.
    void append(bool high,uint32_t duration){
        if(!duration || (!count&&high))return;
        if(count>=pulseCapacity){overflow=true;return;}
        if(bool(count%2)!=high)badEdge=true;
        times[count++]=duration>65535?65535:uint16_t(duration);
    }
};
inline bool close(uint32_t delta,uint32_t reference){
    return delta>=reference*3/4&&delta<=reference*5/4;
}
// Codes: K correct, N missing, X excess/overflow, B malformed, W wrong word.
inline char grade(const Capture &capture,uint8_t expected){
    if(capture.overflow||capture.count>68)return 'X';
    if(!capture.count)return 'N';
    const auto *p=capture.times;
    if(capture.badEdge||capture.count<67||!close(p[0],9000)||!close(p[1],4500)||!close(p[66],560))
        return 'B';
    uint32_t word=0;
    for(unsigned i=0;i<32;++i){
        if(!close(p[i*2+2],560))return 'B';
        const unsigned s=p[i*2+3];
        if(close(s,1690))word|=uint32_t(1)<<i;
        else if(!close(s,560))return 'B';
    }
    if(uint8_t(word^(word>>8))!=255||uint8_t((word>>16)^(word>>24))!=255)return 'B';
    return word==message(expected)?'K':'W';
}
struct Results {
    uint32_t duration=0, idle[2]{},bytes=0;
    unsigned sent=0,ok=0,maxPeriod=0,minPeriod=UINT32_MAX;
    char trace[capacity+1]{};
    void record(char outcome,uint32_t elapsed){
        if(sent>=capacity)return;
        if(outcome=='K')++ok;
        trace[sent++]=outcome;
        if(elapsed>maxPeriod)maxPeriod=elapsed;
        if(elapsed<minPeriod)minPeriod=elapsed;
    }
};
inline double rate(const Results &r,unsigned core){return 1000000.0*r.idle[core]/r.duration;}
// Infer lost idle capacity relative to an otherwise identical TX-only test.
// The two cores are averaged. Signed values retain measurement noise.
inline double load(const Results &run,const Results &first,const Results &last){
    double sum=0;
    for(unsigned c=0;c<2;++c){
        const auto baseline=.5*(rate(first,c)+rate(last,c));
        sum+=1.-rate(run,c)/baseline;
    }
    return 50.*sum;
}
template<class Sink>
inline void report(Sink &sink,const Results (&results)[passCount],unsigned n,bool audible,unsigned mhz){
    sink.printf("{\"irBench\":1,\"n\":%u,\"cpuMHz\":%u,\"volume\":%u,\"periodUs\":%u,\"runs\":[",
                  n,mhz,audible?8u:0u,unsigned(periodUs));
    for(unsigned i=0;i<passCount;i++){
        auto &r=results[i];
        sink.printf("%s{\"method\":\"%s\",\"elapsedUs\":%u,\"minUs\":%u,\"maxUs\":%u,"
                      "\"idle\":[%u,%u],\"fedBytes\":%u,\"sent\":%u,\"trace\":\"%s\",\"loadPct\":%.5f",
                      i?",":"",name(sequence[i]),unsigned(r.duration),r.minPeriod,r.maxPeriod,
                      unsigned(r.idle[0]),unsigned(r.idle[1]),unsigned(r.bytes),r.sent,r.trace,
                      load(r,results[0],results[passCount-1]));
        if(receiving(sequence[i]))
            sink.printf(",\"ok\":%u,\"lost\":%u",r.ok,r.sent-r.ok);
        sink.print("}");
    }
    sink.println("]}");
}
}
