#pragma once
#include <cstdint>

namespace studio {
struct Zone {
  uint8_t rgb[3]{};
  uint8_t mode=0;
  uint8_t speed=1;
  unsigned gain(uint32_t now,unsigned row,unsigned height) const {
    if(!mode)return 255;
    unsigned phase=(now*speed/32+(mode==2 && height ? 512*row/height : 0))%512;
    return 32+223*(phase>255 ? 511-phase : phase)/255;
  }
};
struct Alarm {
  uint16_t minute=420;
  uint8_t days=0, duration=20, target=50;
  bool valid() const {
    return minute<1440 && days<128 && duration>=1 && duration<=90 && target>=1 && target<=100;
  }
  bool matches(int dow,int m) const {return valid() && (days & (1u<<dow)) && minute==m;}
  unsigned brightness(uint32_t elapsed) const {
    const uint32_t span=duration*60000u;
    return elapsed>=span ? target : 1+(target-1)*elapsed/span;
  }
};
// Extended alarm policy is stored separately from the original 5-byte payload.
struct Calendar {
  uint32_t awayFrom=0, awayTo=0;
  uint8_t catchUp=0;
  bool skip=false;
  static bool dateValid(uint32_t d){
    if(d<20200101||d>20991231)return false;
    constexpr int days[]={0,31,28,31,30,31,30,31,31,30,31,30,31};
    unsigned m=d/100%100;
    return m>0 && m<=12 && d%100>0 && d%100<=unsigned(days[m]+(m==2 && d/10000%4==0));
  }
  bool valid() const {
    return catchUp<=60 && ((!awayFrom&&!awayTo) ||
      (dateValid(awayFrom) && awayFrom<=awayTo && dateValid(awayTo)));
  }
  // A local minute repeated during the autumn DST transition can fire only once.
  bool ready(const Alarm& a, int dow, unsigned minute, uint32_t date, int day, int last) const {
    return valid() && a.valid() && day>last && minute>=a.minute && minute-a.minute<=catchUp &&
      a.matches(dow,a.minute) && (!awayFrom || date<awayFrom || date>awayTo);
  }
};
// One NVS blob per schedule update so alarm, policy and DST guard change together.
struct Schedule {
  uint32_t format=0x46534c31;
  uint32_t revision=1;
  Alarm alarm;
  Calendar policy;
  int32_t day=-1;
  bool valid() const {
    return format==0x46534c31 && revision && alarm.valid() && policy.valid() &&
           (day==-1 || (day>=48000 && day<=79965));
  }
};
struct Startup {
  uint32_t effect=0;
  uint8_t brightness=20;
  bool valid() const {return effect<=65535 && brightness>0 && brightness<=100;}
};
inline uint8_t mixColor(uint8_t old, uint8_t current, uint32_t age, unsigned interval){
  if(!interval || age>=interval)return current;
  return (old*(interval-age)+current*age+interval/2)/interval;
}
inline bool due(uint32_t now,uint32_t deadline){return int32_t(now-deadline)>=0;}
inline int nibble(char c){
  if(c>='0' && c<='9') return c-'0';
  if(c>='A' && c<='F') return c-'A'+10;
  if(c>='a' && c<='f') return c-'a'+10;
  return -1;
}
inline bool decode(const char* hex, unsigned length, uint8_t* data, unsigned bytes){
  if (!hex || length!=bytes*2) return false;
  for(unsigned i=0;i<bytes;++i){
    int a=nibble(hex[i*2]), b=nibble(hex[i*2+1]);
    if(a<0 || b<0) return false;
    data[i]=(a<<4)|b;
  }
  return true;
}
}
