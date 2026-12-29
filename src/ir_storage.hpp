#pragma once
#include "ir_frames.hpp"
#include <cstddef>

namespace handset {
constexpr uint16_t allProtocols=(1u<<RC6)-1;
struct Profiles {
  uint8_t layout[3]{17,24,44};
  Slot keys[132]{};
  bool knownOnly=false;
  uint16_t enabled=allProtocols;
};

// Stable little-endian wire format, independent of struct padding and field
// order. V1 blobs consisted of 3 sizes, then 132 slots of 16 bytes each.
struct StoredIR {
  static constexpr size_t legacy=3+132*16;
  static constexpr size_t length=legacy+6;
  uint8_t data[length]{};
  void encode(const Profiles &p){
    auto b=data;
    *b++='I';*b++='R';*b++=2;
    *b++=uint8_t(p.enabled);*b++=uint8_t(p.enabled>>8);*b++=p.knownOnly;
    for(auto n:p.layout)*b++=n;
    for(auto &s:p.keys){
      for(auto v:s.value)*b++=v;
      *b++=s.type;
      for(auto &g:s.gesture)for(auto a:g.step)*b++=a;
    }
  }
  // The caller provides a new scratch profile and publishes it on success only.
  bool decode(size_t size,Profiles &p,unsigned count)const{
    const auto *b=data;
    p.enabled=allProtocols;p.knownOnly=false;
    if(size==length){
      if(b[0]!='I'||b[1]!='R'||b[2]!=2||b[5]>1)return false;
      p.enabled=b[3]|(uint16_t(b[4])<<8);
      if(p.enabled&~allProtocols)return false;
      p.knownOnly=b[5];b+=6;
    }else if(size!=legacy)return false;
    for(auto &n:p.layout){
      n=*b++;if(n!=17&&n!=24&&n!=44)return false;
    }
    for(unsigned i=0;i<132;++i){
      auto &s=p.keys[i];
      for(auto &v:s.value)v=*b++;
      s.type=*b++;
      if(s.type>RC6||(s.type&&i%44>=p.layout[i/44]))return false;
      for(auto &g:s.gesture){
        for(unsigned j=0;j<3;++j){
          unsigned a=*b++;
          if(a>=count||(a&&(!s.type||(j&&!g.step[j-1]))))return false;
          g.step[j]=a;
        }
      }
      if(s.type)for(unsigned j=0;j<i;++j)
        if(p.keys[j].matches({Protocol(s.type),s.number()}))return false;
    }
    return true;
  }
};

inline uint64_t remoteAddress(Protocol type,uint64_t value){
  switch(type){
    case NEC:case Samsung:return value&65535;
    case RC5:return (value>>6)&31;
    case RC6:return value>>8;
    case Sony12:case Sony15:case Sony20:return value>>7;
    case LG:return value>>20;
    case Panasonic:return value&0xffffffffULL;
    default:return value;
  }
}
inline bool permitted(const Profiles &p,Frame f){
  if(f.type<NEC||f.type>RC6||!(p.enabled&(1u<<(f.type-1))))return false;
  if(!p.knownOnly)return true;
  auto address=remoteAddress(f.type,f.value);
  for(auto &s:p.keys)
    if(s.type==f.type&&remoteAddress(f.type,s.number())==address)return true;
  return false;
}
}
