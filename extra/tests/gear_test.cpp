#define FIRELAMP_PRO
#include "../../src/gear_logic.hpp"
#include "../../src/gear_fft.hpp"
#include "../../src/gear_map.hpp"
#include "../../src/gear_rc5.hpp"
#include "../../src/plus_audio.hpp"
#include <cassert>
#include <iostream>
#include <limits>

static uint32_t ticks=0;
uint32_t millis(){return ticks;}
uint32_t micros(){return ticks*1000;}
struct CRGB {
  uint8_t r,g,b;
  CRGB(uint8_t red=0,uint8_t green=0,uint8_t blue=0):r(red),g(green),b(blue){}
};
template<typename T> struct LedFB {
  T p[4]{};
  size_t size()const{return 4;}
  unsigned w()const{return 2;}
  unsigned h()const{return 2;}
  T& at(size_t i){assert(i<4);return p[i];}
  T& at(unsigned x,unsigned y){return at(y*2+x);}
};
#include "../../src/gear_frame.hpp"

static void testFFT(unsigned size,unsigned hz){
  using namespace gear_fft;
  std::vector<cplx> x(size);
  for(unsigned i=0;i<size;++i)x[i]=std::sin(2*pi*hz*i/20480)*hann(i,size);
  auto actual=x;
  fft(actual);
  double peak=-1;
  unsigned bin=0;
  for(unsigned k=0;k<size/2;++k){
    std::complex<double> expected;
    for(unsigned j=0;j<size;++j)
      expected+=double(x[j].real())*std::polar(1.,-2*3.141592653589793*k*j/size);
    assert(std::abs(expected-std::complex<double>(actual[k]))<0.003);
    if(std::abs(expected)>peak){peak=std::abs(expected);bin=k;}
  }
  assert(std::abs(double(bin*20480)/size-hz)<=10240./size);
  for(unsigned i=1;i<=16;++i)assert(edge(i,size)>edge(i-1,size)&&edge(i,size)<size/2);
}

static void remote(){
  // Synthesize every RC5 frame, both states of the toggle bit, with
  // alternating timing variation. Only a complete valid frame is accepted.
  for(unsigned frame=0x2000;frame<0x4000;++frame){
    gear::RC5 rx;
    assert(rx.edge(9000,true)==0);
    bool prev=true;
    unsigned last=0;
    for(int i=12;i>=0;--i){
      bool bit=(frame>>i)&1;
      if(prev!=bit)last=rx.edge((i&1)?1722:1867,bit);
      else {
        assert(rx.edge(870,!bit)==0);
        last=rx.edge(912,bit);
      }
      prev=bit;
      assert(last==(i?0:frame));
    }
    assert(gear::RC5::binding(last)==gear::RC5::binding(last^0x800));
    assert(gear::RC5::binding(last)!=gear::RC5::binding(last^0x1000));
  }
  gear::RC5 bad;
  bad.edge(9000,true);bad.edge(1337,false);assert(!bad.bits);
}

