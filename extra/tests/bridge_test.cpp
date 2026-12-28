#include "bridge_logic.hpp"
#include "bridge_stream.hpp"
#include <cassert>
#include <iostream>
#include <random>
#include <numeric>
#include "bridge_sync.hpp"
#include "bridge_fade.hpp"
namespace evt {
enum class lamp_t {pwron,pwroff,pwrtoggle,effSwitchNext,effSwitchPrev,effSwitchRnd,
                   brightness,effSwitchTo,demo,sleepTimer};
}
#include "pro_actions.hpp"

using namespace bridge;
int main(){
  {
    uint32_t boots=registerBoot(0x01234567u);
    for(unsigned i=1;i<30;++i){
      assert((boots&65535u)==i);
      boots=registerBoot(boots);
    }
    assert(registerBoot(0xb001ffffu)==0xb001ffffu);
    assert(registerBoot(0)==0xb0010001u);
    actions::Command command;
    auto parse=[&](std::string_view key,std::string_view value){
      auto action=actions::find(key);
      return action&&actions::parse(*action,value,64,[](int id){return id==17;},command);
    };
    for(auto &a:actions::commands){
      assert(actions::find(a.key)==&a);
      if(!a.alias.empty())assert(actions::find(a.alias)==&a);
    }
    assert(!parse("", "1")&&!parse("unknown",""));
    assert(parse("on","0") && command.id==evt::lamp_t::pwroff && !command.numeric);
    assert(parse("toggle","") && !parse("toggle","99"));
    assert(parse("brtpct","50") && command.value==32 && command.numeric);
    assert(parse("brightness","50") && command.value==32);
    assert(parse("bri","64") && !parse("bright","65"));
    assert(!parse("brightness","101")&&!parse("brtpct","-1"));
    assert(parse("effect","17")&&!parse("effect","18")&&!parse("effect","17suffix"));
    assert(parse("demo","")&&command.value==2&&!parse("demo","2"));
    assert(!parse("sleep","")&&parse("sleep","1440")&&!parse("sleep","1441"));
  }
  {
    Fade fade;
    fade.begin(0xffffff00u,255,20,10);
    assert(!fade.next(0xffffff00u));
    int prior=255;
    for(unsigned t=0;t<=1000;t+=10){
      fade.next(0xffffff00u+t);assert(fade.sent<=prior);prior=fade.sent;
    }
    assert(fade.sent==20 && !fade.duration);
    fade.begin(0,0,255,30);
    assert(fade.next(1500) && fade.sent==127);
    assert(fade.next(3001) && fade.sent==255);
    assert(dissolve(1,240,0)==1&&dissolve(240,1,500)==1);
    assert(dissolve(0,255,250)==128&&dissolve(255,0,250)==128);
  }
  {
    Group members;
    Peer lamp{7,323,0xfffffffeu,0xfffffff0u,true,"kitchen"};
    assert(members.accept(lamp)&&members.leaders(20)==1);
    assert(!members.accept(lamp));
    lamp.seq=1;lamp.seen=3;
    assert(members.accept(lamp)&&members.missing==2);
    lamp.seq=0;assert(!members.accept(lamp));
    lamp.session=324;assert(!members.accept(lamp));
    lamp.id=8;assert(members.accept(lamp)&&members.leaders(10)==2);
    assert(!members.leaders(25004));
    lamp.id=7;lamp.seen=25004;assert(members.accept(lamp)&&members.leaders(25004)==1);
    assert(members.stale==3);
    for(unsigned i=1;i<12;++i){lamp.id=i+10;assert(members.accept(lamp));}
    lamp.id=500;assert(!members.accept(lamp));
    lamp.seen+=25000;assert(members.accept(lamp));
    // Exactly 100 random losses among 1000 sequential updates. The heartbeat
    // following those updates must converge even if update 1000 was lost.
    std::mt19937 rng(2026);
    std::vector<unsigned> deliveries(1000,1);
    std::fill_n(deliveries.begin(),100,0);
    for(int round=0;round<40;++round){
      std::shuffle(deliveries.begin(),deliveries.end(),rng);
      members.clear();
      lamp.seq=0;lamp.seen=500;
      assert(members.accept(lamp));
      for(unsigned i=1;i<=1000;i++){
        lamp.seq=i;lamp.seen+=500;
        if(deliveries[i-1])assert(members.accept(lamp));
      }
      lamp.seq=1001;lamp.seen+=10000;
      assert(members.accept(lamp)&&members.missing==100);
      assert(members.peers[0].seq==1001);
    }
  }
  for(int scale=1;scale<=255;++scale){
    for(int b=0;b<=scale;++b)assert(rescale(rescale(b,scale,255),255,scale)==b);
    for(int b=1;b<=255;++b)assert(rescale(b,255,scale)>=rescale(b-1,255,scale));
  }
  assert(rescale(255,0,255)==0 && rescale(-2,255,100)==0);
  int n=42;
  assert(!number("9.7",20,n) && !number("99",50,n) && !number("-1",50,n));
  assert(number("100",100,n) && n==100);
  auto control=ids(" 135, -999111555000, 7evil, --7,9.1 ,3+2,");
  auto read=ids("240"), members=ids("61");
  assert(control.size()==2 && !contains(control,7));
  auto can=[&](int64_t chat,int64_t user,const char *cmd,bool query=false){
    return allowed(chat,user,control,read,members,cmd,query);
  };
  assert(!can(-999111555000,59,"/on"));
  assert(can(-999111555000,61,"/on"));
  assert(can(240,240,"/sleep",true) && !can(240,240,"/sleep"));
  assert(can(240,240,"/effects") && !can(240,240,"/toggle"));
  assert(can(135,135,"/toggle") && !can(7,7,"/status"));
  for(unsigned channel=1;channel<=510;++channel){
    Stream s;s.reset(341,channel);
    assert(s.offset(0)==0 && s.offset(1)==(513-channel)/3);
    unsigned offset=0;
    for(unsigned i=0;i<s.seen.size();i++){
      assert(s.offset(i)==offset);
      assert(s.accept(Stream::sacn,1,100,255,i,i?170:s.first,100,500));
      offset+=i?170:s.first;
      assert(s.complete()==(offset>=341));
    }
  }
  Stream s;s.reset(171,1);
  assert(s.offset(1)==170);
  assert(s.accept(Stream::sacn,1,100,255,0,170,100,500)&&!s.complete());
  assert(!s.accept(Stream::sacn,2,10,1,1,1,101,500));
  assert(s.accept(Stream::sacn,1,100,255,1,1,105,500)&&s.complete());
  assert(s.accept(Stream::sacn,1,100,0,0,170,120,500));
  assert(!s.accept(Stream::sacn,1,100,255,0,170,121,500));
  assert(s.accept(Stream::sacn,1,100,2,0,170,122,500));
  assert(s.incomplete==1 && s.lost==1 && s.stale==1);
  assert(s.accept(Stream::sacn,2,110,5,1,1,130,500)&&!s.complete());
  assert(s.accept(Stream::ddp,3,100,15,0,90,700,500)&&!s.complete());
  assert(s.accept(Stream::ddp,3,100,1,90,81,701,500)&&s.complete());
  assert(!s.accept(Stream::ddp,3,100,2,105,81,702,500));
  assert(s.accept(Stream::ddp,3,100,3,0,171,703,500)&&s.complete());
  s.reset(171,1);
  assert(s.accept(Stream::sacn,9,100,8,0,170,11,200)&&!s.complete());
  assert(s.accept(Stream::sacn,9,100,9,1,1,12,200)&&!s.complete());
  assert(s.accept(Stream::sacn,9,100,9,0,170,13,200)&&s.complete());
  // Deterministic 10% loss. Drop every fifth final datagram, then recover.
  s.reset(171,1);
  unsigned done=0;
  for(unsigned i=0;i<100;i++){
    unsigned seq=i%256;
    assert(s.accept(Stream::sacn,1,100,seq,0,170,20*i,500)&&!s.complete());
    if(i%5){
      assert(s.accept(Stream::sacn,1,100,seq,1,1,20*i+1,500));
      done+=s.complete();
    }
  }
  assert(done==80 && s.incomplete==20);
  std::cout<<"Bridge checks OK\n";
}
