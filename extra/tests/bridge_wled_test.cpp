// Real ArduinoJson and bridge_wled.hpp. Flash, canvas and events stay in RAM.
#include <ArduinoJson.h>
#include <map>
#include <string>
#include <mutex>
#include <atomic>
#include <cassert>
#include <algorithm>
#include "pro_stubs/Preferences.h"
#include "bridge_logic.hpp"
#include "studio_logic.hpp"
using String=std::string;
namespace evt { enum class lamp_t {brightness}; }
enum class effect_t { valid=42 };
namespace bridge { bool visible(int id){return id==42;} }
namespace studio {
std::mutex imageMutex,scheduleMutex;
bool painted=false,segmented=false,rising=false,live=false;
unsigned indexNext{},count{};
struct {unsigned mode;} show{};
Zone zones[2];
}
static uint32_t nowMs=100;
uint32_t millis(){return nowMs;}
static int light=0;
void post_cmd(evt::lamp_t,int v){light=v;}
int effect_to_wled_idx(effect_t effect){return effect==effect_t::valid?4:0;}
int brt_to255(int v){return v;}
struct Lamp {
  struct Worker {effect_t getCurrentEffectNumber(){return effect_t::valid;}} effwrkr;
  int getBrightness(){return 128;}
  bool getPwr(){return true;}
} myLamp;
struct Display {
  Display* getCanvas(){return this;}
  unsigned width=16;
  unsigned w(){return width;}
} display;
struct MemoryPrefs {
  inline static std::map<String,String> files;
  inline static int writes=0;
  bool begin(const char*,bool){return true;}
  String getString(const String &key,const char*){return files[key];}
  size_t putString(const String &key,const String &value){++writes;files[key]=value;return value.size();}
};
#define Preferences MemoryPrefs
#include "bridge_wled.hpp"
#undef Preferences
int main(){
  using namespace wledPro;
  JsonDocument state;
  assert(slot(8,false,state)==404);
  assert(slot(9,true,state)==400 && slot(0,false,state)==400);
  assert(!slot(2,true,state));
  assert(!slot(2,false,state));
  assert(state["seg"][0]["fx"]==4 && state["bri"]==128 && state["on"]==true);
  assert(slot(2,true,state)==409);
  state.clear();
  nowMs+=3100;
  assert(!slot(2,true,state)&&MemoryPrefs::writes==1);
  auto splitRequest=[&](const char *json){
    assert(!deserializeJson(state,json));
    return split(state.as<JsonArrayConst>());
  };
  assert(!splitRequest(R"([{"id":0,"col":[[0,1,2]]},{"id":0,"col":[[1,2,3]]}])"));
  assert(!splitRequest(R"([{"id":0,"col":[[0,1,2]]},{"id":1,"col":[[1,-2,3]]}])"));
  assert(!splitRequest(R"([{"id":0,"col":[[0,1,2]]},{"id":1,"fx":3,"col":[[1,2,3]]}])"));
  assert(!studio::painted);
  assert(splitRequest(R"([{"id":1,"fx":2,"sx":255,"col":[[77,55,34]]},{"id":0,"col":[[3,2,1]]}])"));
  assert(studio::painted && studio::segmented);
  assert(studio::zones[1].speed==8&&studio::zones[0].rgb[1]==2);
  state.clear();nowMs+=3100;
  assert(!slot(3,true,state));
  assert(!slot(3,false,state));
  assert(state["seg"][1]["sx"]==255&&state["seg"][1]["col"][0][2]==34);
  assert(split(state["seg"].as<JsonArrayConst>()));
  display.width=1;
  assert(!split(state["seg"].as<JsonArrayConst>()));
  fade.begin(nowMs,0,255,20);
  nowMs+=1000;tick();assert(light==127);
  nowMs+=1000;tick();assert(light==255);
  MemoryPrefs::files["slot1"]=R"({"on":false,"bri":200,"native":65534})";
  assert(slot(1,false,state)==409);
}
