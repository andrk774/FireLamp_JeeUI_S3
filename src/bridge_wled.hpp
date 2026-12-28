#pragma once
// Included after the HTTP helpers and the Studio renderer in http_api.cpp.
#include "bridge_fade.hpp"
#include <Preferences.h>

namespace wledPro {
static bridge::Fade fade;
static std::mutex writer;
static std::atomic<uint32_t> revision{0};
static std::atomic<int> preset{-1};
static uint32_t savedAt{};
static void tick(){
  std::unique_lock<std::mutex> lock(writer,std::try_to_lock);
  if(lock.owns_lock() && fade.next(millis()))post_cmd(evt::lamp_t::brightness,fade.sent);
}
static bool splitState(JsonObject o){
  std::lock_guard<std::mutex> lock(studio::imageMutex);
  if(!studio::painted||!studio::segmented||studio::show.mode)return false;
  for(unsigned i=0;i<2;i++){
    auto item=o["seg"].add<JsonObject>();
    auto &zone=studio::zones[i];
    item["id"]=i;item["fx"]=zone.mode;item["sx"]=bridge::rescale(zone.speed-1,7,255);
    auto color=item["col"].add<JsonArray>();
    for(auto b:zone.rgb)color.add(b);
  }
  return true;
}
static bool split(JsonArrayConst list){
  auto canvas=display.getCanvas();
  if(!canvas||canvas->w()<2||list.size()!=2)return false;
  studio::Zone zones[2];
  unsigned used=0;
  for(auto item:list){
    if(!item["id"].is<unsigned>() || item["id"].as<unsigned>()>1)return false;
    unsigned i=item["id"].as<unsigned>();
    if(used&(1u<<i))return false;
    used|=1u<<i;
    auto rgb=item["col"][0].as<JsonArrayConst>();
    if(rgb.size()!=3||!item["pal"].isNull())return false;
    for(unsigned j=0;j<3;++j){
      if(!rgb[j].is<uint8_t>())return false;
      zones[i].rgb[j]=rgb[j].as<uint8_t>();
    }
    if(!item["fx"].isNull()&&(!item["fx"].is<unsigned>()||item["fx"].as<unsigned>()>2))return false;
    if(!item["sx"].isNull()&&!item["sx"].is<uint8_t>())return false;
    zones[i].mode=item["fx"]|0;
    zones[i].speed=1+bridge::rescale(item["sx"]|0,255,7);
  }
  std::lock_guard<std::mutex> schedule(studio::scheduleMutex);
  std::lock_guard<std::mutex> image(studio::imageMutex);
  studio::count=studio::indexNext=0;studio::rising=studio::live=false;
  studio::show.mode=0;std::copy_n(zones,2,studio::zones);
  studio::segmented=true;studio::painted=true;
  return true;
}
// Save an already applied snapshot. Never persist a pending transition or
// a pending request as if it had been committed by the lamp loop.
static int slot(unsigned number,bool save,JsonDocument &state){
  if(!number||number>8)return 400;
  char key[]="slot0";
  key[4]=char('0'+number);
  Preferences storage;
  if(save){
    if(fade.duration || (savedAt && millis()-savedAt<3000))return 409;
    if(!storage.begin("fl-wled",false))return 503;
    state["on"]=myLamp.getPwr();
    state["bri"]=brt_to255(myLamp.getBrightness());
    if(!splitState(state.as<JsonObject>())){
      auto id=unsigned(myLamp.effwrkr.getCurrentEffectNumber());
      if(!bridge::visible(id)||studio::painted)return 409;
      state["native"]=id;
    }
    String body;
    serializeJson(state,body);
    if(state.overflowed()||!body.length())return 503;
    if(body!=storage.getString(key,"")&&storage.putString(key,body)!=body.length())return 503;
    savedAt=millis();
  }else{
    if(!storage.begin("fl-wled",true))return 404;
    auto body=storage.getString(key,"");
    if(!body.length())return 404;
    if(deserializeJson(state,body)||!state["on"].is<bool>()||!state["bri"].is<uint8_t>())return 409;
    if(state["native"].is<unsigned>()){
      if(!bridge::visible(state["native"].as<int>()))return 409;
      auto id=effect_to_wled_idx(static_cast<effect_t>(state["native"].as<unsigned>()));
      state["seg"][0]["fx"]=id;
    }else if(state["seg"].size()!=2)return 409;
  }
  return 0;
}
}
