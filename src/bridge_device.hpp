#pragma once
#include "bridge_logic.hpp"
#include "display.hpp"
#include <atomic>

namespace bridge {
inline uint32_t catalog(){
  uint32_t h=2166136261u;
  for(const auto &e:myLamp.effwrkr.getEffectsList()){
    if(e.flags.hidden || e.eid==effect_t::empty)continue;
    h=mix(mix(h,e2int(e.eid)),e.flags.favorite?1:0);
    for(auto p=e.getLbl();p&&*p;++p) h=mix(h,uint8_t(*p));
  }
  return h;
}
#ifdef FIRELAMP_PRO
// Implemented in http_api.cpp, where the sensor module owns its static data.
void sensors(JsonObject o);
inline std::atomic<bool> quiet{false};
inline std::atomic<uint32_t> syncLast{};
inline bool syncActive(){
  const uint32_t last=syncLast.load();
  return last && millis()-last<25000;
}
inline bool visible(int n){
  for(const auto &e:myLamp.effwrkr.getEffectsList())
    if(!e.flags.hidden && e.eid!=effect_t::empty && int(e.eid)==n)return true;
  return false;
}
#endif
}
