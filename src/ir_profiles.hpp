#pragma once
#include "ir_frames.hpp"
#include <mutex>
namespace handset {
struct Profiles {
  uint8_t layout[3]{17,24,44};
  Slot keys[132]{};
};
inline Profiles profiles;
inline std::mutex guard;
inline Frame latest,learned;
inline uint32_t learnedSeq=0;
inline uint32_t serial=0,armedAt=0,version=0;
inline bool armed=false,online=false;
inline bool learning(uint32_t now){return armed && now-armedAt<15000;}
inline bool capture(Frame f,uint32_t now,Slot &found){
  std::lock_guard<std::mutex> lock(guard);
  latest=f;++serial;
  if(learning(now)){armed=false;learned=f;learnedSeq=serial;return true;}
  for(auto &s:profiles.keys)if(s.matches(f)){found=s;break;}
  return false;
}
}
