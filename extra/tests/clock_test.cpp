#include <cassert>
#include <cstdint>
#include <cstdio>
#include <ctime>
#define LOGI(...)
constexpr std::time_t TIME_VALID_EPOCH=1600000000;
static std::time_t clockNow;
struct NightMode {
  struct {unsigned from=1320, to=360, div=4;} _cfg;
  bool _active=false;
  void _check();
};
struct {
  unsigned dim=1;
  unsigned getDimmer(){return dim;}
  void setDimmer(unsigned v){dim=v;}
} display;
static std::time_t localClockNow(){return clockNow;}
static void clockFields(std::time_t *now,std::tm *out){gmtime_r(now,out);}
#include "../../src/modules/nightmode/night_transition.ipp"
int main(){
  NightMode night;
  constexpr std::time_t day=1704067200;
  for(int m=0;m<2880;++m){
    clockNow=day+(m+720)*60;
    night._check();
    const bool dark=(m>=600&&m<1080)||(m>=2040&&m<2520);
    assert(night._active==dark && display.dim==(dark?4:1));
  }
  night._cfg.from=600;night._cfg.to=780;
  for(int m=0;m<1440;++m){
    clockNow=day+m*60;
    night._check();
    assert(night._active==(m>=600&&m<780));
  }
  clockNow=day+600*60;
  night._check();
  assert(night._active);
  clockNow=0;
  night._check();
  assert(!night._active&&display.dim==1);
  puts("Clock: midnight, daytime, lost clock and millis rollover OK");
}
