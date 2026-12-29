#pragma once
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstdint>
#include <cstring>

namespace lab {
constexpr int width=16, height=8, pixels=width*height;
constexpr unsigned presets=4096, maxLevel=16, samples=128;
struct Color {
    uint8_t r,g,b;
    bool operator==(const Color &other) const {return r==other.r&&g==other.g&&b==other.b;}
};
using Palette = Color[256];

// Deterministic 256-entry table for both memory locations.
inline Color color(uint8_t i){
    const uint8_t s=(i%85)*3;
    if(i<85)return {uint8_t(255-s),s,0};
    if(i<170)return {0,uint8_t(255-s),s};
    return {s,0,uint8_t(255-s)};
}
inline void fillTable(Color *table){
    for(int n=0;n<256;++n)table[n]=color(n);
}
inline bool due(uint32_t now,uint32_t deadline){return int32_t(now-deadline)>=0;}

struct Arena {
    uint8_t bytes[2*pixels];
    unsigned used=0,peak=0;
    uint8_t *take(unsigned n){
        if(n>sizeof(bytes)-used)return nullptr;
        uint8_t *result=bytes+used;
        used+=n;
        peak=std::max(peak,used);
        return result;
    }
    void reset(){used=0;}
};
struct Note {uint8_t code;uint32_t first,last,times;};
struct Journal {
    Note rows[8]{};
    unsigned count=0,next=0;
    void record(uint8_t code,uint32_t now){
        Note &last=rows[(next+7)%8];
        if(count && last.code==code){
            last.last=now;
            if(last.times!=UINT32_MAX)++last.times;
            return;
        }
        rows[next]={code,now,now,1};
        next=(next+1)%8;
        if(count<8)++count;
    }
    const Note &at(unsigned chronological)const{return rows[(next+8-count+chronological)%8];}
};

struct Preset {
    unsigned id;
    uint8_t shade, speed, spacing;
    bool vertical;
};
inline Preset load(unsigned id){
    // Compact encoded catalogue; no per-preset RAM table.
    return {id,uint8_t((id&63)*4),uint8_t(1+((id>>6)&7)),
            uint8_t(3+4*((id>>9)&3)),bool(id&2048)};
}
struct Deck {
    Preset current=load(0), next=load(1);
    unsigned loads=2;
    bool choose(unsigned id){
        if(id>=presets)return false;
        if(current.id==id)return true;
        if(next.id==id)current=next;
        else {current=load(id);++loads;}
        next=load((id+1)%presets);++loads;
        return true;
    }
};
// Call once per loop. The caller sends only this fragment, before advancing.
inline int catalog(char *out,size_t size,unsigned index){
    if(index>=presets)return -1;
    const auto p=load(index);
    int n=snprintf(out,size,"%c{\"id\":%u,\"shade\":%u,\"speed\":%u,\"spacing\":%u,\"vertical\":%u}%s",
                   index?',':'[',index,unsigned(p.shade),unsigned(p.speed),unsigned(p.spacing),
                   unsigned(p.vertical),index+1==presets?"]\n":"");
    return n<0 || size_t(n)>=size?-1:n;
}

struct Glyphs {
    // Each glyph is five packed 3-bit rows. Low rows come first.
    struct Slot { uint8_t id=255; uint16_t bits=0; };
    Slot lru[6];
    unsigned misses=0,hits=0;
    static uint16_t read(unsigned id){
        constexpr uint16_t font[]={075557,072262,074717,071717,011755,
                                  071747,075747,011117,075757,071757};
        return id<10?font[id]:0;
    }
    uint16_t get(uint8_t id){
        unsigned i=0;
        while(i<6 && lru[i].id!=id)++i;
        Slot s;
        if(i<6){s=lru[i];++hits;}
        else{s={id,read(id)};i=5;++misses;}
        while(i){ lru[i]=lru[i-1];--i; }
        lru[0]=s;
        return s.bits;
    }
};

enum Source:uint8_t {SerialInput,Infrared,Knob,Mqtt};
struct Change {uint32_t seq=0; Source source=SerialInput; uint8_t level=0;};
struct Brightness {
    // Single consumer/writer on the render thread. Inputs enqueue from loop().
    Change pending{0,SerialInput,4}, applied=pending;
    Change last[16]{};
    uint32_t commits=0;
    bool set(Source source,int level){
        if(level<0 || level>int(maxLevel))return false;
        pending={pending.seq+1,source,uint8_t(level)};
        last[pending.seq%16]=pending;
        return true;
    }
    void step(Source source,int by){
        set(source,std::max(0,std::min(int(maxLevel),int(pending.level)+by)));
    }
    bool commit(){
        if(pending.seq==applied.seq)return false;
        const bool changed=pending.level!=applied.level;
        applied=pending;
        ++commits;
        return changed;
    }
};

// Decode interval between falling edges of successive NEC bursts in microseconds.
// Does not invent keys for NEC repeat frames or accept an invalid command inverse.
struct Nec {
    uint32_t word=0; unsigned bits=32;
    int accept(uint32_t duration){
        if(duration>=12800 && duration<=14200){bits=0;word=0;return -1;}
        if(bits==32)return -1;
        if(duration>=1910 && duration<=2580)word|=uint32_t(1)<<bits;
        else if(duration<850 || duration>1410){bits=32;return -1;}
        if(++bits<32)return -1;
        if(uint8_t(word^(word>>8))!=255||uint8_t((word>>16)^(word>>24))!=255)return -1;
        return int((word>>16)&255);
    }
};
struct Encoder {
    uint8_t prev=0;int quarter=0;
    int update(uint8_t ab){
        static constexpr int8_t q[]={0,1,-1,0,-1,0,0,1,1,0,0,-1,0,-1,1,0};
        if((prev^ab)==3)quarter=0;
        quarter+=q[(prev<<2)|ab]; prev=ab;
        if(quarter==4||quarter==-4){int dir=quarter/4;quarter=0;return dir;}
        return 0;
    }
};
struct Stats {
    uint32_t frames=0,late=0,worst=0,streak=0;
    uint8_t detail=1;
    void measure(uint32_t us,uint32_t budget){
        ++frames;
        worst=std::max(worst,us);
        if(us>budget){
            ++late;streak=0;
            detail=std::min(4,int(detail)*2);
        }else if(us<budget*3/4 && ++streak>=30){
            if(detail>1)detail/=2;
            streak=0;
        }else if(us>=budget*3/4)streak=0;
    }
    double percent() const{return frames?100.0*late/frames:0;}
};

enum Mode:uint8_t {Clock, Waves, Music};
struct Scene {
    Arena scratch;
    Deck deck;
    Glyphs glyphs;
    Color frame[pixels]{};
    Brightness brightness;
    Stats stats;
    Mode mode=Clock;
    unsigned minute=0;
    uint8_t bands[8]{},icon=0;
    uint32_t builds=0,transforms=0,skipped=0;
    bool dirty=true;
    void time(unsigned m){if(m!=minute){minute=m;dirty=true;}}
    void sensor(uint8_t state){if(icon!=state){icon=state;dirty=true;}}
    void select(Mode m){mode=m;dirty=true;}
    void spectrum(const int16_t *audio){
        // 128-sample Goertzel filters on bins 1..8, no dynamic allocation.
        ++transforms;
        for(unsigned i=0;i<8;++i){
            float k=2*std::cos(6.2831853f*(i+1)/samples),a=0,b=0;
            for(unsigned j=0;j<samples;++j){
                const float v=audio[j]+k*a-b;
                b=a;a=v;
            }
            float amplitude=std::sqrt(std::max(0.f,a*a+b*b-k*a*b));
            bands[i]=uint8_t(std::min(7.f,amplitude/6000.f));
        }
    }
    void stamp(uint8_t *mask,int x,unsigned n){
        uint16_t bits=glyphs.get(n);
        for(int y=1;y<=5;++y){
            for(int j=0;j<3;++j)if(bits&(4>>j))mask[y*width+x+j]=1;
            bits>>=3;
        }
    }
    bool render(uint32_t tick,const Color *table,const int16_t *audio=nullptr){
        const bool changed=brightness.commit();
        dirty|=changed;
        const uint8_t level=brightness.applied.level;
        if(!level){
            dirty=false;
            if(!changed){++skipped;return false;}
            std::fill_n(frame,pixels,Color{});
            std::fill_n(bands,8,0);
            ++builds;
            return true;
        }
        if(mode==Clock && !dirty){++skipped;return false;}
        if(mode==Music && !audio){++skipped;return false;}
        if(mode==Music)spectrum(audio);
        dirty=false;
        ++builds;
        scratch.reset();
        auto *mask=scratch.take(pixels);
        auto *shade=scratch.take(pixels);
        std::fill_n(mask,pixels,0);
        const auto p=deck.current;
        if(mode!=Music){
            stamp(mask,0,minute/600);
            stamp(mask,4,(minute/60)%10);
            stamp(mask,9,(minute%60)/10);
            stamp(mask,13,minute%10);
            mask[2*width+7]=mask[4*width+7]=1;
        }
        // Decimate only the background. Text and spectrum use full resolution.
        const int step=stats.detail;
        for(int y=0;y<height;++y){
            for(int x=0;x<width;x+=step){
                uint32_t u=p.vertical?y:x,v=p.vertical?x:y;
                uint8_t index=p.shade+(u*u+v)*p.spacing+(mode==Clock?0:tick*p.speed);
                std::fill_n(shade+y*width+x,step,index);
            }
        }
        for(int i=0;i<pixels;++i){
            Color c=table[shade[i]];
            const bool bright=mode==Music ? 7-(i/width)<bands[(i%width)/2] : bool(mask[i]);
            if(mode!=Music && bright)c={255,255,255};
            else if(!bright)c={uint8_t(c.r/5),uint8_t(c.g/5),uint8_t(c.b/5)};
            if(i==pixels-1 && icon)c=icon==1?Color{0,255,0}:Color{255,64,0};
            frame[i]={uint8_t(c.r*level/255),uint8_t(c.g*level/255),uint8_t(c.b*level/255)};
        }
        return true;
    }
};

struct LightSensor {
    enum Stage {Idle,Power,Measure,Read};
    Stage stage=Idle;
    uint32_t next=0,attempts=0,failures=0;
    uint16_t raw=0;
    uint8_t icon=0;
    // Bus writes return true on ACK; read must deliver exactly two bytes.
    template<class Bus> void poll(uint32_t now,Bus &bus,Journal &log){
        if(!due(now,next))return;
        if(stage==Idle){stage=Power;++attempts;}
        bool valid=false;
        switch(stage){
            case Power: valid=bus.write(1);break;
            case Measure: valid=bus.write(0x20);break;
            case Read: valid=bus.read(raw);break;
            default: break;
        }
        if(!valid){
            ++failures;
            log.record(uint8_t(stage),now);
            stage=Idle;next=now+2000;icon=2;return;
        }
        if(stage==Power){stage=Measure;next=now+1;}
        else if(stage==Measure){stage=Read;next=now+190;}
        else{stage=Idle;next=now+1000;icon=1;}
    }
};
}
