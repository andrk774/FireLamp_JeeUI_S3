#pragma once
#include <algorithm>
#include <cstdint>
namespace gear {
// Independent power feeds on one WS2812B data chain. Interpret ranges in
// final wire order, after all geometry transforms. Never increase a channel.
struct Line {
  uint16_t length=0,limit=0;
  uint8_t r=100,g=100,b=100;
};
struct Feeds {
  Line list[8]{};
  unsigned used=0;
  bool valid(unsigned n)const{
    if(!used)return true;
    if(used>8)return false;
    unsigned total=0;
    for(unsigned i=0;i<used;++i){
      const auto &line=list[i];
      if(!line.length||line.limit<line.length||line.limit>16000||
        line.r>100||line.g>100||line.b>100)return false;
      total+=line.length;
    }
    return total==n;
  }
  template<class Frame> bool apply(Frame &frame,unsigned brt)const{
    if(!used)return false;
    unsigned start=0;
    bool limited=false;
    for(unsigned i=0;i<used;++i){
      const auto &line=list[i];
      unsigned stop=start+line.length;
      uint64_t total=0;
      for(unsigned j=start;j<stop;++j){
        auto &c=frame.at(j);
        c.r=c.r*line.r/100;c.g=c.g*line.g/100;c.b=c.b*line.b/100;
        total+=c.r+c.g+c.b;
      }
      // Allow 1 mA idle per pixel and 20 mA per colour, rounded upwards.
      uint32_t active=(total*20*brt+65024u)/65025u;
      const unsigned available=line.limit-line.length;
      if(active>available){
        limited=true;
        for(unsigned j=start;j<stop;++j){
          auto &c=frame.at(j);
          c.r=c.r*available/active;c.g=c.g*available/active;c.b=c.b*available/active;
        }
      }
      start=stop;
    }
    return limited;
  }
};
inline Feeds feeds;
}
