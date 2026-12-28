#pragma once
#include "plus_logic.hpp"
#include "gear_logic.hpp"
#include <atomic>
#include <array>
namespace plus50 {
inline std::atomic<unsigned> low{100},high{100},tempo{0},floorLevel{0},calibrate{0};
inline std::atomic<bool> automatic{false};
inline std::atomic<unsigned> confidence{0},windowSamples{512};
inline std::array<std::atomic<uint8_t>,16> peaks{};
template<typename T> void analyse(T &d){
  static Pulse pulse;
  static unsigned total=0,samples=0,confidenceValue=0;
  static float amplitude=64;
  unsigned pending=calibrate.load();
  const unsigned blocks=102400u/windowSamples.load();
  if(pending){
    if(pending==200){total=0;samples=0;}
    total+=d.volume;++samples;
    // Keep 200 as start sentinel, independent of FFT block duration.
    unsigned remaining=samples>=blocks?0u:std::min(199u,blocks-samples);
    if(calibrate.compare_exchange_strong(pending,remaining)&&!remaining)floorLevel=std::min(160u,total/samples+6);
  }
  const int threshold=floorLevel;
  if(d.volume<=threshold){d.volume=0;d.beat=false;}
  amplitude+=(d.volume-amplitude)*.01f;
  float gain=automatic?std::clamp(110.f/std::max(1.f,amplitude),.5f,3.f):1.f;
#ifdef FIRELAMP_PRO
  const unsigned bass=gear::cfg[gear::bassEnd],treble=gear::cfg[gear::trebleStart];
  bool speech=gear::cfg[gear::speech];
#else
  const unsigned bass=5,treble=10;
  bool speech=false;
#endif
  for(unsigned i=0;i<d.bands.size();++i){
    unsigned scale=i<bass?low.load():i>=treble?high.load():100;
    if(speech)scale=scale*(i<bass?45:i>=treble?75:130)/100;
    d.bands[i]=uint8_t(std::clamp((int(d.bands[i])-threshold)*gain*scale/100,0.f,255.f));
    peaks[i]=std::max<int>(d.bands[i],int(peaks[i])-2);
  }
  d.volume=uint8_t(std::min(255.f,d.volume*gain));
  unsigned old=pulse.bpm;
  unsigned dt=d.timestamp-pulse.last;
  pulse.push(d.timestamp,d.beat);
  tempo=pulse.bpm;
  if(!pulse.bpm)confidenceValue=0;
  else if(d.beat && dt>=300){
    if(dt>1200 || (old && std::abs(int(old)-int(60000/dt))>12))confidenceValue/=2;
    else confidenceValue=std::min(100u,confidenceValue+20);
  }
  confidence=confidenceValue;
}
}
