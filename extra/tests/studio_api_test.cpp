#include <ArduinoJson.h>
#include <array>
#include <cassert>
#include <memory>
#include <mutex>
#include <string_view>
#include <vector>
#include <cstdio>
#include <ctime>
#include <algorithm>
#include <cstdlib>

uint32_t nowMs=500;
uint32_t millis(){return nowMs;}
struct CRGB {
  unsigned char r,g,b;
  CRGB(unsigned red=0,unsigned green=0,unsigned blue=0):r(red),g(green),b(blue){}
};
template<typename T> struct LedFB {
  T pixels[32]{};
  unsigned w() const{return 8;}
  unsigned h() const{return 4;}
  T& at(unsigned x,unsigned y){assert(x<w()&&y<h());return pixels[y*w()+x];}
};
struct AsyncWebServerRequest {
  int code=0;
  std::vector<uint8_t> data;
  size_t write(const uint8_t* ptr,size_t n){data.assign(ptr,ptr+n);return n;}
  size_t write(uint8_t v){data.push_back(v);return 1;}
  void addHeader(const char*,const char*){}
  AsyncWebServerRequest* beginResponseStream(const char*){return this;}
  void send(AsyncWebServerRequest*){code=200;}
  void send(int c,const char* =nullptr,const char* =nullptr){code=c;}
};
enum {HTTP_GET,HTTP_POST,TASK_FOREVER};
struct AsyncCallbackJsonWebHandler{
  using Handler=void(*)(AsyncWebServerRequest*,JsonVariant&);
  Handler callback;
  int method=-1,limit=0;
  AsyncCallbackJsonWebHandler(std::string_view path,Handler fn):callback(fn){assert(path=="/studio");}
  void setMethod(int value){method=value;}
  void setMaxContentLength(int value){limit=value;}
};
struct Task;
std::unique_ptr<Task> ts;
struct Task {
  void (*callback)();
  Task(int ms,int repeat,void (*fn)(),std::unique_ptr<Task>* scheduler,bool enabled):callback(fn){
    assert(ms==250 && repeat==TASK_FOREVER && enabled);
    scheduler->reset(this);
  }
};
struct Server{
  AsyncCallbackJsonWebHandler* post=nullptr;
  void (*get)(AsyncWebServerRequest*)=nullptr;
  void addHandler(AsyncCallbackJsonWebHandler* handler){post=handler;}
  void on(std::string_view path,int method,void (*fn)(AsyncWebServerRequest*)){
    assert(path=="/frame" && method==HTTP_GET);
    get=fn;
  }
};
struct {Server server;} embui;
namespace evt {enum class lamp_t {demo,effSwitchTo,brightness,pwron,pwroff};}
enum class effect_t {empty,dawn,other};
int lastBri=0,selected=0;
void post_cmd(evt::lamp_t type,int value=0){
  if(type==evt::lamp_t::brightness)lastBri=value;
  if(type==evt::lamp_t::effSwitchTo)selected=value;
}
struct Item {struct {bool hidden=false;}flags;effect_t eid=effect_t::other;};
struct Param{
  int getVal()const{return 4;}
  int getMin()const{return 1;}
  int getMax()const{return 5;}
  const char* getTitle()const{return "Speed";}
};
struct Worker {
  std::array<Item,1> getEffectsList(){return {};}
  void setControlValue(int,int){}
  template<class F>bool studioControls(unsigned id,F fn){return id==2 && fn(std::array<Param,1>{});}
};
struct {
  Worker effwrkr;
  bool getPwr(){return true;}
  int getBrightnessScale(){return 100;}
} myLamp;
#include <map>
#include <string>
#include <cstring>
#include "pro_stubs/Preferences.h"
struct MemoryPrefs {
  static inline std::map<std::string,std::vector<uint8_t>> files;
  static inline bool fail=false;
  bool begin(const char*,bool){return true;}
  size_t getBytes(const char* name,void* p,size_t n){
    if(!files.count(name)||files.at(name).size()!=n)return 0;
    std::memcpy(p,files.at(name).data(),n);return n;
  }
  size_t putBytes(const char* name,const void* p,size_t n){
    if(fail)return 0;
    const auto* bytes=static_cast<const uint8_t*>(p);
    files[name].assign(bytes,bytes+n);return n;
  }
};
#define Preferences MemoryPrefs
#include "../../src/studio_api.hpp"
#undef Preferences

