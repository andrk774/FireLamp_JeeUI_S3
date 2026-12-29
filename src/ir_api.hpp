#pragma once
#include "ir_profiles.hpp"
#include "modules/irremote/irremote.hpp"
#include <Preferences.h>
#include <AsyncJson.h>

namespace handset {
inline const char *hexCode(uint64_t v,char *buf){
  snprintf(buf,13,"%08llX",(unsigned long long)v);
  return buf;
}
inline bool parse(JsonVariantConst data,Profiles &out){
  if(!data["layout"].is<JsonArrayConst>()||data["layout"].size()!=3||
     !data["keys"].is<JsonArrayConst>()||data["keys"].size()>132)return false;
  if(!data["enabled"].isNull()){
    if(!data["enabled"].is<uint16_t>()||data["enabled"].as<unsigned>()>allProtocols)return false;
    out.enabled=data["enabled"];
  }
  if(!data["knownOnly"].isNull()){
    if(!data["knownOnly"].is<bool>())return false;
    out.knownOnly=data["knownOnly"];
  }
  for(unsigned i=0;i<3;i++){
    int n=data["layout"][i]|0;
    if(n!=17&&n!=24&&n!=44)return false;
    out.layout[i]=n;
  }
  for(JsonArrayConst row:data["keys"].as<JsonArrayConst>()){
    if(row.size()!=12||!row[0].is<unsigned>()||!row[1].is<unsigned>())return false;
    unsigned i=row[0],p=row[1];
    if(i>=132||i%44>=out.layout[i/44]||!p||p>RC6||out.keys[i].type)return false;
    const char *h=row[2];
    if(!h||!*h||row[2].as<JsonString>().size()!=strlen(h)||strlen(h)>12||strspn(h,"0123456789ABCDEFabcdef")!=strlen(h))return false;
    uint64_t v=strtoull(h,nullptr,16);
    for(auto &old:out.keys)if(old.matches({Protocol(p),v}))return false;
    Slot &s=out.keys[i];s.type=p;
    for(auto &b:s.value){b=v&255;v>>=8;}
    for(unsigned j=0;j<9;j++){
      if(!row[3+j].is<uint8_t>()||row[3+j].as<unsigned>()>=unsigned(IRRemote::action_t::count))return false;
      s.gesture[j/3].step[j%3]=row[3+j];
      if(j%3&&s.gesture[j/3].step[j%3]&&!s.gesture[j/3].step[j%3-1])return false;
    }
  }
  return true;
}
inline void readProfiles(AsyncWebServerRequest *r){
  if(gear::childLocked)return r->send(423);
  JsonDocument d;
  {
    std::lock_guard<std::mutex> lock(guard);
    char buf[13];
    d["filtered"]=filtered;d["storageError"]=storageError;
    d["format"]=legacyStorage?1:2;
    d["enabled"]=profiles.enabled;d["knownOnly"]=profiles.knownOnly;
    d["online"]=online;d["seq"]=serial;d["protocol"]=unsigned(latest.type);
    d["hex"]=String(hexCode(latest.value,buf));d["version"]=version;
    d["armed"]=learning(millis());
    d["session"]=session;d["learnedSession"]=learnedSession;
    d["presses"]=presses;d["heldMs"]=heldMs;d["intervalMs"]=intervalMs;
    d["stuck"]=online&&stuck.load();d["shortPulses"]=shortPulses.load();d["ms"]=millis();
    d["dropped"]=dropped.load();d["rejected"]=rejected;
    if(latest.type==NEC){
      uint16_t addr=latest.value;
      bool extended=uint8_t(addr)!=uint8_t(~(addr>>8));
      d["extended"]=extended;d["address"]=extended?addr:uint8_t(addr);
      d["command"]=uint8_t(latest.value>>16);
    }
    if(r->hasParam("live")){
      auto events=d["events"].to<JsonArray>();
      for(unsigned i=presses>8?presses-8:0;i<presses;++i){
        const auto &e=recent[i%8];
        auto row=events.add<JsonArray>();
        row.add(i+1); row.add(unsigned(e.frame.type));
        row.add(String(hexCode(e.frame.value,buf))); row.add(e.at);
      }
    }
    if(r->hasParam("trace")){
      auto times=d["us"].to<JsonArray>();
      for(unsigned i=0;i<trace.n;++i)times.add(trace.t[i]);
    }
    d["learnedSeq"]=learnedSeq;
    d["learnedType"]=unsigned(learned.type);
    d["learnedHex"]=String(hexCode(learned.value,buf));
    if(!r->hasParam("live")){
      for(auto n:profiles.layout)d["layout"].add(n);
      auto keys=d["keys"].to<JsonArray>();
      for(unsigned i=0;i<132;i++){
        auto &s=profiles.keys[i];if(!s.type)continue;
        auto row=keys.add<JsonArray>();row.add(i);row.add(s.type);row.add(String(hexCode(s.number(),buf)));
        for(auto &g:s.gesture)for(auto a:g.step)row.add(a);
      }
    }
  }
  if(!r->hasParam("live")){
    std::lock_guard<std::mutex> lock(gear::stateMutex);
    auto legacy=d["legacy"].to<JsonArray>();
    for(unsigned i=0;i<gear::keyCount;++i){
      auto row=legacy.add<JsonArray>();
      row.add(gear::keys[i].code);row.add(gear::keys[i].label);
    }
  }
  if(d.overflowed())return r->send(503);
  auto out=r->beginResponseStream("application/json");
  out->addHeader("Cache-Control","no-store");serializeJson(d,*out);r->send(out);
}
inline void writeProfiles(AsyncWebServerRequest *r,JsonVariant &data){
  if(gear::childLocked)return r->send(423);
  std::lock_guard<std::mutex> lock(guard);
  if(data["learn"].is<bool>()){
    if(!online)return r->send(409);
    if(data["learn"].as<bool>()){
      if(!startLearning(millis()))return r->send(409);
    }else if(!data["session"].is<uint32_t>()||!cancelLearning(data["session"].as<uint32_t>()))return r->send(409);
  }else{
    if(learning(millis()))return r->send(409);
    if(!data["version"].is<uint32_t>()||data["version"].as<uint32_t>()!=version)return r->send(409);
    auto next=std::make_unique<Profiles>();
    if(!parse(data,*next))return r->send(422);
    // Older clients must not silently remove filters when saving a layout.
    if(data["enabled"].isNull())next->enabled=profiles.enabled;
    if(data["knownOnly"].isNull())next->knownOnly=profiles.knownOnly;
    if(legacyStorage||storageError||next->knownOnly!=profiles.knownOnly||next->enabled!=profiles.enabled||
       memcmp(next->keys,profiles.keys,sizeof(profiles.keys))||memcmp(next->layout,profiles.layout,3)){
      auto encoded=std::make_unique<StoredIR>();encoded->encode(*next);
      Preferences prefs;
      if(!prefs.begin("fl-ir")||prefs.putBytes("profiles",encoded->data,StoredIR::length)!=StoredIR::length)return r->send(507);
      profiles=*next;version++;armed=false;legacyStorage=storageError=false;
    }
  }
  r->send(200,"application/json",String("{\"seq\":")+learnedSeq+",\"session\":"+session+",\"version\":"+version+"}");
}
inline void setupApi(){
  session=esp_random();version=esp_random(); // invalidate edits from before a restart
  Preferences prefs;
  if(prefs.begin("fl-ir",true)){
    size_t bytes=prefs.getBytesLength("profiles");
    if(bytes){
      auto blob=std::make_unique<StoredIR>();
      auto saved=std::make_unique<Profiles>();
      storageError=bytes>StoredIR::length||prefs.getBytes("profiles",blob->data,bytes)!=bytes||
        !blob->decode(bytes,*saved,unsigned(IRRemote::action_t::count));
      if(!storageError){
        profiles=*saved;
        legacyStorage=bytes==StoredIR::legacy; // rewrite only on explicit save
      }else profiles.enabled=0;
    }
  }
  auto handler=std::make_unique<AsyncCallbackJsonWebHandler>("/api/ir",writeProfiles);
  handler->setMethod(HTTP_POST);handler->setMaxContentLength(8192);
  embui.server.addHandler(handler.release());
  embui.server.on("/api/ir",HTTP_GET,readProfiles);
}
}
