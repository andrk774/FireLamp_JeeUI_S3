#pragma once
#include <atomic>
#include <cstdint>
#include <algorithm>
namespace firelamp {
inline std::atomic<int> download{-1};
enum class Phase {idle,fetch,verify,reboot,failed};
inline std::atomic<Phase> phase{Phase::idle};
inline const char* stage(){
  static constexpr const char* labels[]={"idle","download","verify","reboot","failed"};
  return labels[unsigned(phase.load())];
}
// 5 V INA226 rail. A bad reading or a gap starts a new five-sample window.
class Rail {
  uint32_t mv[5]{},last=0;
  unsigned count=0,next=0;
  std::atomic<uint32_t> verified{0};
public:
  std::atomic<bool> required{false};
  void sample(uint32_t now,uint32_t reading){
    if(!required || reading<4750 || reading>5250 || now-last>2500){
      verified=0;count=next=0;
    }
    last=now;
    if(!required || reading<4750 || reading>5250)return;
    mv[next]=reading;next=(next+1)%5;
    if(count<5)++count;
    auto range=std::minmax_element(mv,mv+5);
    verified=count==5 && *range.second-*range.first<=150?now:0;
  }
  bool safe(uint32_t now)const{
    auto at=verified.load();
    return !required || (at && now-at<=2500);
  }
};
inline Rail rail;
struct DownloadIndicator {
  DownloadIndicator(){phase=Phase::fetch;download=0;}
  ~DownloadIndicator(){download=-1;if(phase!=Phase::reboot)phase=Phase::failed;}
  void show(size_t n,size_t total){if(total)download=int(100*n/total);}
};
}
