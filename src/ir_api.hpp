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
    if(!h||!*h||strlen(h)>12||strspn(h,"0123456789ABCDEFabcdef")!=strlen(h))return false;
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
    d["online"]=online;d["seq"]=serial;d["protocol"]=unsigned(latest.type);
    d["hex"]=String(hexCode(latest.value,buf));d["version"]=version;
    d["armed"]=learning(millis());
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
  if(d.overflowed())return r->send(503);
  auto out=r->beginResponseStream("application/json");
  out->addHeader("Cache-Control","no-store");serializeJson(d,*out);r->send(out);
}
inline void writeProfiles(AsyncWebServerRequest *r,JsonVariant &data){
  if(gear::childLocked)return r->send(423);
  std::lock_guard<std::mutex> lock(guard);
  if(data["learn"].is<bool>()){
    if(!online)return r->send(409);
    if(learning(millis())&&data["learn"].as<bool>())return r->send(409);
    armed=data["learn"].as<bool>();armedAt=millis();
  }else{
    if(!data["version"].is<uint32_t>()||data["version"].as<uint32_t>()!=version)return r->send(409);
    auto next=std::make_unique<Profiles>();
    if(!parse(data,*next))return r->send(422);
    Preferences prefs;
    if(!prefs.begin("fl-ir")||prefs.putBytes("profiles",next.get(),sizeof(Profiles))!=sizeof(Profiles))return r->send(507);
    profiles=*next;version++;armed=false;
  }
  r->send(200,"application/json",String("{\"seq\":")+learnedSeq+",\"version\":"+version+"}");
}
inline void setupApi(){
  Preferences prefs;
  if(prefs.begin("fl-ir",true)&&prefs.getBytesLength("profiles")==sizeof(Profiles))
    prefs.getBytes("profiles",&profiles,sizeof(Profiles));
  static AsyncCallbackJsonWebHandler handler("/api/ir",writeProfiles);
  handler.setMethod(HTTP_POST);handler.setMaxContentLength(8192);
  embui.server.addHandler(&handler);
  embui.server.on("/api/ir",HTTP_GET,readProfiles);
}
}
