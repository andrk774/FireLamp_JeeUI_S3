#pragma once
#include "gear_logic.hpp"
#include "gear_map.hpp"
#include "gear_lines.hpp"
#include <memory>
#include <new>

namespace gear {
// Modifications are made only to the frame sent to the driver. Restore the
// effect's backing pixels afterwards (including feedback / trail effects).
class Output {
  std::unique_ptr<CRGB[]> backup;
  size_t capacity=0;
  bool saved=false;
  uint8_t curve[256]{};
  int lastGamma=0;
  MinuteLog log;
  Ramp ramp;
  uint32_t sampled=0,frames=0;
  bool wasFiltered=false;
  unsigned lastLight=0;
  uint32_t started=0,bankReset=0;
  bool powering=false;
  std::unique_ptr<CRGB[]> underlay;
  size_t underlayCapacity=0;
  bool notices=false;
public:
  void beforeOverlay(LedFB<CRGB>& frame,unsigned target,bool dimmed){
    notices=dimmed && target>unsigned(cfg[noticeLimit]);
    if(!notices)return;
    if(underlayCapacity<frame.size()){
      underlay.reset(new(std::nothrow) CRGB[frame.size()]);
      underlayCapacity=underlay?frame.size():0;
    }
    if(underlay)for(size_t i=0;i<frame.size();++i)underlay[i]=frame.at(i);
  }
  unsigned prepare(LedFB<CRGB>& frame,unsigned requestedLevel,bool dimmed){
    const uint32_t now=millis();
    const unsigned r=cfg[red],g=cfg[green],b=cfg[blue],half=cfg[lower];
    const int gamma10=cfg[gamma];
    unsigned mode=pattern.load();
    if(mode && int32_t(until.load()-now)<=0){pattern=0;mode=0;}
    std::lock_guard<std::mutex> lock(routeMutex);
    if(routing.indices && (routing.w!=frame.w()||routing.h!=frame.h()))routing=Map{};
    const unsigned end=feedbackUntil.load();
    const bool flash=end && int32_t(end-now)>0 && !mode;
    if(end && !flash)feedbackUntil=0;
    const unsigned banks=cfg[startBanks];
    if(!powering||bankReset!=resetBanks.load()){started=now;bankReset=resetBanks.load();}
    powering=requestedLevel!=0;
    const bool staging=powering && banks>1 && now-started<(banks-1)*250+400;
    const bool smoothSeam=cfg[blendSeam] && frame.w()>1 && !mode;
    feedLimited=false;
    if(!feeds.valid(frame.size())){saved=false;feedLimited=true;refresh=false;return 0;}
    saved=feeds.used || notices || smoothSeam || staging || flash || routing.indices || mode || gamma10!=10 || r!=100 || g!=100 || b!=100 || half!=100;
    const size_t n=frame.size();
    if(saved && capacity<n){
      backup.reset(new(std::nothrow) CRGB[n]);
      capacity=backup?n:0;
    }
    if(saved && !backup){pattern=0;saved=false;return 0;}
    if(saved){
      if(lastGamma!=gamma10){
        for(unsigned i=0;i<256;++i)curve[i]=std::lround(255*std::pow(i/255.f,gamma10*.1f));
        lastGamma=gamma10;
      }
      for(size_t i=0;i<n;++i)backup[i]=frame.at(i);
      if(notices && underlay && requestedLevel){
        for(size_t i=0;i<n;++i){
          auto &c=frame.at(i);auto &old=underlay[i];
          if(c.r!=old.r||c.g!=old.g||c.b!=old.b){
            unsigned cap=std::min(requestedLevel,unsigned(cfg[noticeLimit]));
            c=CRGB(c.r*cap/requestedLevel,c.g*cap/requestedLevel,c.b*cap/requestedLevel);
          }
        }
      }
      const unsigned w=frame.w(),h=frame.h();
      for(unsigned y=0;y<h;++y)for(unsigned x=0;x<w;++x){
        CRGB &c=frame.at(x,y);
        switch(mode){
          case 1: c=y==(now/350)%h?CRGB(120,180,255):CRGB(0,0,0);break;
          case 2: c=((x+2*y)%8==0)?CRGB(255,255,255):CRGB(0,0,0);break;
          case 3: {
            const uint8_t value=255*x/std::max(1u,w-1);
            c=CRGB(value,value,value);break;
          }
          case 4: c=(!x||!y||x+1==w||y+1==h)?CRGB(100,255,140):CRGB(0,0,0);break;
          case 5: {
            const uint8_t bit=1u<<((now/700)%8);
            c=CRGB(bit,bit,bit);break;
          }
          case 6: c=CRGB(255,255,255);break;
          default:break;
        }
        if(flash && !x && !y)c=CRGB(0,70,30);
        unsigned gain=(y*2>=h)?half:100;
        if(staging)gain=gain*bankGain(now-started,x,w,banks)/100;
        c=CRGB(curve[c.r]*r*gain/10000,curve[c.g]*g*gain/10000,curve[c.b]*b*gain/10000);
      }
      if(smoothSeam)for(unsigned y=0;y<h;++y){
        auto &left=frame.at(0,y);auto &right=frame.at(w-1,y);
        left=right=CRGB((left.r+right.r)/2,(left.g+right.g)/2,(left.b+right.b)/2);
      }
    }
    if(mode==7){
      unsigned pixel=(now-testStarted.load())/300;
      for(unsigned i=0;i<n;++i)frame.at(i)=i==pixel%n?CRGB(60,255,130):CRGB(0,0,0);
    }else routing.apply(frame);
    requested=requestedLevel;
    unsigned level=std::min({requestedLevel,dimmed?unsigned(cfg[night]):255u,
                             mode?testLevel.load():255u,notices&&!underlay?unsigned(cfg[noticeLimit]):255u});
    level=level*std::min(luxLimit.load(),heatLimit.load())/255;
    unsigned ms=cfg[rise];
    if(cfg[ambient]||cfg[thermal]||wasFiltered)ms=std::max(ms,600u);
    unsigned value=ramp.apply(now,level,ms);
    wasFiltered=level<requestedLevel || value<level;
    // Cap the change in mean scene luminance as well as changes in the
    // brightness parameter. Never raise an already limited output.
    if(ms && n){
      uint32_t sum=0;
      for(size_t i=0;i<n;++i){const auto &c=frame.at(i);sum+=c.r+c.g+c.b;}
      const unsigned light=sum/(3*n);
      const unsigned step=std::max(1u,255u*16/ms);
      if(light && value*light>lastLight+step*255)
        value=std::min(value,(lastLight+step*255)/light);
      lastLight=value*light;
      wasFiltered|=value<level;
    }else lastLight=0;
    refresh=staging||flash||mode||value<level;
    feedLimited=feeds.apply(frame,value);
    return value;
  }
  void finish(LedFB<CRGB>& frame,unsigned actual,uint32_t start,bool limited){
    showUs=uint32_t(micros()-start);
    output=actual;
    const auto now=millis();
    log.sample(now,limited);limitedMs=log.total;
    if(saved)for(size_t i=0;i<frame.size()&&i<capacity;++i)frame.at(i)=backup[i];
    ++frames;
    if(now-sampled>=1000){drawFPS=frames*1000/(now-sampled);frames=0;sampled=now;}
  }
};
}
