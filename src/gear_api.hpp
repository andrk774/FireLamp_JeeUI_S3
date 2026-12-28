#pragma once
#include "gear_telemetry.hpp"
#include "gear_map.hpp"
#include "gear_lines.hpp"
#include "plus_audio.hpp"
#include "audio.hpp"
#include <AsyncJson.h>
#include <Preferences.h>

namespace gear {
static std::unique_ptr<AsyncCallbackJsonWebHandler> settingsHandler;
struct SavedSettings {
  uint32_t version=1;
  int values[count]{};
  bool valid()const{
    if(version!=1)return false;
    for(unsigned i=0;i<count;++i)
      if(values[i]<options[i].minimum||values[i]>options[i].maximum)return false;
    return !values[thermal]||values[thermal]>=25;
  }
  void apply()const{
    for(unsigned i=0;i<count;++i)cfg.value[i]=values[i];
    refresh=true;
  }
};
static void restore(){
  Preferences prefs;
  SavedSettings stored;
  if(!prefs.begin("fl-gear",true))return;
  for(unsigned i=0;i<count;++i)stored.values[i]=options[i].initial;
  const size_t n=prefs.getBytes("settings",&stored,sizeof(stored));
  // Keep the original 19-option profile valid when loading pre-upgrade NVS.
  if((n==sizeof(stored)||n==sizeof(uint32_t)+noticeLimit*sizeof(int)) && stored.valid())stored.apply();
}
static void command(AsyncWebServerRequest *r,JsonVariant &json){
  auto error=[&](){r->send(422,"text/plain","Invalid gear command");};
  if(!json.is<JsonObject>())return error();
  if(childLocked.load())return r->send(423);
  if(json["lock"].is<bool>() && json["lock"].as<bool>()){
    childLocked=true;repeatAt=0;pattern=0;refresh=true;
  }else if(json["trace"].is<bool>() && json["trace"].as<bool>()){
    if(buttonPin.load()<0)return r->send(409);
    traceRequested=true;
  }else if(json["scan"].is<bool>() && json["scan"].as<bool>()){
    scanRequested=true;
  }else if(json["lines"].is<JsonArray>()){
    auto c=display.getCanvas();
    if(!c||display.get_engine_type()!=engine_t::ws2812)return r->send(409);
    Feeds plan;
    JsonArray inputLines=json["lines"].as<JsonArray>();
    for(JsonVariant item:inputLines){
      if(plan.used==8 || !item["n"].is<uint16_t>() || !item["ma"].is<uint16_t>()
        || !item["r"].is<uint8_t>() || !item["g"].is<uint8_t>() || !item["b"].is<uint8_t>())return error();
      plan.list[plan.used++]={item["n"].as<uint16_t>(),item["ma"].as<uint16_t>(),
        item["r"].as<uint8_t>(),item["g"].as<uint8_t>(),item["b"].as<uint8_t>()};
    }
    if(!plan.valid(c->w()*c->h()))return error();
    std::lock_guard<std::mutex> lock(routeMutex);
    feeds=plan;refresh=true;
  }else if(json["map"].is<const char*>()){
    auto encoded=json["map"].as<JsonString>();
    Map next;
    if(encoded.size()){
      auto c=display.getCanvas();
      if(!c||display.get_engine_type()!=engine_t::ws2812)return r->send(409);
      if(!json["w"].is<unsigned>() || !json["h"].is<unsigned>() ||
        c->w()!=json["w"].as<unsigned>()||c->h()!=json["h"].as<unsigned>()||
        !next.decode(c->w(),c->h(),encoded.c_str(),encoded.size()))return error();
    }
    std::lock_guard<std::mutex> lock(routeMutex);
    routing=std::move(next);refresh=true;
  }else if(json["test"].is<unsigned>()){
    unsigned mode=json["test"];
    if(mode>7)return error();
    if(mode==7&&display.get_engine_type()!=engine_t::ws2812)return r->send(409);
    if(mode==6 && display.get_engine_type()==engine_t::hub75 && (!panelFull||!panelCap))return r->send(409);
    unsigned cap=16;
    if(!json["level"].isNull()){
      if(!json["level"].is<unsigned>())return error();
      cap=json["level"].as<unsigned>();
      if(cap<1||cap>16)return error();
    }
    if(mode && (!myLamp.getPwr()||!display.getCanvas()))return r->send(409);
    testLevel=cap;testStarted=millis();
    until=millis()+(mode==6?3000:mode==1?30000:12000);
    pattern=mode;refresh=true;
  }else{
    SavedSettings plan;
    if(!json["save"].is<bool>())return error();
    for(unsigned i=0;i<count;++i){
      auto item=json[options[i].key];
      if(i>=noticeLimit && item.isNull()){plan.values[i]=cfg.value[i].load();continue;}
      if(!item.is<int>())return error();
      plan.values[i]=item.as<int>();
    }
    if(!plan.valid())return error();
    if(json["save"].as<bool>()){
      Preferences prefs;
      if(!prefs.begin("fl-gear",false) || prefs.putBytes("settings",&plan,sizeof(plan))!=sizeof(plan))
        return r->send(503);
    }
#ifdef ARDUINO
    if(!plan.values[weatherCache] && cfg[weatherCache] && json["save"].as<bool>()){
      Preferences p;
      if(p.begin("fl-gear",false))p.remove("weather");
    }
#endif
    plan.apply();
  }
  r->send(200,"application/json","{\"ok\":true}");
}
static void status(AsyncWebServerRequest *r){
  const uint32_t now=millis();
  JsonDocument d;
  d["uptime"]=now;
  d["encoderStep"]=encoderStep.load();d["encoderMode"]=encoderMode.load();
  d["encoderMs"]=encoderMs.load();d["clickMs"]=clickMs.load();
  if(!r->hasParam("input")){
    for(unsigned i=0;i<count;++i)d[options[i].key]=cfg.value[i].load();
    d["locked"]=childLocked.load();d["fullMa"]=panelFull.load();d["capMa"]=panelCap.load();d["scanBusy"]=scanRequested.load();
    d["clockHz"]=clockHz.load();d["micRunning"]=micRunning.load();
    d["testLevel"]=testLevel.load();
    const auto repeat=repeatAt.load();
    if(repeat&&int32_t(repeat-now)>0)d["snoozeSec"]=(repeat-now)/1000;
    d["requested"]=requested.load();d["out"]=output.load();d["limitedMs"]=limitedMs.load();
    d["limited"]=display.currentLimited();
    d["drawFps"]=drawFPS.load();d["showUs"]=showUs.load();d["test"]=pattern.load();
    d["dma"]=dma.load();d["depth"]=depth.load();
    d["dmaFree"]=heap_caps_get_free_size(MALLOC_CAP_DMA);
    d["dmaBlock"]=heap_caps_get_largest_free_block(MALLOC_CAP_DMA);
    if(auto c=display.getCanvas()){d["w"]=c->w();d["h"]=c->h();}
    d["hub"]=display.get_engine_type()==engine_t::hub75;
    {
      std::lock_guard<std::mutex> mapLock(routeMutex);
      d["mapped"]=routing.indices!=nullptr;
      d["feedLimited"]=feedLimited.load();
      auto lines=d["lines"].to<JsonArray>();
      for(unsigned i=0;i<feeds.used;++i){
        const auto &line=feeds.list[i];auto row=lines.add<JsonObject>();
        row["n"]=line.length;row["ma"]=line.limit;row["r"]=line.r;row["g"]=line.g;row["b"]=line.b;
      }
    }
    if(estimateMa.load())d["estimateMa"]=estimateMa.load();
#ifdef LAMP_FEATURE_MIC
    bool live=audio::active();d["mic"]=live;
    d["samples"]=plus50::windowSamples.load();
    if(live){
      auto levels=audio::get();
      d["bpm"]=plus50::tempo.load();d["confidence"]=plus50::confidence.load();
      d["clipped"]=levels.clipped;d["missed"]=levels.missed;
      auto bars=d["bands"].to<JsonArray>(),maxima=d["maxima"].to<JsonArray>();
      for(unsigned i=0;i<16;++i){bars.add(levels.bands[i]);maxima.add(plus50::peaks[i].load());}
    }
#endif
    std::lock_guard<std::mutex> lock(stateMutex);
    d["db"]=dbActive.load();d["buttonPin"]=buttonPin.load();
    if(traceAt){
      d["traceMs"]=traceAt;
      auto edges=d["edges"].to<JsonArray>();
      for(unsigned i=0;i<rawCount;++i)edges.add(rawEdges[i]);
    }
    if(bus.scanAt){
      d["scanMs"]=bus.scanAt;
      auto addresses=d["addresses"].to<JsonArray>();
      for(unsigned i=8;i<=119;++i)if(bus.found[i>>3]&(1u<<(i&7)))addresses.add(i);
    }
    if(bus.deltas){
      auto diffs=d["diffMa"].to<JsonArray>();
      for(unsigned i=0;i<std::min(bus.deltas,32u);++i)diffs.add(bus.delta[(bus.deltas-1-i)%32]);
    }
    if(bus.cabinet.seen&&!bus.cabinet.failures){
      d["caseC"]=bus.cabinetC;d["caseAge"]=(now-bus.cabinet.last)/1000;
    }
    if(captured.ms){
      auto snap=d["snapshot"].to<JsonObject>();
      snap["at"]=captured.ms;snap["out"]=captured.actual;snap["requested"]=captured.wanted;
      snap["drawFps"]=captured.fps;snap["showUs"]=captured.show;snap["estimateMa"]=captured.ma;
      snap["limitedMs"]=captured.limited;snap["cpuC"]=captured.cpu;
      if(captured.valid&2)snap["amps"]=captured.amps;
    }
    if(forecastAt){
      d["cached"]=weatherCached;d["frostWarning"]=frostWarning;
      d["weather"]=forecast;d["weatherAge"]=(now-forecastAt)/1000;
      d["weatherError"]=weatherError;d["outside"]=outside;
    }
    if(pressure.count){
      d["pressure"]=pressure.latest();d["pressureAge"]=uint32_t(now-pressure.last)/1000;
      if(pressure.count>=3)d["pressureDelta"]=pressure.delta();
    }
    d["cpuC"]=bus.die;d["active"]=bus.active;d["valid"]=bus.valid;
    auto ages=d["ages"].to<JsonArray>();
    for(const auto &s:bus.devices){
      if(s.seen)ages.add(uint32_t(now-s.last)/1000);else ages.add(-1);
    }
    if(bus.valid&1)d["lux"]=bus.lux;
    d["wh"]=bus.energy.dailyWh;
    if(bus.valid&2){d["watts"]=bus.watts;d["amps"]=bus.amps;}
    if(bus.valid&8){
      d["temp"]=bus.temp;d["rh"]=bus.rh;d["co2"]=bus.co2;
      if(bus.rh>0)d["dew"]=dew(bus.temp,bus.rh);
      d["humid"]=bus.humid;
    }
    if(lastRemote){
      d["ir"]=lastRemote;d["action"]=action;d["phase"]=unsigned(phase);
      d["irAge"]=(now-remoteTime)/1000;
    }
    auto bindings=d["bindings"].to<JsonArray>();
    for(unsigned i=0;i<keyCount;++i){
      auto row=bindings.add<JsonObject>();row["code"]=keys[i].code;row["action"]=keys[i].label;
    }
    auto history=d["events"].to<JsonArray>();
    for(unsigned i=0;i<std::min<unsigned>(nextEvent,16);++i){
      uint32_t e=events[(nextEvent-1-i)%16];
      unsigned age=(now-(e>>8))&0xffffff;
      if(age<60000){auto entry=history.add<JsonArray>();entry.add(age);entry.add(e&255);}
    }
  }
  if(d.overflowed())return r->send(503);
  auto out=r->beginResponseStream("application/json");
  out->addHeader("Cache-Control","no-store");
  serializeJson(d,*out);r->send(out);
}
static void registerApi(){
  settingsHandler=std::make_unique<AsyncCallbackJsonWebHandler>("/api/gear",command);
  settingsHandler->setMethod(HTTP_POST);
  settingsHandler->setMaxContentLength(mapLimit*4+128);
  embui.server.addHandler(settingsHandler.get());
  embui.server.on("/api/gear",HTTP_GET,status);
}
}
