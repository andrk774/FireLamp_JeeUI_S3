#pragma once
#include <algorithm>
#include <array>
#include <atomic>
#include <cmath>
#include <cstdint>

namespace gear {
inline bool fits(uint32_t w,uint32_t h,uint32_t nx,uint32_t ny,uint32_t block){
  if(!w||!h||!nx||!ny||w>32767||h>32767||nx>32767||ny>32767)return false;
  uint64_t n=uint64_t(w)*h*nx*ny;
  return w*nx<=32767 && h*ny<=32767 && n<=65535 && n*3+2048<=block;
}
// HUB75: 16-bit words for both halves of a panel, one DMA row per
// pair of scan lines. Descriptors and other consumers require extra headroom.
inline uint32_t dmaBytes(unsigned w,unsigned h,unsigned bits){
  return w*((h+1)/2)*2*bits;
}
inline unsigned dmaDepth(unsigned w,unsigned h,unsigned bits,unsigned free,unsigned largest){
  if(!w||!h||w>2048||h>256||bits>12)return 0;
  for(;bits>=2;--bits)
    if(dmaBytes(w,h,bits)+16384<=free && 2*w*bits<=largest)return bits;
  return 0;
}

struct MinuteLog {
  uint16_t buckets[60]{};
  uint32_t previous=0, phase=0, total=0;
  unsigned index=0;
  bool limited=false;
  void sample(uint32_t now,bool limit){
    uint32_t elapsed=now-previous;
    previous=now;
    if(elapsed>=3600000){
      std::fill_n(buckets,60,0);phase=total=0;elapsed=0;
    }
    while(elapsed){
      uint32_t step=std::min<uint32_t>(elapsed,60000-phase);
      if(limited){total+=step;buckets[index]+=step;}
      elapsed-=step;phase+=step;
      if(phase==60000){
        phase=0;index=(index+1)%60;
        total-=buckets[index];buckets[index]=0;
      }
    }
    limited=limit;
  }
};

struct Pressure {
  float values[13]{};
  unsigned count=0,cursor=0;
  uint32_t last=0;
  void add(uint32_t now,float torr){
    if(!(torr>=200 && torr<=900))return;
    if(count && now-last<300000)return;
    if(count && now-last>1200000)count=cursor=0;
    last=now;
    values[cursor]=torr;
    cursor=(cursor+1)%13;
    if(count<13)++count;
  }
  float latest()const{return values[(cursor+12)%13];}
  float delta()const{return latest()-values[count==13?cursor:0];}
};

struct Energy {
  uint32_t previous=0;
  uint64_t elapsed=0;
  float dailyWh=0,lastWatts=0;
  bool active=false;
  void update(uint32_t now,bool valid,float watts){
    uint32_t dt=now-previous;
    previous=now;
    elapsed+=dt;
    if(elapsed>=86400000){dailyWh=0;elapsed%=86400000;active=false;}
    if(valid&&active&&dt<=3000)dailyWh+=(watts+lastWatts)*dt/7200000.f;
    active=valid;lastWatts=watts;
  }
};

struct Sensor {
  uint32_t last=0,attempt=0;
  uint8_t failures=0;
  bool seen=false,started=false;
  bool due(uint32_t now,unsigned interval)const{
    return !started || now-attempt>=(failures>=3?30000u:interval);
  }
  void update(uint32_t now,bool ok){
    attempt=now;started=true;
    if(ok){seen=true;last=now;failures=0;}
    else if(failures<3)++failures;
  }
};
inline float dew(float t,float rh){
  const float n=std::log(std::clamp(rh,.01f,100.f)/100.f)+17.62f*t/(243.12f+t);
  return 243.12f*n/(17.62f-n);
}
inline unsigned luxScale(float lux,unsigned previous){
  unsigned target=std::clamp(int(32+std::sqrt(std::max(0.f,lux))*12),32,255);
  return std::abs(int(target)-int(previous))<10?previous:target;
}
inline unsigned heatScale(float t,int limit){
  if(!limit || t<=limit)return 255;
  return unsigned(std::max(32.f,255.f-22.3f*(t-limit)));
}
inline bool humidity(float rh,int upper,bool wasHigh){
  return rh>=(wasHigh?upper-4:upper);
}

struct Ramp {
  uint32_t previous=0;
  unsigned last=0;
  bool started=false;
  unsigned apply(uint32_t now,unsigned target,unsigned durationMs){
    const unsigned elapsed=started?std::min<uint32_t>(now-previous,100):1;
    started=true;previous=now;
    last=durationMs?std::min(target,last+std::max(1u,elapsed*255u/durationMs)):target;
    return last;
  }
};
inline int encoder(int steps,bool reverse,unsigned dt,unsigned multiplier){
  int v=std::clamp(steps,-64,64);
  if(dt<90)v*=int(multiplier);
  return std::clamp(reverse?-v:v,-64,64);
}

struct Key {
  uint32_t last=0,began=0,code=0;
  enum Phase {press,hold,repeat};
  Phase update(uint32_t now,uint32_t value,bool repeated){
    if(code!=value || now-last>260 || (!repeated && now-last>=160)){
      began=last=now;code=value;return press;
    }
    last=now;
    return now-began>=400?hold:repeat;
  }
};

inline std::atomic<bool> refresh{false};
#ifdef FIRELAMP_PRO
// Persisted only by an explicit Save. Bus devices and test patterns stay opt-in.
enum Setting {rise,night,ambient,thermal,offset,humidityHigh,red,green,blue,gamma,lower,
              attack,decay,bassEnd,trebleStart,speech,reverse,fast,feedback,
              noticeLimit,blendSeam,startBanks,rc5Mode,enclosure,snooze,micMute,frostHour,timerResume,weatherCache,count};
struct Option {const char* key;int minimum,maximum,initial;};
constexpr Option options[count]={
  {"rise",0,5000,0},{"night",1,255,255},{"ambient",0,1,0},{"thermal",0,70,0},
  {"offset",-150,150,0},{"humidity",20,100,75},{"r",0,100,100},{"g",0,100,100},
  {"b",0,100,100},{"gamma",10,30,10},{"lower",20,100,100},{"attack",1,100,100},
  {"decay",1,100,15},{"bassEnd",1,8,5},{"trebleStart",9,15,10},{"speech",0,1,0},
  {"reverse",0,1,0},{"fast",1,6,1},{"feedback",0,1,0},
  {"noticeLimit",1,255,255},{"seam",0,1,0},{"banks",1,8,1},{"rc5",0,1,0},
  {"enclosure",0,1,0},{"snooze",0,30,0},{"mute",0,1,0},{"frost",0,12,0},{"resume",0,1,0},{"weatherCache",0,1,0}
};
struct Settings {
  std::atomic<int> value[count];
  Settings(){for(unsigned i=0;i<count;++i)value[i]=options[i].initial;}
  int operator[](Setting key)const{return value[key].load();}
};
inline Settings cfg;
inline std::atomic<bool> childLocked{false},micRunning{false},scanRequested{false};
inline std::atomic<uint32_t> audioAt{0},repeatAt{0},testStarted{0};
inline std::atomic<int> alarmTrack{0};
inline std::atomic<unsigned> panelFull{0},panelCap{0};
inline std::atomic<unsigned> testLevel{16},clockHz{0};
inline std::atomic<uint32_t> resetBanks{0};
inline unsigned bankGain(uint32_t elapsed,unsigned column,unsigned w,unsigned banks){
  if(banks<2||!w)return 100;
  uint32_t delay=250u*(column*banks/w);
  return elapsed<=delay?0u:std::min<uint32_t>(100u,(elapsed-delay)/4);
}
inline uint32_t resumeSeconds(int64_t now,int64_t deadline){
  if(now<1704067200||deadline<=now||deadline-now>86400)return 0;
  return uint32_t(deadline-now);
}
inline int cabinetRaw(uint16_t raw){
  int ticks=int16_t(raw);
  return ticks<-55*128||ticks>150*128 ? -10000:ticks;
}
inline bool frostDue(unsigned hour,unsigned departure,int temp){
  return departure && temp<=0 && (hour==departure || hour+1==departure || hour+2==departure);
}
inline std::atomic<int> buttonPin{-1};
inline std::atomic<bool> feedLimited{false};
inline std::atomic<bool> traceRequested{false},dbActive{false};
inline bool backBuffer(size_t n,size_t largest,size_t free){
  return n>0 && n<=65535 && largest>=n*3+4096 && free>=n*3+32768;
}
inline bool needsAudio(uint32_t now,bool calibration){
  return !cfg[micMute] && (calibration||now-audioAt.load()<5000);
}
inline std::atomic<unsigned> luxLimit{255},heatLimit{255},requested{0},output{0},
  limitedMs{0},dma{0},depth{0},showUs{0},estimateMa{0},drawFPS{0},pattern{0};
inline std::atomic<uint32_t> until{0},feedbackUntil{0};
inline std::atomic<uint32_t> encoderMs{0},clickMs{0};
inline std::atomic<int> encoderStep{0};
inline std::atomic<unsigned> encoderMode{0};
#endif
}
