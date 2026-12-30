"""Compile the real startup sequence for three profiles and exercise the alarm scheduler."""
from pathlib import Path
import subprocess
import tempfile

tests = Path(__file__).resolve().parent
root = tests.parents[1]
deps = root / '.pio/libdeps'
headers = next((deps / env / 'ArduinoJson/src' for env in ('esp32S3_16MiB', 'esp32')
                if (deps / env / 'ArduinoJson/src/ArduinoJson.h').is_file()), None)
if headers is None:
    raise SystemExit('Install the normal PlatformIO project dependencies first')


def run(source, *flags):
    with tempfile.TemporaryDirectory() as temp:
        target = Path(temp) / 'startup'
        subprocess.run(['g++', '-std=c++17', '-Wall', '-Wextra', '-Wno-unused-parameter', '-Wno-unused-function', '-Wno-unused-variable',
                        '-I' + str(headers), '-I' + str(tests / 'pro_stubs'), '-I' + str(tests),
                        *flags, '-x', 'c++', '-', '-o', target], input=source, text=True, check=True)
        subprocess.run([target], check=True, env={'TZ': 'UTC'})


clock = (root / 'src/verified_clock.cpp').read_text(encoding='utf-8')
clock = '\n'.join(line for line in clock.splitlines() if not line.startswith('#include'))
rtc = (root / 'src/modules/sensors/rtc_clock.cpp').read_text(encoding='utf-8')
rtc = rtc[rtc.index('bool RTC_Clock::init()'):rtc.index('void RTC_DS32::get_tm(')]
rtc = rtc.replace('std::time(nullptr)', '(wallMs/1000)').replace('std::time({})', '(wallMs/1000)')
clock_fixture = (tests / 'verified_clock.cpp.in').read_text(encoding='utf-8')
run(clock_fixture.replace('// PRODUCTION_MODULE', clock + '\n' + rtc))

# Exercise the exact /state JSON fields in synchronized and unset states.
health = (root / 'src/health.hpp').read_text(encoding='utf-8')
api = health[health.index('inline std::atomic<unsigned> timeSource'):health.index('\n}\n#ifdef FIRELAMP_PRO', health.index('inline void clockStatus'))]
api = api.replace('time(nullptr)', 'wall')
fixture = r'''
#include "../../src/clock_policy.hpp"
#include <ArduinoJson.h>
#include <atomic>
#include <cassert>
#include <cstdio>
#include <cstdlib>
static time_t wall=0;
static int syncState=0;
constexpr int SNTP_SYNC_STATUS_COMPLETED=1;
int esp_sntp_get_sync_status(){return syncState;}
int64_t esp_timer_get_time(){return 12000000;}
''' + api + r'''
int main(){
    JsonDocument doc;
    clockStatus(doc.to<JsonObject>());
    assert(!doc["clockSynced"].as<bool>()&&doc["clockOrigin"]=="none"&&doc["utcOffsetMin"].isNull());
    wall=1710053999;
    setenv("TZ","EST5EDT,M3.2.0,M11.1.0",1);tzset();
    clockStatus(doc.to<JsonObject>());
    assert(doc["clockOrigin"]=="system"&&!doc["clockSynced"].as<bool>()&&doc["utcOffsetMin"]==-300);
    clockChecked(1);
    clockStatus(doc.to<JsonObject>());
    assert(doc["clockOrigin"]=="RTC"&&doc["clockSynced"]==true&&doc["clock_s"]==wall);
    ++wall;
    syncState=SNTP_SYNC_STATUS_COMPLETED;
#ifdef FIRELAMP_PRO
    clockStatus(doc.to<JsonObject>());
    assert(doc["clockOrigin"]=="RTC"); // no direct SNTP publication
    clockChecked(2);
#endif
    clockStatus(doc.to<JsonObject>());
    assert(doc["clockOrigin"]=="NTP"&&doc["clockSynced"]==true&&doc["utcOffsetMin"]==-240);
    puts("Clock API: unknown, unsynchronized, RTC, NTP, DST transition passed");
}
'''
for flags in ([], ['-DFIRELAMP_PRO']):
    run(fixture, *flags)

module = (root / 'src/main.cpp').read_text(encoding='utf-8')
module = '\n'.join(line for line in module.splitlines() if not line.startswith('#include "'))
boot = Path(__file__).with_suffix('.cpp.in').read_text(encoding='utf-8')
for flags in ([], ['-DFIRELAMP_LITE'], ['-DFIRELAMP_PRO']):
    run(boot.replace('// PRODUCTION_MODULE', module), *flags)

