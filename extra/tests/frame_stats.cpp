#include "../../src/frame_stats.hpp"
#include <cassert>
int main(){
  health::FrameWindow w;
  assert(w.p95()==0);
  for(unsigned i=1;i<=20;i++)w.record(2,i);
  assert(w.p95()==19);
  for(unsigned i=1;i<=70;i++)w.record(2,i);
  assert(w.count==64&&w.p95()==67);
  w.record(3,123456);
  assert(w.count==1&&w.id==3&&w.p95()==123456);
}
