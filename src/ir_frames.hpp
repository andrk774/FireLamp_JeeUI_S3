#pragma once
#include "gear_rc5.hpp"
#include <cstdint>

namespace handset {
enum Protocol : uint8_t { Unknown, NEC, RC5, Samsung, Sony12, Sony15, Sony20, LG, Panasonic, RC6, Repeat };
inline constexpr const char *names[]={"","NEC","RC5","Samsung","Sony12","Sony15","Sony20","LG","Panasonic","RC6"};
struct Frame {
  Protocol type=Unknown;
  uint64_t value=0;
  bool toggle=false;
  // Only NEC and RC5 are eligible for pre-existing single-action bindings.
  uint32_t legacy() const {
    return type==NEC ? uint32_t(value) : type==RC5 ? 0x52430000u|uint32_t(value) : 0;
  }
};
inline bool nearTime(unsigned v,unsigned nominal){
  return v>=nominal*72/100 && v<=nominal*128/100;
}
// Demodulated mark, space, ... ending at the last rising edge.
// Pulse-distance and SIRC frames are packed in wire order, first bit at bit 0.
struct Pulses {
  uint16_t t[104]{};
  unsigned n=0;
  void add(unsigned us){if(n<104)t[n++]=us;}
  Frame decode(bool rc5Only=false)const{
    if(n<3 || n>=104)return {};
    if(n<=27 && (nearTime(t[0],889)||nearTime(t[0],1778))){
      gear::RC5 rc;
      rc.edge(5000,true);
      for(unsigned i=0;i<n;i++){
        auto w=rc.edge(t[i],i%2==1);
        if(w && (i+1==n || (i+2==n && nearTime(t[i+1],889))))
          return {RC5,gear::RC5::binding(w)&4095,bool(w&2048)};
      }
    }
    if(rc5Only)return {};
    if(n==3 && nearTime(t[0],9000) && nearTime(t[1],2250) && nearTime(t[2],560))return {Repeat};
    if((n==25||n==31||n==41)&&nearTime(t[0],2400)&&nearTime(t[1],600)){
      uint64_t v=0;
      for(unsigned i=1;i<n;i+=2){
        if(!nearTime(t[i],600))return {};
        if(nearTime(t[i+1],1200))v|=1ULL<<(i/2);
        else if(!nearTime(t[i+1],600))return {};
      }
      return {n==25?Sony12:n==31?Sony15:Sony20,v};
    }
    if(nearTime(t[0],2666)&&nearTime(t[1],889)){
      // RC6 mode 0, double-width toggle, final idle space may be absent.
      bool halves[44]{};
      unsigned k=0;
      for(unsigned i=2;i<n;i++){
        unsigned units=(t[i]+222)/444;
        if(!units||units>3||k+units>44||!nearTime(t[i],units*444))return {};
        while(units--)halves[k++]=!(i&1);
      }
      if(k<43)return {};
      uint32_t bits=0;k=0;
      for(unsigned i=0;i<21;i++){
        unsigned w=i==4?2:1;
        if(halves[k]==halves[k+w] || (w==2&&(halves[k]!=halves[k+1]||halves[k+2]!=halves[k+3])))return {};
        bits=bits*2+halves[k];k+=2*w;
      }
      if((bits>>17)==8)return {RC6,bits&65535,bool(bits&65536)};
      return {};
    }
    Protocol p=Unknown;
    if(n==67 && nearTime(t[1],4500)){
      if(nearTime(t[0],9000))p=NEC;
      if(nearTime(t[0],4500))p=Samsung;
    }else if(n==99&&nearTime(t[0],3456)&&nearTime(t[1],1728))p=Panasonic;
    else if(n==59&&nearTime(t[0],8500)&&nearTime(t[1],4250))p=LG;
    if(!p)return {};
    unsigned unit=p==Panasonic?432:560;
    uint64_t v=0;
    for(unsigned i=2;i<n;i+=2){
      if(!nearTime(t[i],unit))return {};
      if(i+1==n)break;
      bool bit=nearTime(t[i+1],unit*3);
      if(!bit&&!nearTime(t[i+1],unit))return {};
      if(p==LG)v=v*2+bit;
      else if(bit)v|=1ULL<<(i/2-1);
    }
    if(p==LG){
      if(((v>>4)+(v>>8)+(v>>12)+(v>>16))%16!=(v&15))return {};
    }else if(p==Panasonic){
      if((v&65535)!=0x4004 || uint8_t((v>>16)^(v>>24)^(v>>32)^(v>>40)))return {};
    }else if(uint8_t((v>>16)^(v>>24))!=255)return {};
    return {p,v};
  }
};

struct Sequence {uint8_t step[3]{};};
struct Slot {
  uint8_t value[6]{};
  uint8_t type=0;
  Sequence gesture[3]{};
  uint64_t number()const{
    uint64_t v=0;
    for(int i=5;i>=0;--i)v=v*256+value[i];
    return v;
  }
  bool matches(Frame f)const{return type && type==f.type && number()==f.value;}
};
struct Gesture {
  Slot slot{};
  uint32_t start=0,last=0;
  bool active=false,consumed=false;
  template<class Run> void tick(uint32_t now,Run run){
    if(!active)return;
    if(now-last>175 && (consumed||!slot.gesture[1].step[0]||now-start>=360)){
      if(!consumed)run(slot.gesture[0],false);
      active=false;
    }
  }
  template<class Run> void press(const Slot &s,uint32_t now,bool repeated,Run run){
    tick(now,run);
    if(active&&slot.matches({Protocol(s.type),s.number()})){
      if(repeated&&now-last<=175){
        last=now;
        if(!consumed && now-start>=480 && slot.gesture[2].step[0]){
          consumed=true;run(slot.gesture[2],false);
        }else if(consumed && !slot.gesture[2].step[0] && !slot.gesture[1].step[0])run(slot.gesture[0],true);
        return;
      }
      if(!consumed&&now-start<360&&slot.gesture[1].step[0]){
        consumed=true;last=now;run(slot.gesture[1],false);return;
      }
    }
    if(active&&!consumed)run(slot.gesture[0],false);
    slot=s;start=last=now;active=true;
    consumed=!s.gesture[1].step[0]&&!s.gesture[2].step[0];
    if(consumed)run(s.gesture[0],false);
  }
};
}