int request(const char* json){
  JsonDocument doc;
  assert(!deserializeJson(doc,json));
  JsonVariant v=doc.as<JsonVariant>();
  AsyncWebServerRequest r;
  studio::command(&r,v);return r.code;
}
int main(){
  using namespace studio;
  using studio::Remote;
  assert(studio::change(0,Remote::red)==0xff0000);
  assert(studio::change(0xff00ff,Remote::greenUp)==0xff10ff);
  assert(studio::change(0x000003,Remote::blueDown)==0);
  assert(studio::change(0xfe0201,Remote::redUp)==0xff0201);
  assert(request(R"({"op":"show","mode":9,"variant":0,"period":100,"hold":2,"color":"aaffe0","reverse":false})")==422);
  assert(request(R"({"op":"show","mode":5,"variant":0,"period":100,"hold":2,"color":"ffaa00","reverse":false,"w":256,"h":64})")==422);
  assert(request(R"({"op":"show","mode":5,"variant":0,"period":100,"hold":2,"color":"ffaa00","reverse":false,"w":2,"h":1,"rgb":"ff00000000ff"})")==200);
  LedFB<CRGB> testFrame;
  compose(testFrame);assert(testFrame.at(7,3).r==255);
  nowMs+=100;compose(testFrame);assert(testFrame.at(0,0).b==255);
  assert(request(R"({"op":"endShow"})")==200);assert(!painted);
  show12::Show recipe;recipe.start=UINT32_MAX-10;
  uint8_t bands[16]={255};
  for(unsigned mode=1;mode<=8;mode++){
    recipe.mode=mode;
    for(unsigned v=0;v<40;v++){
      recipe.variant=v;assert(recipe.valid());
      for(unsigned i=0;i<256;i++)
        recipe.pixel(i%16,i/16,16,16,1000,bands,{},nullptr,0,0);
    }
  }
  recipe.mode=4;recipe.period=100;recipe.hold=1;
  assert(recipe.pixel(0,3,8,4,150,bands,{},nullptr,0,0).r==255);
  assert(recipe.pixel(0,0,8,4,150,bands,{},nullptr,0,0).r==0);
  assert(recipe.finished(4200));recipe.reverse=true;
  assert(recipe.pixel(0,0,8,4,150,bands,{},nullptr,0,0).r==255);
  recipe.mode=8;assert(!recipe.finished(950)&&recipe.finished(1000));
  assert(request(R"({"op":"paint","w":1,"h":1,"rgb":"ffXX00"})")==422);
  assert(request(R"({"op":"paint","w":33,"h":1,"rgb":"ffffff"})")==422);
  assert(request(R"({"op":"paint","w":1,"h":1})")==422);
  assert(request(R"({"op":"live","w":1,"h":1,"rgb":"ffffff"})")==200);
  nowMs+=3001;tick();assert(!painted);
  assert(request(R"({"op":"paint","w":2,"h":1,"rgb":"ff00000000ff"})")==200);
  LedFB<CRGB> frame;
  compose(frame);assert(frame.at(3,3).r==255 && frame.at(4,0).b==255);
  assert(request(R"({"op":"reel","w":1,"h":1,"ms":100,"n":2,"pixels":"e003"})")==200);
  compose(frame);assert(frame.at(0,0).r==255);
  nowMs+=100;compose(frame);assert(frame.at(0,0).b==255);
  assert(request(R"({"op":"reel","w":32,"h":32,"ms":100,"n":4,"pixels":"11"})")==422);
  assert(request(R"({"op":"ticker","w":2,"h":1,"ms":100,"n":3,"ink":"00ff00","pixels":"80"})")==200);
  compose(frame);assert(frame.at(0,0).g==255 && frame.at(7,0).g==0);
  nowMs+=100;compose(frame);assert(frame.at(0,0).g==0);
  assert(request(R"({"op":"endLoop"})")==200 && !painted);
  assert(request(R"({"op":"paint","w":2,"h":1,"rgb":"ff00000000ff"})")==200);
  compose(frame);
  AsyncWebServerRequest previewRequest;
  preview(&previewRequest);capture(frame);preview(&previewRequest);
  assert(previewRequest.data.size()==2+8*4*3 && previewRequest.data[2]==255);
  nowMs+=2500;capture(frame);assert(!watching);
  assert(request(R"({"op":"zones","zones":[{"mode":0,"rgb":"ffff00","speed":3},{"mode":0,"rgb":"00ff00","speed":1}]})")==200);
  compose(frame);assert(frame.at(0,0).r==255 && frame.at(7,3).r==0 && frame.at(7,3).g==255);
  assert(request(R"({"op":"zones","zones":[]})")==422);
  assert(request(R"({"op":"set","id":2,"idx":0,"value":6})")==409);
  assert(request(R"({"op":"set","id":2,"idx":0,"value":4})")==200);
  assert(request(R"({"op":"params","id":3})")==409);
  assert(request(R"({"op":"queue","steps":[{"id":17,"sec":8,"bri":35}]})")==422);
  assert(request(R"({"op":"queue","steps":[{"id":2,"sec":2,"bri":35},{"id":2,"sec":3,"bri":88}]})")==200);
  assert(request(R"({"op":"live","w":1,"h":1,"rgb":"ffffff"})")==409);
  assert(request(R"({"op":"release"})")==200);
  nowMs=UINT32_MAX-1000;tick();assert(!painted && selected==2 && lastBri==35);
  nowMs+=1999;tick();assert(lastBri==35);
  nowMs++;tick();assert(lastBri==88);
  nowMs+=3000;tick();assert(!studio::count);
  // A disconnected sender may never explicitly release its last frame.
  assert(request(R"({"op":"live","w":1,"h":1,"rgb":"ffffff"})")==200);
  assert(request(R"({"op":"queue","steps":[{"id":2,"sec":2,"bri":35}]})")==200);
  tick();nowMs+=30000;tick();
  JsonDocument afterQueue;
  status(afterQueue.to<JsonObject>());
  assert(afterQueue["source"]=="effect" && !live);
  assert(request(R"({"op":"alarm","minute":1440,"target":20,"days":1,"duration":5})")==422);
  assert(request(R"({"op":"alarm","minute":420,"target":75,"days":2,"duration":20})")==200);
  assert(alarmConfig.matches(1,420)&&!alarmConfig.matches(0,420));
  assert(alarmConfig.brightness(0)==1&&alarmConfig.brightness(600000)==38&&alarmConfig.brightness(1200000)==75);
  assert(request(R"({"op":"stop"})")==200 && !refreshFrame());
  assert(request(R"({"op":"calendar","awayFrom":20270102,"awayTo":20270103,"catchUp":7,"skip":false})")==200);
  auto writes=alarmWrites;
  assert(request(R"({"op":"calendar","awayFrom":20270102,"awayTo":20270103,"catchUp":7,"skip":false})")==200);
  assert(writes==alarmWrites);
  assert(request(R"({"op":"calendar","awayFrom":20270104,"awayTo":20270103,"catchUp":1,"skip":false})")==422);
  assert(!Calendar::dateValid(20270229) && !Calendar::dateValid(20271131) && Calendar::dateValid(20280229));
  assert(calendar.ready(alarmConfig,1,427,20270104,4,3));
  assert(!calendar.ready(alarmConfig,1,428,20270104,4,3));
  assert(!calendar.ready(alarmConfig,1,420,20270104,4,4));
  assert(!calendar.ready(alarmConfig,1,420,20270102,2,1));
  assert(!calendar.ready(alarmConfig,1,420,20270104,4,5));
  assert(request(R"({"op":"set","id":2,"idx":0,"value":4,"previous":2})")==409);
  assert(request(R"({"op":"set","id":2,"idx":0,"value":4,"previous":4})")==200);
  assert(request(R"({"op":"collection","revision":1,"ids":[2,2]})")==422);
  assert(request(R"({"op":"collection","revision":1,"ids":[2]})")==200);
  assert(request(R"({"op":"collection","revision":1,"ids":[]})")==409);
  assert(request(R"({"op":"schedule","revision":1,"minute":420,"target":20,"days":0,"duration":5,"awayFrom":0,"awayTo":0,"catchUp":5,"skip":false})")==409);
  assert(request(R"({"op":"schedule","revision":3,"minute":421,"target":20,"days":0,"duration":5,"awayFrom":0,"awayTo":0,"catchUp":5,"skip":true})")==200);
  assert(alarmRevision==4 && alarmConfig.minute==421 && calendar.skip);
  MemoryPrefs::fail=true;
  assert(request(R"({"op":"schedule","revision":4,"minute":12,"target":20,"days":0,"duration":5,"awayFrom":0,"awayTo":0,"catchUp":5,"skip":false})")==507);
  assert(alarmRevision==4 && alarmConfig.minute==421 && calendar.skip && alarmError);
  MemoryPrefs::fail=false;
  assert(!claimDay(50508) && !calendar.skip && !alarmError);
  assert(claimDay(50509));
  assert(request(R"({"op":"startup","id":2,"before":0,"beforeLevel":20,"level":35})")==200);
  assert(request(R"({"op":"startup","id":0,"before":0,"beforeLevel":20,"level":35})")==409);
  lastDay=-1;alarmConfig=Alarm{};calendar=Calendar{};collection=Collection{};startup=Startup{};
  studio::start();
  auto* post=embui.server.post;
  assert(post && post->callback==command && post->method==HTTP_POST && post->limit==8192);
  assert(embui.server.get==preview && ts && ts->callback==tick);
  assert(lastDay==50509 && !claimDay(50509) && alarmConfig.minute==421 && !calendar.skip);
  assert(collection.size==1 && collection.ids[0]==2 && collection.revision==2);
  nowMs=4000;selected=0;tick();assert(selected==2 && lastBri==35 && !pendingStartup);
  assert(request(R"({"op":"live","w":1,"h":1,"rgb":"ffffff","personal":true})")==403);
  assert(request(R"({"op":"privacy","shared":false})")==200);
  assert(request(R"({"op":"live","w":1,"h":1,"rgb":"ffffff","personal":true})")==200);
  assert(request(R"({"op":"privacy","shared":true})")==200 && !painted && !live);
  assert(request(R"({"op":"live","w":1,"h":1,"rgb":"ff0000"})")==200);
  assert(request(R"({"op":"live","w":1,"h":1,"rgb":"0000ff","blendMs":180})")==200);
  nowMs+=90;compose(frame);assert(frame.at(0,0).r==128 && frame.at(0,0).b==128);
  nowMs+=90;compose(frame);assert(!previous && frame.at(0,0).b==255);
  assert(request(R"({"op":"live","w":1,"h":1,"rgb":"0000ff","blendMs":501})")==422);
  // Local LittleFS playback reads one source row at a time. Partial frames
  // must not replace the last complete frame.
  LittleFS.files["/animations/test.565"]={1,1,2,0xf8,0,0x07,0xe0};
  assert(request(R"({"op":"clip","file":"../test.565","ms":250})")==422);
  assert(request(R"({"op":"clip","file":"test.565","ms":5})")==422);
  assert(request(R"({"op":"clip","file":"bad.565","ms":250})")==404);
  assert(request(R"({"op":"clip","file":"test.565","ms":250})")==200);
  compose(frame);assert(frame.at(0,0).r==255);
  nowMs+=250;tick();compose(frame);assert(frame.at(0,0).g==255);
  nowMs+=250;tick();compose(frame);assert(frame.at(0,0).r==255);
  LittleFS.files["/animations/test.565"].pop_back();
  nowMs+=250;tick();assert(!painted && !clip.frames && clipError);
  LittleFS.files["/animations/small.332"]={1,1,1,0x03};
  assert(request(R"({"op":"clip","file":"small.332","ms":250,"peak":90})")==200);
  compose(frame);assert(frame.at(7,3).b==90 && !clipError);
  assert(request(R"({"op":"endLoop"})")==200 && !painted && !clipFile);

  // Reboot with every possible byte prefix of a new NVS record. No live
  // object from before the cut is used to recover the chosen schedule.
  auto before=MemoryPrefs::files;
  const auto oldRevision=alarmRevision;
  const auto oldDay=lastDay;
  assert(claimDay(oldDay+1));
  const auto saved=MemoryPrefs::files;
  const char *changed=saved.at("journal0")!=before.at("journal0")?"journal0":"journal1";
  const auto &bytes=saved.at(changed);
  for(size_t n=0;n<=bytes.size();++n){
    MemoryPrefs::files=before;
    MemoryPrefs::files[changed].assign(bytes.begin(),bytes.begin()+n);
    alarmJournal={};alarmConfig={};calendar={};lastDay=-1;alarmRevision=0;
    loadStudio();
    assert(lastDay==oldDay+int(n==bytes.size()));
    assert(alarmRevision==oldRevision+unsigned(n==bytes.size()));
    assert(alarmConfig.minute==421 && !calendar.skip);
  }
  puts("Pro API: frame, zones, controls, autonomous queue, rollover and alarm OK");
}
