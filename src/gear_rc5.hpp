#pragma once
#include <cstdint>
namespace gear {
// Active-low RC5. First falling edge is the midpoint of the first start
// bit. A long interval between midpoints denotes two opposite adjacent bits.
struct RC5 {
  unsigned bits=0;
  uint16_t word=0;
  bool half=false,last=false;
  __attribute__((always_inline)) inline uint16_t edge(uint32_t dt,bool low){
    if(dt>3800){
      bits=low?1:0;word=1;half=false;last=low;return 0;
    }
    if(!bits || low==last){bits=0;return 0;}
    last=low;
    if(dt>=620&&dt<=1150){
      if(!half){half=true;return 0;}
      half=false;
    }else if(half||dt<1430||dt>2130){bits=0;return 0;}
    word=(word<<1)|uint16_t(low);
    if(++bits!=14)return 0;
    bits=0;return word;
  }
  // Exclude toggle bit from the persistent binding. The top bytes 52 43
  // cannot pass the NEC complement check.
  static constexpr uint32_t binding(uint16_t frame){
    return 0x52430000u | (frame&0x7ff) | ((frame&0x1000)?0:0x800);
  }
};
}
