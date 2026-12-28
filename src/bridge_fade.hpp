#pragma once
#include <cstdint>
namespace bridge {
struct Fade {
  uint32_t start{}, duration{};
  int from{}, to{}, sent{};
  void begin(uint32_t now,int source,int target,unsigned tenths){
    start=now;duration=100u*tenths;from=sent=source;to=target;
  }
  bool next(uint32_t now){
    if(!duration)return false;
    const int last=sent;
    uint32_t elapsed=now-start;
    if(elapsed>=duration){sent=to;duration=0;}
    else sent=from+int(int64_t(to-from)*elapsed/duration);
    return last!=sent;
  }
};
inline uint8_t dissolve(uint8_t a,uint8_t b,unsigned elapsed){
  if(elapsed>=500)return b;
  return (a*(500-elapsed)+b*elapsed+250)/500;
}
}
