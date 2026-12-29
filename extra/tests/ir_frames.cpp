#include <cassert>
#include <vector>
#include "../../src/ir_frames.hpp"
using namespace handset;
Pulses distance(unsigned m,unsigned s,uint64_t v,int bits,int u=560){
  Pulses p;p.add(m);p.add(s);
  for(int i=0;i<bits;++i){
    p.add(u);p.add(u*((v>>(bits==28?bits-i-1:i))&1?3:1));
  }
  p.add(u);return p;
}
void manchester(Pulses &p,unsigned word,bool six){
  bool mark=true;
  int len=0;
  for(int i=six?20:13;i>=0;i--){
    bool one=(word>>i)&1;
    for(bool value:{six?one:!one,six?!one:one}){
      if(!six&&i==13&&!value)continue;
      if(value!=mark){
        if(len)p.add(len);
        len=0;mark=value;
      }
      len+=six?(i==16?888:444):889;
    }
  }
  if(mark)p.add(len);
}
int main(){
  auto nec=distance(9000,4500,0xBA45FF00,32);
  assert(nec.decode().legacy()==0xBA45FF00);
  assert(!nec.decode(true).type);
  for(unsigned i=0;i<nec.n;++i){
    auto test=nec;
    test.n=i;assert(!test.decode().type);
    test=nec;
    test.t[i]=1;assert(!test.decode().type);
    test=nec;
    for(unsigned j=0;j<test.n;++j)
      test.t[j]=test.t[j]*(80+(i*19+j*7)%41)/100;
    assert(test.decode().legacy()==0xba45ff00);
  }
  assert(!distance(9000,4500,0xBA44FF00,32).decode().type);
  assert(distance(4500,4500,0xBA45E0E0,32).decode().type==Samsung);
  assert(distance(8500,4250,0x8801236,28).decode().type==LG);
  assert(distance(3456,1728,0x030201004004ULL,48,432).decode().type==Panasonic);
  for(int n:{12,15,20}){
    Pulses p;p.add(2400);
    for(int i=0;i<n;i++){p.add(600);p.add(i==7?1200:600);}
    assert(p.decode().value==128);
  }
  Pulses repeat;repeat.add(9000);repeat.add(2250);repeat.add(560);
  assert(repeat.decode().type==Repeat);
  assert(!distance(3456,1728,0x040201004004ULL,48,432).decode().type);
  assert(!distance(8500,4250,0x8801237,28).decode().type);
  for(unsigned v=0;v<2048;++v){
    Pulses extended;
    manchester(extended,0x2800|(v&2047),false);
    assert(extended.decode().value==((v&2047)|2048)&&extended.decode().toggle);
    Pulses p;manchester(p,0x3000|v,false);
    assert(p.decode().legacy()==(0x52430000|v));
    Pulses q;q.add(2666);q.add(889);manchester(q,0x110000|v,true);
    assert(q.decode().type==RC6&&q.decode().toggle&&q.decode().value==v);
  }
  Slot s;s.type=NEC;s.gesture[0].step[0]=1;s.gesture[1].step[0]=2;s.gesture[2].step[0]=3;
  Gesture g;std::vector<int> calls;
  auto run=[&](Sequence seq,bool){calls.push_back(seq.step[0]);};
  g.press(s,10,false,run);g.tick(380,run);
  g.press(s,500,false,run);g.press(s,715,false,run);g.tick(1000,run);
  for(int i=0;i<8;++i)g.press(s,1500+i*110,i!=0,run);
  g.tick(3000,run);
  assert((calls==std::vector<int>{1,2,3}));
}
