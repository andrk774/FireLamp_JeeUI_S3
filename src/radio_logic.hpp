#pragma once
#include <algorithm>
#include <atomic>
#include <cmath>
#include <cstdint>
#include <cstring>

namespace radio_fw {
constexpr int capacity=12;
struct Options {
    int bclk=-1,lrck=-1,dout=-1;
    int volume=25,bass=0,mid=0,treble=0;
    bool light=false, alarm=false;
    int minute=420, alarmIndex=0;
    static bool pinAllowed(int n){
        return n==1||n==2||(n>=4&&n<=18)||n==21||(n>=38&&n<=42)||n==47;
    }
    bool enabled() const {return bclk>=0;}
    bool pinsValid() const {
        return (bclk==-1 && lrck==-1 && dout==-1) ||
           (pinAllowed(bclk)&&pinAllowed(lrck)&&pinAllowed(dout)&&bclk!=lrck&&lrck!=dout&&dout!=bclk);
    }
    bool valid(int count) const {
        return pinsValid() && volume>=0 && volume<=100 && bass>=-12 && bass<=12 &&
            mid>=-12 && mid<=12 && treble>=-12 && treble<=12 && minute>=0 && minute<1440 &&
            alarmIndex>=0 && alarmIndex<capacity &&
            (!alarm || (enabled() && alarmIndex<count));
    }
    uint32_t gpio() const {
        return unsigned(bclk+1)|(unsigned(lrck+1)<<8)|(unsigned(dout+1)<<16);
    }
    uint32_t mixer() const {
        return unsigned(volume)|(unsigned(bass+12)<<8)|(unsigned(mid+12)<<16)|
            (unsigned(treble+12)<<24)|(light?0x80000000u:0);
    }
};
struct Station {
    char name[49]{},url[321]{};
    bool favorite=false;
    char uuid[37]{};
};
struct Directory {
    Options cfg;
    int count=0;
    Station list[capacity];
    int locate(const char* url) const {
        for(int i=0;i<count;i++)if(!strcmp(list[i].url,url))return i;
        return -1;
    }
    int step(int i,int delta) const {
        if(!count)return -1;
        if(i<0||i>=count)return delta<0?count-1:0;
        return (i+delta+count)%count;
    }
    int remap(const Directory& old,int selected){
        int alarmPos=old.cfg.alarmIndex;
        const Station* alarm=alarmPos>=0&&alarmPos<old.count?&old.list[alarmPos]:nullptr;
        int n=alarm?locate(alarm->url):-1;
        // If a catalogue stream moved, the same station may have a new URL.
        // Never guess between conflicting entries or silently retune a live stream.
        if(n<0&&alarm&&alarm->uuid[0]){
            for(int i=0;i<count;i++)if(!strcmp(alarm->uuid,list[i].uuid)){
                if(n>=0){n=-1;break;}
                n=i;
            }
        }
        if(n<0)cfg.alarm=false;
        cfg.alarmIndex=std::max(0,n);
        return (selected<0||selected>=old.count)?-1:locate(old.list[selected].url);
    }
};
// Only Directory is persisted. The transient selection must still work when
// all twelve slots are full, or when the saved list is edited during playback.
struct Selection {
    int index=-1;
    Station preview;
    bool tuned=false;
    bool transient() const {return preview.url[0]!=0;}
    const Station* source(const Directory& d) const {
        if(index>=0&&index<d.count)return &d.list[index];
        return transient()?&preview:nullptr;
    }
    void clearPreview(){preview={};tuned=false;}
    void start(int saved,const Station* candidate=nullptr){
        index=saved;
        tuned=candidate!=nullptr;
        preview=(saved<0&&candidate)?*candidate:Station{};
    }
    // Compute the new mapping before writing NVS. Only apply it once saving
    // succeeds. An older client may not know the uuid field. Keep it only
    // for an exact URL match so a catalogue entry cannot become LAN-enabled.
    int remap(const Directory& old,Directory& next) const {
        int saved=next.remap(old,index);
        if(transient())saved=next.locate(preview.url);
        for(int i=0;i<next.count;i++){
            auto& item=next.list[i];
            if(item.uuid[0])continue;
            int previous=old.locate(item.url);
            if(previous>=0)memcpy(item.uuid,old.list[previous].uuid,sizeof(item.uuid));
            else if(transient()&&saved==i)memcpy(item.uuid,preview.uuid,sizeof(item.uuid));
        }
        return saved;
    }
    void commit(int saved){
        index=saved;
        if(index>=0)preview={};
    }
};
inline int parseTime(const char* value){
    if(!value || strlen(value)!=5 || value[2]!=':')return -1;
    for(int i:{0,1,3,4})if(value[i]<'0'||value[i]>'9')return -1;
    int h=(value[0]-'0')*10+value[1]-'0',m=(value[3]-'0')*10+value[4]-'0';
    return h>23||m>59?-1:60*h+m;
}
inline bool alarmDue(const Options& cfg,int day,int minute,int last){
    return cfg.alarm&&day>last&&day>=2024000&&cfg.minute==minute;
}
enum class Codec {none,mp3,aac};
struct Header { Codec type=Codec::none; unsigned bytes=0; };
// Minimum 7 bytes available. One MPEG Layer III or ADTS access unit per decode.
inline Header header(const uint8_t* p){
    if(p[0]!=255 || (p[1]&0xe0)!=0xe0)return {};
    if((p[1]&0xf6)==0xf0){
        const unsigned n=((p[3]&3u)<<11)|(p[4]<<3)|(p[5]>>5);
        if(((p[2]>>2)&15)>12 || n<((p[1]&1)?8u:10u))return {};
        return {Codec::aac,n};
    }
    const unsigned ver=(p[1]>>3)&3,rate=(p[2]>>2)&3,br=p[2]>>4;
    if((p[1]&6)!=2||ver==1||rate==3||br==15||br==0)return {};
    constexpr unsigned hz[]={44100,48000,32000};
    constexpr unsigned rates[2][15]={{0,8,16,24,32,40,48,56,64,80,96,112,128,144,160},
        {0,32,40,48,56,64,80,96,112,128,160,192,224,256,320}};
    const unsigned sample=hz[rate]>>(ver==3?0:ver==2?1:2);
    return {Codec::mp3,(ver==3?144000u:72000u)*rates[ver==3][br]/sample+((p[2]>>1)&1)};
}
// Split at 220 Hz and 3.2 kHz. At 0 dB, all three bands reconstruct the input.
struct Mixer {
    float low=0,lp=0,loudness[3]{},gain[3]{};
    float alpha=0,beta=0;
    unsigned sampleRate=0;
    uint32_t last=~0u;
    void setup(unsigned rate,uint32_t config){
        if(sampleRate!=rate){
            sampleRate=rate;
            low=lp=0;
            alpha=1.f-expf(-6.2831853f*220/rate);
            beta=1.f-expf(-6.2831853f*3200/rate);
        }
        if(last==config)return;
        float vol=(config&255)/100.f;
        for(int i=0;i<3;i++){
            int db=int((config>>(8*(i+1)))&31)-12;
            gain[i]=vol*vol*powf(10.f,db/20.f);
        }
        last=config;
    }
    // A single MAX98357A can be strapped for L, R or the average. Mirror mono
    // after mixing the original channels so neither side of the source is lost.
    uint32_t process(int16_t* pcm,size_t samples,int channels){
        float peak[3]{};
        for(size_t i=samples;i--;){
            if(channels==1)pcm[2*i]=pcm[2*i+1]=pcm[i];
        }
        for(size_t i=0;i<samples;i++){
            float x=(int(pcm[2*i])+int(pcm[2*i+1]))*.5f;
            low+=alpha*(x-low);lp+=beta*(x-lp);
            float levels[]={low,lp-low,x-lp}, out=0;
            for(int j=0;j<3;j++){
                peak[j]=std::max(peak[j],fabsf(levels[j]));
                out+=levels[j]*gain[j];
            }
            pcm[2*i]=pcm[2*i+1]=int16_t(std::clamp(out,-32768.f,32767.f));
        }
        uint32_t meter=0x01000000;
        for(int j=0;j<3;j++){
            loudness[j]=std::max(peak[j],loudness[j]*.86f);
            meter|=uint32_t(std::min(255.f,sqrtf(loudness[j])*1.7f))<<(8*j);
        }
        return (last>>31)&&(last&255)?meter:0;
    }
};
// Exactly one producer and one consumer. The backing buffer lives in PSRAM.
struct AudioFifo {
    static constexpr uint32_t length=65536;
    uint8_t* mem=nullptr;
    std::atomic<uint32_t> received{0},played{0};
    uint32_t available() const {return received.load()-played.load();}
    uint32_t writable() const {return std::min(length-available(),length-received.load()%length);}
    uint8_t* next(){return mem+(received.load()%length);}
    uint32_t take(uint8_t* dst,uint32_t size){
        auto pos=played.load()%length;
        auto n=std::min({available(),length-pos,size});
        if(n){memcpy(dst,mem+pos,n);played+=n;}
        return n;
    }
};
}
