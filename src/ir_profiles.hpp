#pragma once
#include "ir_storage.hpp"
#include <atomic>
#include <mutex>
namespace handset {
inline Profiles profiles;
inline bool legacyStorage=false,storageError=false;
inline uint32_t filtered=0;
inline std::mutex guard;
inline Frame latest,learned;
inline Pulses trace;
inline std::atomic<uint32_t> dropped{0};
inline std::atomic<uint32_t> shortPulses{0};
inline std::atomic<bool> stuck{false};
// Sony sends complete packets at ~45 ms. NEC short repeats arrive at ~110 ms.
inline bool samePress(Frame f,Frame last,uint32_t elapsed){
  if(f.type==Repeat)return (last.type==NEC||last.type==LG)&&elapsed<=175;
  unsigned limit=f.type>=Sony12&&f.type<=Sony20?90:155;
  return f.type==last.type&&f.value==last.value&&f.toggle==last.toggle&&elapsed<=limit;
}
inline uint32_t learnedSeq=0,learnedSession=0,session=0;
inline uint32_t serial=0,armedAt=0,version=0,presses=0,heldMs=0,intervalMs=0,pressAt=0,rejected=0;
struct Press {Frame frame; uint32_t at=0;};
inline Press recent[8]{};
inline bool armed=false,online=false;
inline bool learning(uint32_t now){
  if(armed && now-armedAt>=15000)armed=false;
  return armed;
}
// Caller holds guard. A session number keeps an old tab from cancelling a
// subsequent learn request. Older clients may omit it when starting.
inline bool startLearning(uint32_t now){
  if(!online||learning(now))return false;
  if(!++session)++session;
  armed=true;armedAt=now;
  return true;
}
inline bool cancelLearning(uint32_t owner){
  if(session!=owner)return false;
  armed=false;return true;
}
inline bool capture(Frame f,uint32_t now,Slot &found,bool repeat=false,const Pulses *raw=nullptr){
  std::lock_guard<std::mutex> lock(guard);
  latest=f;++serial;
  if(!repeat){
    if(raw)trace=*raw;
    intervalMs=presses?now-pressAt:0;
    pressAt=now;
    recent[presses%8]={f,now};
    ++presses;
  }
  heldMs=now-pressAt;
  if(learning(now)){
    // A held key must never count as an independent confirmation.
    if(!repeat){armed=false;learned=f;learnedSeq=serial;learnedSession=session;}
    return true;
  }
  // Explicit learning remains available even after disabling all families.
  // Reject before the legacy NEC/RC5 fallback as well as before macros.
  if(!permitted(profiles,f)){++filtered;return true;}
  for(auto &s:profiles.keys)if(s.matches(f)){found=s;break;}
  return false;
}
}
