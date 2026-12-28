#pragma once
#include "plus_audio.hpp"
#include "pro_progress.hpp"
#include "gear_telemetry.hpp"
#include "mp3player.h"
#include <Wire.h>
#include <Preferences.h>
#include <ctime>
#include "evtloop.h"
#include <mutex>
extern MP3PlayerController *mp3player;
namespace plus50 {
static std::atomic<unsigned> accessories{0},shunt{100},track{0};
static std::atomic<uint32_t> ambient{0};
struct Readings {
  float die=0,x=0,y=0,lux=0,temp=0,rh=0,watts=0,amps=0,volts=0;
  unsigned co2=0,valid=0;
};
static Readings readings;
static std::mutex guard;
static bool regRead(uint8_t addr,uint8_t reg,uint8_t *buf,unsigned n){
  Wire.beginTransmission(addr);Wire.write(reg);
  if(Wire.endTransmission(false)!=0 || Wire.requestFrom(addr,size_t(n))!=n)return false;
  for(unsigned i=0;i<n;i++)buf[i]=Wire.read();
  return true;
}
static bool send2(uint8_t addr,uint8_t a,uint8_t b){
  Wire.beginTransmission(addr);Wire.write(a);Wire.write(b);return Wire.endTransmission()==0;
}
// Only a timer can be restored, never light or power. Do not write a
// countdown every minute. Persist the UTC expiry on a timer change only.
static void pollSleep(uint32_t now){
  static bool loaded=false,enabled=false;
  static int64_t due=0;
  static uint32_t observed=0;
  if(!gear::cfg[gear::timerResume]){
    if(enabled){
      Preferences p;
      if(p.begin("fl-gear",false))p.remove("sleep");
      enabled=false;loaded=false;due=0;
    }
    return;
  }
  enabled=true;
  const int64_t utc=time(nullptr);
  if(utc<1704067200 || now<4000)return;
  uint32_t minutes=myLamp.getSleepTimer();
  if(!loaded){
    Preferences p;
    if(p.begin("fl-gear",true))p.getBytes("sleep",&due,sizeof(due));
    loaded=true;
    auto left=gear::resumeSeconds(utc,due);
    if(!minutes && now<90000 && left && myLamp.getPwr()){
      // Floor to minutes so a reboot can never extend the active timer.
      if(left<60)post_cmd(evt::lamp_t::pwroff);
      else post_cmd(evt::lamp_t::sleepTimer,left/60);
      observed=now;
      return;
    }
  }
  if(observed && now-observed<3000)return;
  if(!myLamp.getPwr()||minutes>1440)minutes=0;
  int64_t next=minutes?utc+60*minutes:0;
  if(next==due || (minutes && due && std::abs(next-due)<60))return;
  Preferences p;
  if(p.begin("fl-gear",false) && p.putBytes("sleep",&next,sizeof(next))==sizeof(next))due=next;
}
// Sample the actual input on loop ticks for five seconds. No IRQ replacement
// and no pinMode changes. The event timestamps remain a separate data set.
static void pollEdges(uint32_t now){
  static int pin=-1,previous=-1;
  static uint32_t start=0;
  if(gear::traceRequested.exchange(false)){
    pin=gear::buttonPin.load();previous=-1;start=now;
    std::lock_guard<std::mutex> lock(gear::stateMutex);
    gear::traceAt=now;gear::rawCount=0;
  }
  if(pin<0)return;
  if(now-start>=5000 || pin!=gear::buttonPin.load()||pin>=SOC_GPIO_PIN_COUNT){
    pin=-1;return;
  }
  int current=digitalRead(pin);
  if(current!=previous){
    previous=current;
    std::lock_guard<std::mutex> lock(gear::stateMutex);
    if(gear::rawCount<48)gear::rawEdges[gear::rawCount++]=((now-start)<<1)|uint32_t(current!=0);
  }
}
static void poll(){
  static uint32_t sample=0,lastSlow=0;
  static unsigned old=0;
  static gear::Telemetry t;
  static bool colorReady=false,co2Ready=false;
  unsigned n=track.exchange(0);
  if(n&&mp3player)mp3player->playEffect(n);
  const uint32_t now=millis();
  pollEdges(now);
  const auto repeat=gear::repeatAt.load();
  if(repeat&&int32_t(now-repeat)>=0){
    if(gear::repeatAt.exchange(0) && !gear::childLocked){
      int which=gear::alarmTrack.load();
      if(which>0)EVT_POST_DATA(LAMP_CHANGE_EVENTS,e2int(evt::lamp_t::alarmTrigger),&which,sizeof(which));
    }
  }
  if(now-sample<100)return;
  sample=now;
  const unsigned flags=accessories.load();
  Readings r=readings;
  r.valid&=flags;
  unsigned changed=old^flags;
  for(unsigned i=0;i<5;++i)if(changed&(1u<<i))t.devices[i]=gear::Sensor{};
  uint8_t buf[9];
  if(gear::scanRequested){
    static unsigned address=8;
    static uint8_t found[16]{};
    if(address==8)std::fill_n(found,16,0);
    // An explicit user request sends one address-only probe per tick.
    Wire.beginTransmission(uint8_t(address));
    if(Wire.endTransmission()==0)found[address/8]|=1u<<(address%8);
    if(++address>119){
      std::copy_n(found,16,t.found);
      address=8;t.scanAt=now;gear::scanRequested=false;
    }
  }
  if(now-lastSlow>=1000){
    lastSlow=now;r.die=temperatureRead();
    pollSleep(now);
    if(!gear::cfg[gear::enclosure])t.cabinet=gear::Sensor{};
    else if(t.cabinet.due(now,1000)){
      bool ok=regRead(0x48,0x0f,buf,2) && (word(buf)&0xfff)==0x117 && regRead(0x48,0,buf,2);
      const int raw=ok?gear::cabinetRaw(word(buf)):-10000;
      if(raw!=-10000)t.cabinetC=raw/128.f;
      t.cabinet.update(now,raw!=-10000);
    }
    if((flags&1)&&t.devices[0].due(now,1000)){
      r.valid&=~1u;
      if((old&1)&&Wire.requestFrom(uint8_t(0x23),size_t(2))==2){
        int v=Wire.read()<<8;v|=Wire.read();r.lux=v/1.2f;r.valid|=1;
      }
      Wire.beginTransmission(0x23);Wire.write(0x10);Wire.endTransmission();
      t.devices[0].update(now,r.valid&1);
    }
    if(!(flags&2))firelamp::rail.sample(now,0);
    if((flags&2)&&t.devices[1].due(now,1000)){
      r.valid&=~2u;
      if(regRead(0x40,0xfe,buf,2)&&word(buf)==0x5449&&
         regRead(0x40,0xff,buf,2)&&(uint16_t(word(buf))>>4)==0x226&&
         regRead(0x40,1,buf,2)){
        int raw=word(buf);
        unsigned milliohms=shunt.load();
        // Reject reversed wiring and a saturated shunt instead of reporting
        // these as valid low readings. Never write the calibration register.
        if(raw>=0 && raw<32767 && milliohms && regRead(0x40,2,buf,2)&&word(buf)>=0){
          r.amps=raw*.0025f/milliohms;
          r.volts=word(buf)*.00125f;
          r.watts=r.amps*r.volts;
          r.valid|=2;
        }
      }
      firelamp::rail.sample(now,(r.valid&2)?uint32_t(r.volts*1000+.5f):0);
      t.devices[1].update(now,r.valid&2);
    }
    t.energy.update(now,r.valid&2,r.watts);
    const unsigned estimate=gear::estimateMa.load();
    if((r.valid&2)&&estimate)t.delta[t.deltas++%32]=int(std::lround(1000*r.amps))-int(estimate);
  }
  if(!(flags&16)){ambient=0;colorReady=false;}
  if((flags&16)&&t.devices[4].due(now,100)){
    bool ready=regRead(0x29,0x92,buf,1)&&(buf[0]==0x44||buf[0]==0x4d);
    uint32_t color=0;
    if(!ready)colorReady=false;
    else if(!colorReady){
      if(send2(0x29,0x81,0xeb)&&send2(0x29,0x8f,1)&&send2(0x29,0x80,1)){
        delay(3);colorReady=send2(0x29,0x80,3);
      }
    }else if(regRead(0x29,0x93,buf,1)&&(buf[0]&1)&&regRead(0x29,0xb4,buf,8)){
      unsigned clear=buf[0]+256u*buf[1];color=0x1000000;
      for(unsigned i=2;i<=6;i+=2){
        unsigned channel=buf[i]+256u*buf[i+1];
        unsigned value=clear<8?0:std::min(255u,channel*255/clear);
        unsigned prev=(ambient.load()>>(8*(3-i/2)))&255;
        color|=((prev*3+value)/4)<<(8*(3-i/2));
      }
    }
    ambient=color;r.valid=(r.valid&~16u)|(color?16:0);
    t.devices[4].update(now,color!=0);
  }
  if((flags&4)&&t.devices[2].due(now,100)){
    r.valid&=~4u;
    if(regRead(0x68,0x75,buf,1)&&buf[0]==0x68){
      if(!(old&4)||t.devices[2].failures)send2(0x68,0x6b,0);
      if(regRead(0x68,0x3b,buf,4)){r.x=word(buf)/16384.f;r.y=word(buf+2)/16384.f;r.valid|=4;}
    }
    t.devices[2].update(now,r.valid&4);
  }
  if((flags&8)&&t.devices[3].due(now,5500)){
    r.valid&=~8u;
    if(!co2Ready){
      co2Ready=send2(0x62,0x21,0xb1);
      t.devices[3].attempt=now;t.devices[3].started=true;
      if(!co2Ready)t.devices[3].update(now,false);
      else t.devices[3].failures=0;
    }else{
      if(send2(0x62,0xec,5)){
        delay(2);
        if(Wire.requestFrom(uint8_t(0x62),size_t(9))==9){
          for(auto &v:buf)v=Wire.read();
          if(crc(buf)&&crc(buf+3)&&crc(buf+6)&&word(buf)>0){
            r.co2=word(buf);r.temp=-45+175*uint16_t(word(buf+3))/65535.f;
            r.rh=100*uint16_t(word(buf+6))/65535.f;r.valid|=8;
          }
        }
      }
      t.devices[3].update(now,r.valid&8);
      if(t.devices[3].failures>=3)co2Ready=false;
    }
  }
  if(!(flags&8)&&(old&8)){send2(0x62,0x3f,0x86);co2Ready=false;}
  old=flags;
  t.active=flags;t.valid=r.valid;t.die=r.die;t.amps=r.amps;t.watts=r.watts;t.lux=r.lux;
  t.co2=r.co2;t.temp=r.temp+gear::cfg[gear::offset]*.1f;t.rh=r.rh;
  t.humid=(r.valid&8)&&gear::humidity(t.rh,gear::cfg[gear::humidityHigh],t.humid);
  const unsigned lux=(r.valid&1)&&gear::cfg[gear::ambient]?gear::luxScale(t.lux,gear::luxLimit.load()):255;
  // The external temperature sensor is a comfort dimmer, not a fuse.
  unsigned heat=255;
  const int threshold=gear::cfg[gear::thermal];
  if(threshold && gear::cfg[gear::enclosure]){
    // An opt-in cabinet limiter cannot silently return to full brightness
    // if its sensor is disconnected, missing or reports an invalid value.
    heat=t.cabinet.seen&&!t.cabinet.failures?gear::heatScale(t.cabinetC,threshold):32;
  }else if(threshold && (flags&8))heat=(r.valid&8)?gear::heatScale(t.temp,threshold):32;
  bool change=gear::luxLimit.exchange(lux)!=lux;
  if(gear::heatLimit.exchange(heat)!=heat || change)gear::refresh=true;
  {
    std::lock_guard<std::mutex> lock(gear::stateMutex);gear::bus=t;
  }
  std::lock_guard<std::mutex> lock(guard);readings=r;
}
static void status(JsonObject o){
  std::lock_guard<std::mutex> lock(guard);
  o["updateStage"]=firelamp::stage();
  o["updatePowerOK"]=firelamp::rail.safe(millis());
  o["updatePercent"]=firelamp::download.load();
  if(readings.valid&2)o["volts"]=readings.volts;
  o["lab"]=true;o["cpuC"]=readings.die;o["bpm"]=tempo.load();o["floor"]=floorLevel.load();o["calibrating"]=calibrate.load();
  o["bass"]=low.load();o["treble"]=high.load();o["autoGain"]=automatic.load();
  o["dfplayer"]=mp3player!=nullptr;o["sensors"]=accessories.load();o["shunt"]=shunt.load();
  if(ambient.load())o["ambient"]=ambient.load()&0xffffff;
  if(readings.valid&1)o["lux"]=readings.lux;
  if(readings.valid&2){o["watts"]=readings.watts;o["amps"]=readings.amps;}
  if(readings.valid&4){o["ax"]=readings.x;o["ay"]=readings.y;}
  if(readings.valid&8){o["co2"]=readings.co2;o["roomC"]=readings.temp+gear::cfg[gear::offset]*.1f;o["rh"]=readings.rh;}
}
}
