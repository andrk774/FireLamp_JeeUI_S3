#pragma once
#include <cstdint>
#include <algorithm>
namespace plus50 {
struct Pulse {
  uint32_t previous=0,last=0;
  unsigned bpm=0;
  void push(uint32_t now,bool beat){
    if(now-last>3500)bpm=0;
    if(!beat)return;
    uint32_t dt=now-previous;
    if(previous && dt<300)return;
    if(previous && dt<=1200){
      unsigned value=60000/dt;
      bpm=bpm?(3*bpm+value)/4:value;
    }
    previous=last=now;
  }
};
inline const char* selfTest(uint32_t flash,uint32_t psram,uint32_t filesystem,uint32_t heap,bool ready){
  if(flash<16u*1024*1024)return "flash";
  if(psram<8u*1024*1024)return "psram";
  if(!filesystem)return "littlefs";
  if(!ready)return "startup";
  if(heap<16384)return "heap";
  return nullptr;
}
struct Boot {
  uint32_t good=0,trial=0,failures=0;
  uint8_t digest[32]{};
  bool begin(uint32_t address,bool crash){
    failures=(crash && trial==address)?std::min<uint32_t>(3,failures+1):0;
    trial=address;
    return failures>=3;
  }
  bool canReturn(uint32_t candidate)const{return failures>=3&&good&&good!=trial&&candidate==good;}
};
inline bool crc(const uint8_t* data){
  uint8_t c=255;
  for(int i=0;i<2;i++){
    c^=data[i];
    for(int j=0;j<8;j++)c=(c&128)?(c<<1)^0x31:c<<1;
  }
  return c==data[2];
}
inline int16_t word(const uint8_t* b){return int16_t((b[0]<<8)|b[1]);}
}
