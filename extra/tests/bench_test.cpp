// Standalone renderer + policy checks. Only production headers and the C++ library.
#include "../../src/light_show.hpp"
#include "../../src/studio_logic.hpp"
#include "../../src/gear_map.hpp"
#include "../../src/bridge_logic.hpp"

#include <array>
#include <cassert>
#include <cstdio>
#include <vector>

using RGB=show12::RGB;

// Deterministic frame signature. The reference table below comes from this
// exact seed, pixel order and timing, never from the test computer's clock.
static uint32_t render(unsigned width,unsigned height){
  uint32_t signature=2166136261u;
  std::array<uint8_t,16> bands;
  std::array<uint8_t,72> strip;
  for(unsigned i=0;i<bands.size();++i)bands[i]=show12::noise(17+i);
  for(unsigned i=0;i<strip.size();++i)strip[i]=show12::noise(73+i);
  for(unsigned mode=1;mode<=8;++mode){
    for(unsigned variant=0;variant<(mode==1?40u:4u);++variant){
      show12::Show show;
      show.start=UINT32_MAX-520;
      show.mode=mode;
      show.variant=variant;
      show.reverse=bool(variant%2);
      assert(show.valid());
      for(unsigned ms:{0,517,530,8214}){
        const uint32_t now=show.start+ms;
        for(unsigned y=0;y<height;++y)for(unsigned x=0;x<width;++x){
          const RGB c=show.pixel(x,y,width,height,now,bands.data(),{55,99,21},strip.data(),3,8);
          signature=bridge::mix(signature,(unsigned(c.r)<<16)|(unsigned(c.g)<<8)|c.b);
        }
      }
    }
  }
  return signature;
}

// Address the first and last column of each source, both as a single-pixel
// output and a full-height output, crossing the millis() wrap in the process.
static void edgeStrip(unsigned w,unsigned h){
  std::vector<uint8_t> src(3*w*h);
  for(unsigned i=0;i<w*h;++i){
    src[i*3]=uint8_t(i%256);src[i*3+1]=uint8_t(i/256);src[i*3+2]=235;
  }
  show12::Show show;
  show.mode=5;show.start=UINT32_MAX-5;
  for(bool reverse:{false,true})for(unsigned periods:{10u,2000u}){
    show.reverse=reverse;show.period=periods;
    assert(show.valid());
    for(unsigned k:{0u,w-1,w,w+1}){
      const auto now=show.start+k*periods;
      const auto column=reverse?w-1-k%w:k%w;
      for(unsigned height:{1u,h})for(unsigned y=0;y<height;++y){
        const auto c=show.pixel(0,y,1,height,now,nullptr,{},src.data(),w,h);
        const auto expected=(y*h/height)*w+column;
        assert(c.r+256u*c.g==expected&&c.b==235);
      }
      const auto blank=show.pixel(0,0,w,h,now,nullptr,{},nullptr,0,0);
      assert(!blank.r&&!blank.g&&!blank.b);
    }
  }
  for(unsigned delay:{0u,1u,25u,500u}){
    assert(studio::mixColor(20,200,delay,delay)==200);
    if(delay)assert(studio::mixColor(20,200,0,delay)==20);
    for(unsigned i=1;i<=delay;++i)
      assert(studio::mixColor(20,200,i-1,delay)<=studio::mixColor(20,200,i,delay));
  }
}

static void rotations(){
  struct Frame {
    std::array<RGB,6> data{};
    unsigned w()const{return 3;}
    unsigned h()const{return 2;}
    RGB& at(unsigned x,unsigned y){return data.at(y*3+x);}
    RGB& at(unsigned i){return data.at(i);}
  };
  // Lookup encoded as logical index -> physical address. Check against the
  // independently enumerated physical sequence for each quarter turn.
  struct Row {const char* map;std::array<int,6> order;};
  for(auto row:std::array<Row,4>{{
      {"000000010002000300040005",{1,2,3,4,5,6}},
      {"000100030005000000020004",{4,1,5,2,6,3}},
      {"000500040003000200010000",{6,5,4,3,2,1}},
      {"000400020000000500030001",{3,6,2,5,1,4}}
    }}){
    Frame f;
    for(unsigned i=0;i<6;++i)f.at(i)={uint8_t(i+1),17,9};
    gear::Map map;
    assert(map.decode(f.w(),f.h(),row.map,24));
    map.apply(f);
    for(unsigned i=0;i<6;++i)assert(f.at(i).r==row.order[i]&&f.at(i).g==17&&f.at(i).b==9);
  }
}

static void clockChanges(){
  studio::Alarm dawn;
  dawn.minute=90;dawn.days=0x7f;dawn.target=100;
  studio::Calendar schedule;
  schedule.catchUp=10;
  const int today=126*400+299;
  assert(schedule.ready(dawn,0,90,20261025,today,today-1));
  // After a fall-back, the same local time occurs a second time.
  for(unsigned m=30;m<=101;++m)assert(!schedule.ready(dawn,0,m,20261025,today,today));
  assert(!schedule.ready(dawn,6,90,20261024,today-1,today));
  assert(schedule.ready(dawn,1,94,20261026,today+1,today));
  assert(!schedule.ready(dawn,1,101,20261026,today+1,today));
  // The monotonic sleep deadline is independent of wall-clock changes.
  uint32_t mark=UINT32_MAX-20;
  uint32_t deadline=mark+100;
  assert(!studio::due(mark+99,deadline)&&studio::due(mark+100,deadline));
  assert(dawn.brightness(0)==1&&dawn.brightness(dawn.duration*60000u)==100);
}

int main(){
  rotations();
  clockChanges();
  struct Size {unsigned w,h;uint32_t expected;};
  for(auto s:std::array<Size,4>{{
      {1,1,0x0cf6dd01u},{1,64,0xe0baf421u},{3,8,0x73f2e7bfu},{128,64,0x5f762b1fu}
    }}){
    edgeStrip(s.w,s.h);
    const auto result=render(s.w,s.h);
    std::printf("%u x %u: %08x\n",s.w,s.h,result);
    assert(result==s.expected);
  }
}
