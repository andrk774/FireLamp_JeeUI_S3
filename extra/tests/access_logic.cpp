#include "../../src/access_logic.hpp"
#include <cassert>
int main(){
  owner::Presence p;
  assert(!p.consume(2,1));
  p.arm(100);
  assert(!p.consume(103,99));
  p.arm(100);
  assert(!p.consume(102,103));
  p.arm(100);
  assert(!p.consume(30101,110));
  p.arm(UINT32_MAX-10);
  assert(p.consume(50,20));
  assert(!p.consume(51,20));
  assert(owner::readOnly("/state")&&owner::readOnly("/api/gear"));
  for(auto path:{"/ws","/update","/api","/api/gear/x","/gear.html/../update","/backup","/cmd","/config.json"})assert(!owner::readOnly(path));
}
