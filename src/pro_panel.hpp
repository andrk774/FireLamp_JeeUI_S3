#pragma once
#include "panel_transfer.hpp"
#include "settings_journal.hpp"
#include "repair_page.hpp"
#include <LittleFS.h>
#include <Preferences.h>
#include <atomic>

// Selection changes only on the next boot. The web server never reads the slot being written.
namespace panel {
inline std::atomic<unsigned> selected{0};
inline const char *folder(unsigned slot){return slot==1?"/panelA":"/panelB";}
inline String path(unsigned slot,unsigned i){return String(folder(slot))+"/"+files[i];}
struct Storage {
    File output;
    lamp_storage::Journal<Index> journal;
    bool prepare(unsigned slot){
        return LittleFS.totalBytes()>=6*1024*1024 &&
            (LittleFS.exists(folder(slot))||LittleFS.mkdir(folder(slot)));
    }
    bool create(unsigned slot,unsigned i){
        if(LittleFS.usedBytes()+196608>LittleFS.totalBytes())return false;
        output=LittleFS.open(path(slot,i),"w");
        return bool(output);
    }
    bool append(const uint8_t *bytes,size_t size){return output.write(bytes,size)==size;}
    void close(){output.close();}
    bool valid(const Index &index,unsigned i){
        const auto &entry=index.entries[i];
        const auto filename=path(index.slot,i);
        if(!LittleFS.exists(filename))return false;
        auto input=LittleFS.open(filename,"r");
        if(!entry.size||entry.size>131072||!input||input.size()!=entry.size)return false;
        uint8_t bytes[512];
        uint32_t hash=2166136261u;
        size_t remaining=entry.size;
        while(remaining){
            size_t n=input.read(bytes,remaining<sizeof bytes?remaining:sizeof bytes);
            if(!n||n>remaining)return false;
            if(remaining==entry.size){
                if(!strcmp(files[i],"ui-version.txt")){
                    const String expected=String(index.revision)+"\n";
                    if(n!=expected.length()||memcmp(bytes,expected.c_str(),n))return false;
                }
                if(strstr(files[i],".gz")&&(n<2||bytes[0]!=31||bytes[1]!=139))return false;
            }
            hash=check(hash,bytes,n);
            remaining-=n;
        }
        return hash==entry.checksum;
    }
    bool select(const Index &index){
        Preferences p;
        return p.begin("fl-panel",false)&&journal.save(p,index);
    }
};
inline Storage disk;
inline Transfer<Storage> transfer(disk);
inline void load(){
    Preferences p;
    Index index;
    if(!p.begin("fl-panel",true))return;
    auto valid=[](const Index &candidate){
        if(!candidate.slot)return candidate.revision==0; // explicit root selection
        if(candidate.slot>2||candidate.revision!=health::uiVersion)return false;
        for(unsigned i=0;i<count;++i){
            if(!disk.valid(candidate,i))return false;
            delay(1);
        }
        return true;
    };
    // Existing installations have only "active". Leave that record intact.
    if(!disk.journal.load(p,index,valid) &&
       (p.getBytesLength("active")!=sizeof index ||
        p.getBytes("active",&index,sizeof index)!=sizeof index || !valid(index)))return;
    if(!index.slot)return;
    health::installedUi=index.revision;
    selected=index.slot;
}

class Pages final:public AsyncWebHandler {
    static int lookup(const String &url){
        if(url.length()<2||url[0]!='/')return -1;
        for(unsigned i=0;i<count;++i){
            const size_t n=strlen(files[i])-(strstr(files[i],".gz")?3:0);
            if(n+1==url.length()&&!memcmp(files[i],url.c_str()+1,n))return int(i);
        }
        return -1;
    }
    bool canHandle(AsyncWebServerRequest *r)const override{
        return r->method()==HTTP_GET && selected.load() && lookup(r->url())>=0;
    }
    void handleRequest(AsyncWebServerRequest *r)override{
        const int i=lookup(r->url());
        if(i<0)return r->send(404);
        File content=LittleFS.open(path(selected.load(),unsigned(i)),"r");
        if(!content)return r->send(404);
        auto *reply=r->beginResponse(content,r->url(),"");
        if(!reply)return r->send(404);
        reply->addHeader("Cache-Control","no-store");
        r->send(reply);
    }
};
inline void routes(){
    embui.server.on("/repair",HTTP_GET,[](AsyncWebServerRequest *r){
        auto *res=r->beginResponse(200,"text/html; charset=utf-8",repairPage);
        res->addHeader("Cache-Control","no-store");
        res->addHeader("X-Frame-Options","DENY");
        r->send(res);
    });
    embui.server.addHandler(new Pages);
}
inline owner::Presence confirm;
inline uint32_t lastActivity=0;
inline void tick(){
    if(transfer.active() && (gear::childLocked.load() || millis()-lastActivity>30000))transfer.abort();
}
inline bool command(const char *op,JsonObjectConst o,bool &reused){
    if(gear::childLocked.load()||health::recovery.load())return false;
    lastActivity=millis();
    if(!strcmp(op,"ui-arm")){
        transfer.abort();
        confirm.arm(millis());return true;
    }
    if(!strcmp(op,"ui-start")||!strcmp(op,"ui-root")){
        if(!confirm.consume(millis(),gear::clickMs.load()))return false;
        return !strcmp(op,"ui-root")?transfer.reset():transfer.start(selected.load(),health::uiVersion);
    }
    if(!strcmp(op,"ui-commit"))return transfer.commit();
    if(!o["i"].is<uint32_t>())return false;
    unsigned i=o["i"].as<uint32_t>();
    if(!strcmp(op,"ui-file")&&o["size"].is<uint32_t>()&&o["hash"].is<uint32_t>())
        return transfer.begin(i,o["size"],o["hash"],(o["reuse"]|false)?&reused:nullptr);
    if(!strcmp(op,"ui-data")&&o["at"].is<uint32_t>())
        return transfer.chunk(i,o["at"],o["data"]|"");
    return false;
}
}