# Reuse the existing host fixtures, including the actual studio_api.hpp implementation.
# Model the externally observable effect of the sleep timer, power(false), at the
# beginning or end of the scheduler's iteration. There is no simulated wall clock drift.
stubs = (tests / 'studio_api_test.cpp').read_text(encoding='utf-8').split('int main(')[0]
stubs = stubs.replace('int lastBri=', 'bool powered=false,deferPower=false;unsigned wakes=0;int lastBri=')
stubs = stubs.replace('  if(type==evt::lamp_t::brightness)', '''
  if(type==evt::lamp_t::pwron){if(!deferPower)powered=true;++wakes;}
  if(type==evt::lamp_t::pwroff)powered=false;
  if(type==evt::lamp_t::brightness)''')
stubs = stubs.replace('bool getPwr(){return true;}', 'bool getPwr(){return powered;}')
stubs = stubs.replace('#define Preferences MemoryPrefs', '''
static time_t wall=1773212400; // 07:00 UTC
#define time(ignored) wall
#define Preferences MemoryPrefs''')
run(stubs + r'''
int main(){
  using namespace studio;
  for(bool sleepFirst: {true,false}){
    time_t epoch=time(nullptr);
    std::tm stamp{};
    localtime_r(&epoch,&stamp);
    alarmConfig.minute=stamp.tm_hour*60+stamp.tm_min;
    alarmConfig.days=127;
    alarmConfig.duration=20;
    calendar.catchUp=1;
    wakes=0;lastDay=-1;nowMs=500000;powered=true;rising=false;
    if(sleepFirst)powered=false;
    tick();
    assert(wakes==1&&powered&&rising);
    if(!sleepFirst)powered=false;
    nowMs+=4000;
    tick();
    assert(wakes==1&&rising==sleepFirst&&powered==sleepFirst);
  }
  puts("Alarm coinciding with sleep: both scheduler orders tested, no repeated wake");
  // A late clock sync should catch up the ramp, but the queued power event
  // still needs time to reach the lamp task. Exercise millis() rollover too.
  alarmConfig.target=90;lastDay=-1;wakes=0;nowMs=UINT32_MAX-500;
  wall+=60;powered=false;deferPower=true;
  tick();assert(wakes==1 && rising && lastBri==5);
  nowMs+=1000;tick();assert(rising);
  powered=true;nowMs+=299000;wall+=300;tick();
  assert(wakes==1 && rising && lastBri==27);
  powered=false;tick();assert(!rising);

  // A dawn preempts live input even when the sender never releases it.
  wall+=86400-360;powered=true;deferPower=false;
  assert(request(R"({"op":"live","w":1,"h":1,"rgb":"ffffff"})")==200);
  tick();assert(rising && !live && !painted);
  nowMs+=1200000;wall+=1200;tick();
  JsonDocument state;
  status(state.to<JsonObject>());
  assert(state["source"]=="effect" && !rising && wakes==2);
  puts("Late wake, delayed power, manual stop and live-to-dawn handover OK");
}
''')

fixtures = (tests / 'restore_test.cpp').read_text(encoding='utf-8').split('int main(')[0]
run(fixtures + (tests / 'bench_presets.cpp.in').read_text(encoding='utf-8'))

# Execute the WLED POST path with a FIFO consumer. Lamp::setSleepTimer
# only arms when the lamp is powered, even in a combined state request.
http = (root / 'src/http_api.cpp').read_text(encoding='utf-8')
start = http.index('  JsonVariantConst s = json;', http.index('static void wled_set_state('))
dispatch = http[start:http.index('  // reply with a resulting state', start)]
run(r'''
#include <ArduinoJson.h>
#include <cassert>
#include <cstdio>
#include <vector>
#define LOGD(...)
namespace evt {enum class lamp_t {brightness,effSwitchTo,pwron,pwroff,pwrtoggle,sleepTimer};}
using E=evt::lamp_t;
std::vector<int> visible_effects(){return {};}
int e2int(int n){return n;}
int brt_from255(int n){return n;}
struct Request {void send(int,const char*,const char*){assert(false);}};
bool on=false;
unsigned remaining=0;
void post_cmd(E cmd,unsigned value=0){
  if(cmd==E::pwron)on=true;
  if(cmd==E::pwroff)on=false;
  if(cmd==E::pwrtoggle)on=!on;
  if(cmd==E::sleepTimer)remaining=on?value:0;
  if(!on)remaining=0;
}
void send(const char* body){
  Request req,*request=&req;
  JsonDocument doc;
  assert(!deserializeJson(doc,body));
  JsonVariant json=doc.as<JsonVariant>();
''' + dispatch + r'''
}
int main(){
  send(R"({"on":true,"nl":{"on":true,"dur":30}})");
  assert(on && remaining==30);
  send(R"({"nl":{"on":false}})");
  assert(on && !remaining);
  send(R"({"on":false,"nl":{"on":true}})");
  assert(!on && !remaining);
  send(R"({"on":"t","nl":{"on":true}})");
  assert(on && remaining==60);
  puts("WLED power and nightlight in one request OK");
}
''')