int main(){
  using namespace gear;
  remote();
  assert(bankGain(0,0,128,2)==0&&bankGain(250,64,128,2)==0);
  assert(bankGain(400,0,128,2)==100&&bankGain(400,64,128,2)<50);
  assert(frostDue(6,8,-1)&&!frostDue(8,0,-2)&&!frostDue(10,8,-2));
  assert(backBuffer(8000,28096,60000)&&!backBuffer(8000,20000,60000));
  assert(!backBuffer(8000,28096,28096));
  assert(resumeSeconds(1800000000,1800000000+360)==360);
  assert(!resumeSeconds(0,500)&&!resumeSeconds(1800000000,1800000000+86401));
  assert(!resumeSeconds(1800000011,1800000000));
  assert(cabinetRaw(0x8000)==-10000&&cabinetRaw(0x0c80)==3200);
  audioAt=10;
  assert(needsAudio(3500,false)&&!needsAudio(5010,false)&&needsAudio(5010,true));
  cfg.value[micMute]=1;
  assert(!needsAudio(2010,true));cfg.value[micMute]=0;
  assert(fits(16,16,2,1,10000));
  assert(!fits(16,16,2,1,512));
  assert(!fits(UINT32_MAX,2,3,2,UINT32_MAX)&&!fits(0,1,1,1,5000));
  assert(dmaBytes(128,64,6)==49152);
  assert(dmaDepth(128,64,6,65536,2000)==6);
  assert(dmaDepth(128,64,6,65536,750)==2);
  assert(!dmaDepth(128,64,6,15000,450));
  MinuteLog log;
  log.sample(100,true);log.sample(60000,false);assert(log.total==59900);
  log.sample(3600100,false);assert(log.total==0);
  Sensor device;
  assert(device.due(0,100));
  for(unsigned i=0;i<3;++i)device.update(i*100,false);
  assert(!device.due(30199,100)&&device.due(30200,100));
  device.update(30200,true);assert(device.due(30300,100)&&device.seen&&device.failures==0);
  Pressure history;
  history.add(100,745);history.add(200,600);
  history.add(300100,746);history.add(600100,747);
  assert(history.count==3 && history.delta()==2);
  history.add(600101,5000);assert(history.latest()==747);
  history.add(2000100,740);assert(history.count==1 && history.delta()==0);
  Energy wh;
  wh.update(0,true,5);wh.update(1000,true,15);
  assert(std::abs(wh.dailyWh-10./3600)<1e-7);
  wh.update(8000,true,5);assert(std::abs(wh.dailyWh-10./3600)<1e-7);
  wh.update(86400000,true,20);assert(wh.dailyWh==0);
  assert(humidity(74,75,true)&&!humidity(74,75,false));
  assert(std::abs(dew(20,50)-9.25)<.1);
  assert(heatScale(60,40)==32&&heatScale(30,40)==255&&luxScale(100,150)==150);
  assert(encoder(3,true,40,3)==-9&&encoder(3,false,250,3)==3);
  Key k;
  assert(k.update(1,5,false)==Key::press);
  assert(k.update(100,5,true)==Key::repeat);
  assert(k.update(301,5,true)==Key::repeat);
  assert(k.update(410,5,true)==Key::hold);
  assert(k.update(910,5,false)==Key::press);
  assert(!routing.decode(2,2,"0000000000020003",16));
  assert(!routing.decode(2,2,"0000000400020003",16));
  assert(!routing.decode(2,2,"000000040002000z",16));
  assert(routing.decode(2,2,"00030002ffff0001",16));
  LedFB<CRGB> frame;
  for(unsigned i=0;i<4;++i)frame.at(i)=CRGB(10+i,50,70);
  Output out;
  assert(out.prepare(frame,240,false)==240);
  assert(!frame.at(0).r&&frame.at(1).r==13&&frame.at(2).r==11&&frame.at(3).r==10);
  out.finish(frame,240,0,false);
  for(unsigned i=0;i<4;++i)assert(frame.at(i).r==10+i);
  routing=Map{};cfg.value[gear::red]=50;cfg.value[night]=20;
  assert(out.prepare(frame,200,true)==20&&frame.at(0).r==5);
  out.finish(frame,20,0,false);
  assert(frame.at(0).r==10);
  for(unsigned mode=1;mode<=6;++mode){
    ticks+=100;pattern=mode;until=ticks+1000;
    assert(out.prepare(frame,200,false)<=16);
    out.finish(frame,16,0,false);
  }
  ticks+=2000;out.prepare(frame,200,false);assert(!pattern);
  out.finish(frame,0,0,false);
  cfg.value[gear::red]=100;
  cfg.value[night]=255;
  cfg.value[noticeLimit]=8;
  Output limited;
  limited.beforeOverlay(frame,100,true);
  frame.at(0)=CRGB(250,250,250);
  assert(limited.prepare(frame,100,true)==100);
  assert(frame.at(0).g==20 && frame.at(1).g==50);
  limited.finish(frame,100,0,false);
  limited.beforeOverlay(frame,100,false);
  cfg.value[blendSeam]=1;
  limited.prepare(frame,100,false);
  assert(frame.at(0).g==frame.at(1).g);
  limited.finish(frame,100,0,false);
  cfg.value[blendSeam]=0;
  assert(routing.decode(2,2,"00030002ffff0001",16));
  pattern=7;testStarted=ticks;until=ticks+12000;
  limited.prepare(frame,20,false);
  assert(frame.at(0).g==255&&frame.at(3).g==0);
  limited.finish(frame,16,0,false);
  ticks+=310;
  limited.prepare(frame,20,false);
  assert(frame.at(1).g==255&&frame.at(0).g==0);
  limited.finish(frame,16,0,false);
  routing=Map{};pattern=0;
  Feeds f;f.used=2;
  f.list[0]={2,62,100,100,100};
  f.list[1]={2,122,50,100,20};
  assert(f.valid(4)&&!f.valid(3));
  for(auto &c:frame.p)c=CRGB(255,255,255);
  assert(f.apply(frame,255));
  assert(frame.p[0].r==127&&frame.p[1].r==127);
  assert(frame.p[2].r==127&&frame.p[2].g==255&&frame.p[2].b==51);
  f.list[0].limit=1;assert(!f.valid(4));
  for(unsigned n:{256,512,1024}){
    testFFT(n,400);testFFT(n,1000);
    struct Data{uint32_t timestamp=0;uint8_t volume=15;bool beat=false;std::array<uint8_t,16> bands{};} d;
    plus50::windowSamples=n;plus50::floorLevel=0;plus50::calibrate=200;
    for(unsigned i=1;i<102400/n;++i)plus50::analyse(d);
    assert(plus50::calibrate>0);
    plus50::analyse(d);assert(!plus50::calibrate&&plus50::floorLevel==21);
  }
  assert(gear_fft::smooth(100,200,80,30)==180&&gear_fft::smooth(200,100,80,30)==170);
  std::cout<<"Gear: limits, clock, sensors, IR, map, display and FFT passed\n";
}
