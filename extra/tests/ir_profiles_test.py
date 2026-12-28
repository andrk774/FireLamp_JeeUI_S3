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
}
'''
deps=next(p for p in (root/'.pio/libdeps').glob('*/ArduinoJson/src') if p.is_dir())
with tempfile.TemporaryDirectory() as td:
    exe=Path(td)/'profiles'
    subprocess.run(['g++','-std=c++17','-I'+str(root/'src'),'-I'+str(deps),'-x','c++','-','-o',exe],input=source,text=True,check=True)
    subprocess.run([exe],check=True)
