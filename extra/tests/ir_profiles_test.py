"""Exercise the firmware parser, NVS payload and capture window with ArduinoJson."""
from pathlib import Path
import subprocess
import tempfile

root=Path(__file__).resolve().parents[2]
api=(root/'src/ir_api.hpp').read_text()
parse=api[api.index('inline bool parse('):api.index('inline void readProfiles(')]
source=r'''
#include <cassert>
#include <ArduinoJson.h>
#include "ir_profiles.hpp"
struct IRRemote{enum class action_t{count=43};};
namespace handset {
''' + parse + r'''
}
using namespace handset;
int main(){
  static_assert(sizeof(Profiles)<3000);
  JsonDocument d;
  for(int i=0;i<3;++i)d["layout"].add(44);
  auto keys=d["keys"].to<JsonArray>();
  for(int i=0;i<132;++i){
    auto row=keys.add<JsonArray>();
    row.add(i);row.add(8);
    char code[13];snprintf(code,13,"FF0012%06X",i);
    row.add(std::string(code));
    for(int j=0;j<9;++j)row.add(42);
  }
  assert(measureJson(d)<8100);
  assert(parse(d.as<JsonVariantConst>(),profiles));
  assert(profiles.keys[131].number()==0xff0012000083ULL);
  StoredIR wire;
  profiles.enabled=128;profiles.knownOnly=true;
  wire.encode(profiles);
  Profiles current;
  assert(wire.decode(StoredIR::length,current,43));
  assert(current.keys[131].number()==profiles.keys[131].number()&&current.enabled==128&&current.knownOnly);
  assert(!permitted(current,{NEC,0xba45ff00}));
  assert(permitted(current,{Panasonic,0xff0012000083ULL}));
  assert(!permitted(current,{Panasonic,0xff0012010083ULL}));
  auto old=wire;
  memmove(old.data,wire.data+6,StoredIR::legacy);
  assert(old.decode(StoredIR::legacy,current,43)&&current.enabled==511&&!current.knownOnly);
  assert(current.keys[131].gesture[2].step[2]==42);
  old.data[0]=255;assert(!old.decode(StoredIR::legacy,current,43));
  wire.data[2]=3;assert(!wire.decode(StoredIR::length,current,43));
  wire.data[2]=2;wire.data[StoredIR::length-1]=44;
  assert(!wire.decode(StoredIR::length,current,43));
  profiles.enabled=511;profiles.knownOnly=false;
  Profiles bad;
  keys[0][2]="FF0012000001";assert(!parse(d.as<JsonVariantConst>(),bad));
  bad={};keys[0][2]="FF0012000000";keys[0][3]=43;assert(!parse(d.as<JsonVariantConst>(),bad));
  bad={};keys[0][3]=0;assert(!parse(d.as<JsonVariantConst>(),bad));
  Slot found;
  Frame f{Panasonic,0xff0012000001ULL};
  armed=true;armedAt=0xfffffff0u;
  assert(capture(f,100,found)&&!armed&&learnedSeq==1&&!found.type);
  assert(!capture(f,101,found)&&found.matches(f));
  assert(learnedSeq==1);
  armed=true;armedAt=1;
  assert(!capture(f,15001,found));
  assert(!startLearning(999));
  online=true;
  assert(startLearning(0xfffffff0u)); auto owner=session;
  assert(!startLearning(1)&&!cancelLearning(owner+1)&&armed);
  assert(capture(f,100,found,true)&&armed);
  Pulses sample;sample.add(2400);
  assert(capture(f,200,found,false,&sample)&&!armed&&learnedSession==owner);
  assert(trace.n==1&&trace.t[0]==2400);
  assert(startLearning(201)&&!cancelLearning(owner)&&armed);
  assert(cancelLearning(session)&&!armed);
  assert(!capture(f,255,found,true)&&heldMs==55);
  for(int i=0;i<12;++i)capture(f,500+i*300,found);
  assert(intervalMs==300&&recent[(presses-8)%8].at==1700);
  assert(samePress({Repeat},{NEC},175)&&!samePress({Repeat},{NEC},176));
  assert(!samePress({Repeat},{Sony12},45));
  assert(samePress({Sony20,9},{Sony20,9},45)&&!samePress({Sony20,9},{Sony20,9},110));
  assert(!samePress({RC5,7,false},{RC5,7,true},30));
}
'''
deps=next(p for p in (root/'.pio/libdeps').glob('*/ArduinoJson/src') if p.is_dir())
with tempfile.TemporaryDirectory() as td:
    exe=Path(td)/'profiles'
    subprocess.run(['g++','-std=c++17','-I'+str(root/'src'),'-I'+str(deps),'-x','c++','-','-o',exe],input=source,text=True,check=True)
    subprocess.run([exe],check=True)

    replay=Path(td)/'replay'
    subprocess.run(['g++','-std=c++17','-I'+str(deps),root/'extra/ir_replay.cpp','-o',replay],check=True)
    import json
    us=[9000,4500]
    for i in range(32):
        us.extend((560,1680 if 0xBA45FF00 & (1<<i) else 560))
    us.append(560)
    def run(payload,ok):
        result=subprocess.run([replay],input=payload,capture_output=True,text=True)
        if ok:
            assert result.returncode==0 and result.stdout=='NEC BA45FF00\n',result
        else:
            assert result.returncode!=0,result
    run(json.dumps(dict(protocol='NEC',hex='BA45FF00',us=us)),True)
    run('us\r\n'+'\r\n'.join(map(str,us)),True)
    run('us\n-45',False)
    run(json.dumps(dict(protocol='LG',us=us)),False)
    run(json.dumps(dict(us=us[:-1])),False)
