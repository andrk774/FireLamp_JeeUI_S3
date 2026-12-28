#include "../../src/plus_audio.hpp"
#include <array>
#include <cassert>
#include "../../src/pro_progress.hpp"
int main(){
  assert(!plus50::selfTest(1u<<24,1u<<23,8192,65536,true));
  assert(plus50::selfTest(1u<<22,1u<<23,8192,65536,true));
  assert(plus50::selfTest(1u<<24,0,8192,65536,true));
  assert(plus50::selfTest(1u<<24,1u<<23,0,65536,true));
  assert(plus50::selfTest(1u<<24,1u<<23,8192,512,true));
  assert(plus50::selfTest(1u<<24,1u<<23,8192,65536,false));
  firelamp::Rail rail;
  assert(rail.safe(0));
  rail.required=true;
  assert(!rail.safe(0));
  for(unsigned t=1000;t<=5000;t+=1000)rail.sample(t,5000);
  assert(rail.safe(5000)&&!rail.safe(7501));
  rail.sample(6000,5190);
  assert(!rail.safe(6000));
  rail.sample(7000,4700);
  assert(!rail.safe(7000));
  plus50::Boot boot;
  boot.good=1;
  assert(!boot.begin(2,false));
  assert(!boot.begin(2,true));
  assert(!boot.begin(2,true));
  assert(boot.begin(2,true));
  assert(boot.canReturn(1)&&!boot.canReturn(2));
  assert(!boot.begin(1,true));
  plus50::Pulse p;
  p.push(100,true);p.push(200,true);p.push(600,true);
  assert(p.bpm==120);
  p.push(4200,false);assert(!p.bpm);
  uint8_t data[]={0xbe,0xef,0x92};
  assert(plus50::crc(data)&&plus50::word(data)==-16657);
  data[1]^=1;assert(!plus50::crc(data));
  struct {std::array<uint8_t,16> bands{}; unsigned timestamp=100;uint8_t volume=10;bool beat=false;} d;
  plus50::calibrate=200;
  for(int i=0;i<200;i++)plus50::analyse(d);
  assert(plus50::floorLevel==16);
  d.bands.fill(116);plus50::low=200;plus50::high=50;
  plus50::analyse(d);
  assert(!d.volume&&d.bands[0]==200&&d.bands[6]==100&&d.bands[15]==50);
}
