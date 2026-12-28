#pragma once
#include "bridge_logic.hpp"
namespace actions {
using Event=evt::lamp_t;
enum class Kind { simple, power, raw, percent, effect, demo, sleep };
struct Action { std::string_view key, alias; Event id; Kind kind=Kind::simple; };
inline constexpr Action commands[]={
  {"on","",Event::pwron,Kind::power},{"off","",Event::pwroff},{"toggle","",Event::pwrtoggle},
  {"next","",Event::effSwitchNext},{"prev","",Event::effSwitchPrev},{"rnd","",Event::effSwitchRnd},
  {"bright","bri",Event::brightness,Kind::raw},{"brtpct","brightness",Event::brightness,Kind::percent},
  {"effect","",Event::effSwitchTo,Kind::effect},{"demo","",Event::demo,Kind::demo},
  {"sleep","",Event::sleepTimer,Kind::sleep}
};
inline const Action* find(std::string_view key){
  if(!key.empty())for(auto &a:commands)if(a.key==key || a.alias==key)return &a;
  return nullptr;
}
struct Command { Event id{}; int value=0; bool numeric=false; };
template<class Visible>
bool parse(const Action& a,std::string_view v,int scale,Visible visible,Command &cmd){
  cmd={a.id,0,false};
  if(a.kind==Kind::simple)return v.empty()||v=="1"||v=="true";
  if(a.kind==Kind::power){
    if(v=="0"||v=="false"){cmd.id=Event::pwroff;return true;}
    return v.empty()||v=="1"||v=="true";
  }
  cmd.numeric=true;
  if(a.kind==Kind::demo && v.empty()){cmd.value=2;return true;}
  int limit=a.kind==Kind::percent?100:a.kind==Kind::raw?scale:a.kind==Kind::demo?1:a.kind==Kind::sleep?1440:65535;
  if(!bridge::number(v,limit,cmd.value))return false;
  if(a.kind==Kind::effect && !visible(cmd.value))return false;
  if(a.kind==Kind::percent)cmd.value=cmd.value*scale/100;
  return true;
}
}
