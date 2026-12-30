#pragma once
#include <cstdint>
#include <cstddef>
#include <cstring>

namespace panel {
inline constexpr const char *files[]={
    "bridge.html",
    "bridge.js",
    "center.html",
    "center.js.gz",
    "chroma.js.gz",
    "command-confirmation.js",
    "framebook.js.gz",
    "gear-layout.js",
    "gear.html",
    "gear.js.gz",
    "guide.js.gz",
    "ir.html",
    "ir.js.gz",
    "lab.html",
    "lab.js.gz",
    "lamp-sw.js",
    "lamp.svg",
    "lamp.webmanifest",
    "motion.js.gz",
    "pixel-games.js.gz",
    "pocket.html",
    "pocket.js.gz",
    "pro.html",
    "pro.js.gz",
    "qr.js.gz",
    "radio-cities.js.gz",
    "radio-directory.js.gz",
    "radio.css",
    "radio.html",
    "radio.js.gz",
    "signage.js.gz",
    "stage-editor.js.gz",
    "stage-font.js",
    "stage-fx.js.gz",
    "stage-media.js.gz",
    "stage-scenes.js.gz",
    "stage.html",
    "stage.js.gz",
    "ui-version.txt",
    "workshop.html",
    "workshop.js.gz",
};
constexpr size_t count=sizeof(files)/sizeof(files[0]);
struct Entry { uint32_t size=0, checksum=0; };
struct Index {
    uint32_t revision=0,slot=0;
    Entry entries[count]{};
};
// Detect incomplete transfers and readback errors, not a signature.
inline uint32_t check(uint32_t n,const uint8_t *data,size_t len){
    for(size_t i=0;i<len;++i)n=(n^data[i])*16777619u;
    return n;
}
inline int nibble(char c){
    return c>='0'&&c<='9'?c-'0':c>='a'&&c<='f'?c-'a'+10:-1;
}
template<class Storage> class Transfer {
    Storage &store;
    Index target{};
    uint32_t next=0,offset=0,budget=0;
    bool writing=false,waitingRestart=false;
public:
    explicit Transfer(Storage &s):store(s){}
    bool active()const{return target.slot && !waitingRestart;}
    void abort(){
        if(writing)store.close();
        target={};next=offset=budget=0;writing=false;
    }
    bool start(uint32_t current,uint32_t revision){
        if(waitingRestart||current>2||!revision)return false;
        abort();
        const unsigned dest=current==1?2:1;
        if(!store.prepare(dest))return false;
        target.slot=dest;target.revision=revision;
        return true;
    }
    // A legacy sender always follows OK with data. Reuse only on explicit
    // opt-in and verify from flash, never from a previous session's metadata.
    bool begin(uint32_t file,uint32_t size,uint32_t checksum,bool *reused=nullptr){
        if(reused)*reused=false;
        if(!active()||writing||file!=next||file>=count||!size||size>131072||
           size+budget>1024*1024)return false;
        target.entries[file]={size,checksum};
        if(reused&&store.valid(target,file)){
            *reused=true;
            budget+=size;
            ++next;
            return true;
        }
        if(!store.create(target.slot,file))return false;
        budget+=size;writing=true;offset=0;
        return true;
    }
    bool chunk(uint32_t file,uint32_t position,const char *encoded){
        if(!writing||file!=next||offset!=position||!encoded)return false;
        const size_t n=strlen(encoded);
        uint8_t data[128];
        if(!n||n%2||n>2*sizeof data||offset+n/2>target.entries[next].size)return false;
        for(size_t i=0;i<n;i+=2){
            int a=nibble(encoded[i]),b=nibble(encoded[i+1]);
            if(a<0||b<0)return false;
            data[i/2]=uint8_t((a<<4)|b);
        }
        if(!store.append(data,n/2)){abort();return false;}
        offset+=n/2;
        if(offset==target.entries[next].size){
            store.close();writing=false;
            if(!store.valid(target,next)){abort();return false;}
            ++next;
        }
        return true;
    }
    bool commit(){
        if(!active()||next!=count||writing||!store.select(target))return false;
        waitingRestart=true;
        return true;
    }
    bool reset(){
        if(waitingRestart||active()||!store.select(Index{}))return false;
        waitingRestart=true;return true;
    }
};
}
