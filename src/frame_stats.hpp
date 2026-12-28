#pragma once
#include <algorithm>
#include <array>
#include <cstdint>

namespace health {
// One fixed window for the effect currently rendered. Copy before sorting.
struct FrameWindow {
  std::array<uint32_t,64> times{};
  unsigned count=0,next=0,id=0;
  void record(unsigned effect,uint32_t us){
    if(id!=effect){count=next=0;id=effect;}
    times[next++]=us;
    if(next==times.size())next=0;
    if(count<times.size())++count;
  }
  uint32_t p95(){
    if(!count)return 0;
    const unsigned rank=(95*count+99)/100-1;
    std::nth_element(times.begin(),times.begin()+rank,times.begin()+count);
    return times[rank];
  }
};
}
