"""Exercise competing POST handlers, memory-backed NVS, and live traces."""
from pathlib import Path
import subprocess
import tempfile

root=Path(__file__).resolve().parents[2]
api=(root/'src/ir_api.hpp').read_text().split('namespace handset {',1)[1]
stubs=(root/'extra/tests/gear_api.cpp.in').read_text()
http=stubs[stubs.index('struct AsyncWebServerRequest'):stubs.index('struct AsyncCallbackJsonWebHandler')]
http=http.replace('const char* =nullptr){code=n;}', 'const std::string& =""){code=n;}')
test=r'''
#include <ArduinoJson.h>
#include <cassert>
#include <thread>
#include <memory>
#include <string>
#include "ir_profiles.hpp"
struct IRRemote {enum class action_t{count=43};};
namespace gear{
  bool childLocked=false;
  std::mutex stateMutex;
  unsigned keyCount=1;
  struct Key {uint32_t code; const char *label;} keys[]={{42,"test"}};
}
uint32_t millis(){return 123;}
struct String:std::string{
  using std::string::string;
  String(std::string s):std::string(s){}
  String operator+(unsigned n){return std::string(*this)+std::to_string(n);}
  String operator+(const char* s){return std::string(*this)+s;}
};
struct Preferences{
  static inline int writes=0;
  static inline bool failed=false;
  static inline std::atomic<bool> during{false},waiting{false},attempt{false};
  bool begin(const char*){return true;}
  unsigned putBytes(const char*,void*,unsigned n){
    ++writes;
    if(during){
      waiting=true;
      while(!attempt)std::this_thread::yield();
    }
    return failed?0:n;
  }
};
''' + http+'namespace handset {'+api.split('inline void setupApi()')[0]+r'''
}
using namespace handset;
int post(const char *body){
  JsonDocument d;assert(!deserializeJson(d,body));
  auto b=d.as<JsonVariant>();AsyncWebServerRequest req;
  writeProfiles(&req,b);return req.code;
}
// Start a second worker after the NVS hook has reached the actual putBytes
// call. It must see an all-old or all-new Slot, not a partially copied macro.
void raceSave(bool success){
  const char* update=R"({"version":2,"layout":[17,24,44],"keys":[[0,1,"BA45FF00",11,12,13,14,15,16,17,18,19]]})";
  Slot before,after;
  const Frame key{NEC,0xba45ff00};
  assert(!capture(key,500,before));
  Preferences::failed=!success;
  Preferences::during=true;
  Preferences::waiting=false;
  Preferences::attempt=false;
  std::atomic<bool> busy{false};
  std::thread press([&]{
    while(!Preferences::waiting)std::this_thread::yield();
    // Verify the writer is still inside its protected section.
    if(guard.try_lock())guard.unlock();else busy=true;
    Preferences::attempt=true;
    assert(!capture(key,800,after));
  });
  const int code=post(update);
  press.join();
  assert(busy && code==(success?200:507));
  assert(version==(success?3u:2u));
  for(unsigned j=0;j<9;++j){
    assert(before.gesture[j/3].step[j%3]==j+1);
    assert(after.gesture[j/3].step[j%3]==j+(success?11:1));
  }
  Preferences::during=false;
  Preferences::failed=false;
}
void interrupted(){
  // Every strict prefix of the *new* wire image is rejected, even the prefix
  // whose byte count matches the legacy record. No live profile is published.
  StoredIR stored;stored.encode(profiles);
  for(size_t cut=0;cut<StoredIR::length;cut++){
    StoredIR shortWrite{};
    memcpy(shortWrite.data,stored.data,cut);
    Profiles scratch{};
    assert(!shortWrite.decode(cut,scratch,unsigned(IRRemote::action_t::count)));
  }
  Profiles restored;
  assert(stored.decode(StoredIR::length,restored,unsigned(IRRemote::action_t::count)));
  assert(restored.keys[0].gesture[2].step[2]==19);
}
int main(){
  online=true;
  int first=0,other=0;
  std::thread a([&](){first=post(R"({"learn":true})");});
  std::thread b([&](){other=post(R"({"learn":true})");});
  a.join();b.join();
  assert((first==200&&other==409)||(first==409&&other==200));
  assert(post(R"({"learn":false,"session":2})")==409&&armed);
  const char *save=R"({"version":0,"layout":[44,44,44],"keys":[]})";
  assert(post(save)==409);
  assert(post(R"({"learn":false,"session":1})")==200&&!armed);
  Preferences::failed=true;
  assert(post(save)==507&&version==0&&profiles.layout[0]==17);
  Preferences::failed=false;
  assert(post(save)==200&&version==1&&profiles.layout[0]==44);
  assert(post(save)==409);
  assert(post(R"({"version":1,"layout":[44,44,44],"keys":[]})")==200&&Preferences::writes==2);
  assert(post(R"({"learn":true})")==200);
  Pulses sample;sample.add(9000);sample.add(4500);Slot slot;
  assert(capture({NEC,0xba45ff00},127,slot,false,&sample));
  AsyncWebServerRequest req;req.minimal=true;
  readProfiles(&req);
  JsonDocument d;
  assert(req.code==200&&!deserializeJson(d,req.out));
  assert(d["address"]==0&&d["command"]==69&&d["extended"]==false);
  assert(d["events"][0][2]=="BA45FF00"&&d["us"][0]==9000&&d["learnedSession"]==2);
  assert(post(R"({"version":1,"layout":[17,24,44],"keys":[[0,1,"BA45FF00",1,2,3,4,5,6,7,8,9]]})")==200);
  raceSave(false);
  raceSave(true);
  interrupted();
  gear::childLocked=true;
  assert(post(save)==423);readProfiles(&req);assert(req.code==423);
}
'''
with tempfile.TemporaryDirectory() as tmp:
    dep=next((root/'.pio/libdeps').glob('*/ArduinoJson/src'))
    exe=Path(tmp)/'ir-api'
    subprocess.run(['g++','-std=c++17','-pthread','-I'+str(root/'src'),'-I'+str(dep),
                    '-x','c++','-','-o',exe],input=test,text=True,check=True)
    subprocess.run([exe],check=True,timeout=30)
print('IR concurrent POST, capture, telemetry, version, child lock, NVS failures, button during commit and truncated profiles OK')
