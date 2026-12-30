#pragma once
// Included once in http_api.cpp to reuse the normal event queue.
#include "studio_frame.hpp"
#include "row_clip.hpp"
#include <LittleFS.h>
#include "gear_logic.hpp"
#include "studio_logic.hpp"
#include "settings_journal.hpp"
#include "light_show.hpp"
#include "remote_rgb.hpp"
#include <Preferences.h>
#include <ctime>
#include <atomic>
#include "pro_progress.hpp"
namespace studio {
constexpr unsigned side=32;
static std::mutex imageMutex, scheduleMutex;
static std::unique_ptr<uint8_t[]> painting;
static unsigned paintW=0,paintH=0;
// A short RGB332 loop or a horizontally scrolling, bit-packed marquee.
// Reuse painting's allocation. No writes to flash on animation changes.
static unsigned frames=0,scrollWidth=0,periodMs=0;
static uint32_t loopStart=0;
static unsigned loopMax=255;
// Only the main loop / command handler access the file under scheduleMutex.
// The render task sees a complete RGB surface swapped under imageMutex.
static File clipFile;
static RowClip clip;
static unsigned clipIndex=0;
static bool clipError=false;
static std::unique_ptr<uint8_t[]> nextClip;
static void closeClip(){
  if(clip.frames)clipFile.close();
  clip={};nextClip.reset();
}
static uint8_t ink[3];
static std::unique_ptr<uint8_t[]> previous;
static uint32_t blendStart=0;
static unsigned blendMs=0;
static uint8_t snapshot[2+side*side*3]{};
static uint32_t requestedAt=0, sampledAt=0;
static std::atomic<bool> watching{false};
static Zone zones[2];
static bool segmented=false;
static show12::Show show;
static std::atomic<bool> painted{false};
bool refreshFrame(){
#ifdef LAMP_FEATURE_RADIO
  if(radio_fw::levels.load())return true;
#endif
  return firelamp::download.load()>=0 || painted.load() || watching.load() || gear::refresh.load();}
static std::unique_ptr<AsyncCallbackJsonWebHandler> api;
struct Step { uint32_t effect; uint16_t seconds; uint8_t level; };
static Step steps[32];
static unsigned count=0,indexNext=0;
static uint32_t deadline=0,riseStart=0,wakeRequestedAt=0;
static bool rising=false;
static Alarm alarmConfig;
static int lastDay=-1;
static Calendar calendar;
static unsigned alarmWrites=0;
static lamp_storage::Journal<Schedule> alarmJournal;
static bool alarmError=false;
static uint32_t alarmRevision=1;
static Startup startup;
static bool pendingStartup=false;
struct Collection {
  uint32_t revision=1;
  uint16_t ids[32]{};
  uint8_t size=0;
};
static Collection collection;
static uint8_t shared=1;
static bool livePersonal=false;
static bool validEffect(unsigned id);

template<class T> static bool persist(const char* name,const T& value){
  Preferences store;
  return store.begin("fl-studio",false) && store.putBytes(name,&value,sizeof(value))==sizeof(value);
}
static bool commitSchedule(const Alarm& a,const Calendar& c,int day){
  if(a.minute==alarmConfig.minute && a.days==alarmConfig.days &&
     a.duration==alarmConfig.duration && a.target==alarmConfig.target &&
     c.awayFrom==calendar.awayFrom && c.awayTo==calendar.awayTo &&
     c.catchUp==calendar.catchUp && c.skip==calendar.skip && day==lastDay)return true;
  Schedule plan{};
  plan.revision=alarmRevision==UINT32_MAX?1:alarmRevision+1;
  plan.alarm=a;plan.policy=c;plan.day=day;
  Preferences prefs;
  if(!plan.valid() || !prefs.begin("fl-studio",false) || !alarmJournal.save(prefs,plan)){
    alarmError=true;return false;
  }
  ++alarmWrites;
  alarmRevision=plan.revision;alarmConfig=a;calendar=c;lastDay=day;alarmError=false;
  return true;
}
static bool claimDay(int day){
  if(day<=lastDay)return false;
  Calendar next=calendar;
  const bool skip=next.skip;
  next.skip=false;
  return commitSchedule(alarmConfig,next,day)&&!skip;
}
static unsigned lastLevel=0;

void compose(LedFB<CRGB>& frame){
  const int percent=firelamp::download.load();
  if(percent>=0 && frame.h()){
    for(unsigned x=0;x<frame.w();++x)
      frame.at(x,frame.h()-1)=x*100u<unsigned(percent)*frame.w()?CRGB(0,34,16):CRGB(3,4,8);
    return;
  }
  if(!painted.load()){
#ifdef LAMP_FEATURE_RADIO
    // PCM energy drives the light locally, even with the microphone disabled.
    const uint32_t rgb=radio_fw::levels.load();
    if(rgb && frame.w() && frame.h()){
      for(unsigned x=0;x<frame.w();++x){
        unsigned pos=x*510/std::max(1,int(frame.w())-1);
        unsigned a=pos>=255?1:0, t=pos-255*a;
        unsigned energy=(((rgb>>(a*8))&255)*(255-t)+((rgb>>((a+1)*8))&255)*t)/255;
        for(unsigned y=0;y<frame.h();++y){
          unsigned depth=frame.h()==1?0:(frame.h()-1-y)*220/frame.h();
          int intensity=std::clamp(int(energy)*2-int(depth),0,255);
          frame.at(x,y)=CHSV(uint8_t(4+pos*160/510+millis()/110),210,intensity);
        }
      }
    }
#endif
    return;
  }
  std::lock_guard<std::mutex> lock(imageMutex);
  if(!painted)return;
  if(show.mode){
    uint32_t now=millis(),ambient=0;
    uint8_t bands[16]{};
#ifdef FIRELAMP_PRO
    ambient=plus50::ambient.load();
#ifdef LAMP_FEATURE_MIC
    if(show.mode==3&&audio::active()){
      auto data=audio::get();
      for(unsigned i=0;i<16;i++)bands[i]=data.bands[i];
    }
#endif
#endif
    show12::RGB color{uint8_t(ambient>>16),uint8_t(ambient>>8),uint8_t(ambient)};
    for(unsigned y=0;y<frame.h();y++)for(unsigned x=0;x<frame.w();x++){
      auto c=show.pixel(x,y,frame.w(),frame.h(),now,bands,color,painting.get(),paintW,paintH);
      frame.at(x,y)=CRGB(c.r,c.g,c.b);
    }
    return;
  }
  if(segmented){
    uint32_t now=millis();
    for(unsigned y=0;y<frame.h();++y){
      for(unsigned i=0;i<2;++i){
        const Zone& z=zones[i];
        const unsigned gain=z.gain(now,y,frame.h());
        const CRGB c(z.rgb[0]*gain/255,z.rgb[1]*gain/255,z.rgb[2]*gain/255);
        for(unsigned x=i*frame.w()/2;x<(i+1)*frame.w()/2;++x)frame.at(x,y)=c;
      }
    }
    return;
  }
  if(!painting || !paintW || !paintH)return;
  if(frames){
    const uint32_t step=uint32_t(millis()-loopStart)/periodMs;
    const unsigned offset=(step%frames)*paintW*paintH;
    for(unsigned y=0;y<frame.h();++y){
      const unsigned row=y*paintH/frame.h();
      for(unsigned x=0;x<frame.w();++x){
        const unsigned col=x*paintW/frame.w();
        if(scrollWidth){
          const unsigned bit=row*scrollWidth+(col+step)%scrollWidth;
          const bool on=painting[bit/8] & (128u>>(bit%8));
          frame.at(x,y)=on?CRGB(ink[0],ink[1],ink[2]):CRGB(0,0,0);
        }else{
          const unsigned pixel=painting[offset+row*paintW+col];
          frame.at(x,y)=CRGB((pixel>>5)*loopMax/7,((pixel>>2)&7)*loopMax/7,(pixel&3)*loopMax/3);
        }
      }
    }
    return;
  }
  const uint32_t age=millis()-blendStart;
  if(previous && age>=blendMs)previous.reset();
  for(unsigned y=0;y<frame.h();++y)
    for(unsigned x=0;x<frame.w();++x){
      unsigned offset=3*((y*paintH/frame.h())*paintW+x*paintW/frame.w());
      if(previous){
        auto channel=[&](unsigned i){return mixColor(previous[i],painting[i],age,blendMs);};
        frame.at(x,y)=CRGB(channel(offset),channel(offset+1),channel(offset+2));
      }else frame.at(x,y)=CRGB(painting[offset],painting[offset+1],painting[offset+2]);
    }
}
void capture(LedFB<CRGB>& frame){
  std::unique_lock<std::mutex> lock(imageMutex,std::try_to_lock);
  if(!lock.owns_lock() || !watching)return;
  const uint32_t now=millis();
  if(now-requestedAt>2000){watching=false;return;}
  if(now-sampledAt<180 || !frame.w() || !frame.h())return;
  sampledAt=now;
  unsigned w=snapshot[0]=std::min<unsigned>(side,frame.w());
  unsigned h=snapshot[1]=std::min<unsigned>(side,frame.h());
  unsigned offset=2;
  for(unsigned y=0;y<h;++y)
    for(unsigned x=0;x<w;++x){
      const CRGB &p=frame.at(x*frame.w()/w,y*frame.h()/h);
      snapshot[offset++]=p.r;snapshot[offset++]=p.g;snapshot[offset++]=p.b;
    }
}
static void preview(AsyncWebServerRequest *r){
  auto *out=r->beginResponseStream("application/octet-stream");
  out->addHeader("Cache-Control","no-store");
  {
    std::lock_guard<std::mutex> lock(imageMutex);
    requestedAt=millis();watching=true;
    if(snapshot[0] && requestedAt-sampledAt<1500 && myLamp.getPwr())
      out->write(snapshot,2+3*snapshot[0]*snapshot[1]);
  }
  r->send(out);
}
static bool live=false;
static uint32_t liveAt=0;
#ifdef FIRELAMP_PRO
static uint32_t remoteColor=0xffae62;
void remoteCancel(){
  std::lock_guard<std::mutex> lock(scheduleMutex);
  if(show.mode)painted=false;
}
void remoteAction(Remote key){
  if(key==Remote::end){remoteCancel();return;}
  std::lock_guard<std::mutex> schedule(scheduleMutex);
  if(!myLamp.getPwr()||rising||count||live)return;
  std::lock_guard<std::mutex> lock(imageMutex);
  show12::Show next;
  next.start=millis();
  next.mode=7;
  if(key==Remote::garland){
    next.mode=1;
    next.variant=painted&&show.mode==1?(show.variant+1)%40:8;
  }else if(key==Remote::flame)next.mode=2;
  else if(key==Remote::music){
#ifdef LAMP_FEATURE_MIC
    if(!audio::active())return;
#else
    return;
#endif
    next.mode=3;
    next.variant=painted&&show.mode==3?(show.variant+1)%4:0;
  }else if(key==Remote::stairsUp||key==Remote::stairsDown){
    next.mode=4;next.reverse=key==Remote::stairsDown;
  }else if(key==Remote::sunset){next.mode=8;next.hold=900;}
  else if(key==Remote::ambient){
    if(!plus50::ambient.load())return;
    next.mode=6;
  }else remoteColor=change(remoteColor,key);
  next.tint={uint8_t(remoteColor>>16),uint8_t(remoteColor>>8),uint8_t(remoteColor)};
  closeClip();show=next;painted=true;
}
#endif
static void cancel(){
  std::lock_guard<std::mutex> lock(scheduleMutex);
  closeClip();pendingStartup=false;count=indexNext=0;rising=false;painted=live=false;
}
static void level(unsigned pct){
  post_cmd(evt::lamp_t::brightness,int((myLamp.getBrightnessScale()*pct+99)/100));
}
static void tick(){
  const time_t epoch=time(nullptr);
  std::tm t{};
  const bool synced=epoch>1600000000 && localtime_r(&epoch,&t);
  uint32_t now=millis();
  std::unique_lock<std::mutex> lock(scheduleMutex,std::try_to_lock);
  if(!lock.owns_lock())return;
  if(painted && (!myLamp.getPwr() || (live && now-liveAt>3000)))painted=live=false;
  if(clip.frames){
    const unsigned frame=uint32_t(now-loopStart)/periodMs%clip.frames;
    if(!painted)closeClip();
    else if(frame!=clipIndex){
      if(!clip.decode(clipFile,frame,nextClip.get(),paintW*paintH*3,paintW,paintH,loopMax)){
        closeClip();clipError=true;painted=false;
      }else{
        std::lock_guard<std::mutex> image(imageMutex);
        painting.swap(nextClip);clipIndex=frame;
      }
    }
  }
  if(painted && show.finished(now)){
    painted=false;
    if(show.mode==8)post_cmd(evt::lamp_t::pwroff);
  }
  if(pendingStartup && now>=2500){
    pendingStartup=false;
    bool busy=painted||rising||count||!myLamp.getPwr();
#ifdef LAMP_FEATURE_REALTIME
    busy=busy||RealtimeReceiver::active();
#endif
    if(!busy && startup.effect && validEffect(startup.effect)){
      post_cmd(evt::lamp_t::demo,uint32_t(0));
      post_cmd(evt::lamp_t::effSwitchTo,startup.effect);
      level(startup.brightness);
    }
  }
  int today=400*t.tm_year+t.tm_yday;
  const uint32_t date=(1900+t.tm_year)*10000u+(t.tm_mon+1)*100+t.tm_mday;
  const unsigned minute=t.tm_hour*60+t.tm_min;
  if(synced && calendar.ready(alarmConfig,t.tm_wday,minute,date,today,lastDay)){
    // Commit before posting any lamp event. On storage failure retry at most once a minute.
    static uint32_t retryAt=0;
    static bool retry=false;
    if(retry && !due(now,retryAt))return;
    if(!claimDay(today)){
      retry=lastDay!=today;
      retryAt=now+60000;
      return;
    }
    retry=false;
    const unsigned late=(minute-alarmConfig.minute)*60000u+t.tm_sec*1000u;
    riseStart=now-std::min(late,alarmConfig.duration*60000u);
    closeClip();rising=true;count=indexNext=0;painted=live=false;
    lastLevel=alarmConfig.brightness(now-riseStart);
    post_cmd(evt::lamp_t::demo,uint32_t(0));
    post_cmd(evt::lamp_t::effSwitchTo,uint32_t(effect_t::dawn));
    level(lastLevel);
    // Catch-up advances the brightness ramp, not the queued power-on timeout.
    wakeRequestedAt=now;
    post_cmd(evt::lamp_t::pwron);
  }
  if(rising){
    if(now-wakeRequestedAt>3000 && !myLamp.getPwr()){rising=false;return;}
    auto next=alarmConfig.brightness(now-riseStart);
    if(next!=lastLevel){level(next);lastLevel=next;}
    if(next>=alarmConfig.target)rising=false;
  }
  if(!count)return;
  if(indexNext && !myLamp.getPwr() && now-(deadline-steps[indexNext-1].seconds*1000u)>1500){
    count=indexNext=0;return;
  }
  if(indexNext && !due(now,deadline))return;
  if(indexNext>=count){count=indexNext=0;return;}
  const auto item=steps[indexNext++];
  deadline=now+item.seconds*1000u;
  post_cmd(evt::lamp_t::demo,uint32_t(0));
  post_cmd(evt::lamp_t::effSwitchTo,item.effect);
  level(item.level);
  post_cmd(evt::lamp_t::pwron);
}
static void status(JsonObject o){
  std::lock_guard<std::mutex> lock(scheduleMutex);
  o["show12"]=painted?show.mode:0;
#ifdef FIRELAMP_PRO
  o["showRGB"]=remoteColor;
#endif
  o["studio"]=1;o["drawing"]=painted.load();o["playlist"]=count;
  o["position"]=indexNext;o["rising"]=rising;o["clockOk"]=time(nullptr)>1600000000;
  o["pocket"]=1;
  bool looping=painted&&!show.mode&&!segmented&&frames;
  o["loopFrames"]=clip.frames?clip.frames:looping?frames:0;
  o["clipError"]=clipError;
  o["source"]=clip.frames?"clip":looping?(scrollWidth?"ticker":"reel"):rising?"dawn":count?"playlist":live?"live":painted?"studio":"effect";
  o["alarmWrites"]=alarmWrites;o["alarmError"]=alarmError;
  auto pinned=o["catalogPins"].to<JsonArray>();
  for(unsigned i=0;i<collection.size;i++)pinned.add(collection.ids[i]);
  o["catalogRevision"]=collection.revision;
  o["startupId"]=startup.effect;o["startupLevel"]=startup.brightness;
  o["sharedLamp"]=shared!=0;o["liveBlend"]=true;
  auto a=o["alarm"].to<JsonObject>();
  a["revision"]=alarmRevision;
  a["awayFrom"]=calendar.awayFrom;a["awayTo"]=calendar.awayTo;
  a["skip"]=calendar.skip;a["catchUp"]=calendar.catchUp;
  a["minute"]=alarmConfig.minute;a["days"]=alarmConfig.days;
  a["duration"]=alarmConfig.duration;a["target"]=alarmConfig.target;
}
static bool validEffect(unsigned id){
  for(const auto &item:myLamp.effwrkr.getEffectsList())
    if(!item.flags.hidden && item.eid!=effect_t::empty && unsigned(item.eid)==id)return true;
  return false;
}
static void command(AsyncWebServerRequest *r,JsonVariant &json){
  auto error=[r](){r->send(422,"text/plain","Invalid settings");};
  const char *op=json["op"]|"";
#ifdef FIRELAMP_PRO
  if(!strcmp(op,"audio")){
    if(!json["low"].is<unsigned>()||json["low"]>200||!json["high"].is<unsigned>()||json["high"]>200||!json["auto"].is<bool>())return error();
    plus50::low=json["low"].as<unsigned>();plus50::high=json["high"].as<unsigned>();
    plus50::automatic=json["auto"].as<bool>();
    if(json["calibrate"]==true)plus50::calibrate=200;
    if(json["reset"]==true){plus50::calibrate=0;plus50::floorLevel=0;}
  }else if(!strcmp(op,"sensors")){
    if(!json["mask"].is<unsigned>()||json["mask"]>31||!json["shunt"].is<unsigned>()||json["shunt"]<1||json["shunt"]>1000)return error();
    const bool meter=(json["mask"].as<unsigned>()&2u)!=0;
    if(firelamp::rail.required!=meter){
      Preferences prefs;
      if(!prefs.begin("fl-health",false)||!prefs.putBool("meter",meter))return error();
      firelamp::rail.required=meter;
    }
    plus50::shunt=json["shunt"].as<unsigned>();plus50::accessories=json["mask"].as<unsigned>();
  }else if(!strcmp(op,"mp3")){
    if(!mp3player||!json["track"].is<unsigned>()||json["track"]<1||json["track"]>255)return error();
    plus50::track=json["track"].as<unsigned>();
  }else
#endif
  if(!strcmp(op,"collection")){
    if(!json["ids"].is<JsonArrayConst>()||!json["revision"].is<uint32_t>())return error();
    Collection next{};
    const auto idsView=json["ids"].as<JsonArrayConst>();
    for(const auto id:idsView){
      if(next.size>=32||!id.is<uint16_t>()||!validEffect(id.as<uint16_t>()))return error();
      for(unsigned i=0;i<next.size;i++)if(id==next.ids[i])return error();
      next.ids[next.size++]=id.as<uint16_t>();
    }
    std::lock_guard<std::mutex> lock(scheduleMutex);
    if(json["revision"]!=collection.revision)return r->send(409);
    if(next.size!=collection.size||!std::equal(next.ids,next.ids+next.size,collection.ids)){
      next.revision=collection.revision==UINT32_MAX?1:collection.revision+1;
      if(!persist("catalog1",next))return r->send(507);
      collection=next;
    }
  }else if(!strcmp(op,"startup")){
    if(!json["id"].is<uint16_t>()||!json["level"].is<uint8_t>())return error();
    Startup next{json["id"].as<uint16_t>(),json["level"].as<uint8_t>()};
    if(!next.valid()||(next.effect&&!validEffect(next.effect)))return error();
    std::lock_guard<std::mutex> lock(scheduleMutex);
    if(!json["before"].is<uint32_t>()||!json["beforeLevel"].is<uint8_t>()||
       json["before"]!=startup.effect||json["beforeLevel"]!=startup.brightness)return r->send(409);
    if(next.effect!=startup.effect||next.brightness!=startup.brightness){
      if(!persist("bootScene",next))return r->send(507);
      startup=next;pendingStartup=false;
    }
  }else if(!strcmp(op,"privacy")){
    if(!json["shared"].is<bool>())return error();
    std::lock_guard<std::mutex> lock(scheduleMutex);
    const uint8_t value=json["shared"].as<bool>();
    if(value!=shared){
      if(!persist("shared",value))return r->send(507);
      shared=value;
    }
    if(shared&&live&&livePersonal)painted=live=false;
  }else if(!strcmp(op,"zones")){
    auto list=json["zones"].as<JsonArrayConst>();
    if(list.size()!=2)return error();
    Zone next[2];
    for(unsigned i=0;i<2;i++){
      auto v=list[i];
      auto rgb=v["rgb"].as<JsonString>();
      if(!decode(rgb.c_str(),rgb.size(),next[i].rgb,3) ||
         !v["mode"].is<uint8_t>() || v["mode"]>2 ||
         !v["speed"].is<uint8_t>() || v["speed"]<1 || v["speed"]>8)return error();
      next[i].mode=v["mode"].as<uint8_t>();next[i].speed=v["speed"].as<uint8_t>();
    }
    std::lock_guard<std::mutex> schedule(scheduleMutex);
    closeClip();count=indexNext=0;rising=live=false;
    std::lock_guard<std::mutex> lock(imageMutex);
    show.mode=0;
    std::copy_n(next,2,zones);segmented=true;painted=true;
  }else if(!strcmp(op,"release")){
    std::lock_guard<std::mutex> lock(scheduleMutex);
    if(live)painted=live=false;
  }else if(!strcmp(op,"endLoop")){
    std::lock_guard<std::mutex> lock(scheduleMutex);
    if(clip.frames){closeClip();painted=false;}
    if(frames && !segmented && !show.mode)painted=false;
  }else if(!strcmp(op,"endShow")){
    std::lock_guard<std::mutex> lock(scheduleMutex);
    if(show.mode)painted=false;
  }else if(!strcmp(op,"show")){
    for(auto field:{"mode","variant","period","hold"})
      if(!json[field].is<unsigned>())return error();
    show12::Show next;
    next.mode=json["mode"];next.variant=json["variant"];next.period=json["period"];next.hold=json["hold"];
    auto color=json["color"].as<JsonString>();
    uint8_t c[3];
    if(!next.valid()||!json["reverse"].is<bool>()||!decode(color.c_str(),color.size(),c,3))return error();
    next.tint={c[0],c[1],c[2]};next.reverse=json["reverse"];
    std::unique_ptr<uint8_t[]> image;
    unsigned w=0,h=0;
    if(next.mode==5){
      if(!json["w"].is<unsigned>()||!json["h"].is<unsigned>())return error();
      w=json["w"];h=json["h"];
      if(!w||!h||w>256||h>64||w*h>1280)return error();
      auto hex=json["rgb"].as<JsonString>();
      image.reset(new(std::nothrow) uint8_t[w*h*3]);
      if(!image)return r->send(503);
      if(!decode(hex.c_str(),hex.size(),image.get(),w*h*3))return error();
    }
    std::lock_guard<std::mutex> schedule(scheduleMutex);
    if(rising||count||!myLamp.getPwr())return r->send(409);
    std::lock_guard<std::mutex> lock(imageMutex);
#ifdef FIRELAMP_PRO
    if(next.mode==7)remoteColor=(c[0]<<16)|(c[1]<<8)|c[2];
#endif
    closeClip();show=next;show.start=millis();live=false;segmented=false;
    painting.swap(image);paintW=w;paintH=h;painted=true;
  }else if(!strcmp(op,"clip")){
    const auto name=json["file"].as<JsonString>();
    const unsigned bytes=clipFormat(name.c_str(),name.size());
    if(!bytes||!json["ms"].is<uint16_t>()||json["ms"]<250||json["ms"]>60000||
       (!json["peak"].isNull()&&!json["peak"].is<uint8_t>()))return error();
    const uint8_t peak=json["peak"]|255u;
    char path[110];
    snprintf(path,sizeof path,"/animations/%s",name.c_str());
    File file=LittleFS.open(path,"r");
    if(!file)return r->send(404);
    RowClip incoming;
    if(!incoming.open(file,bytes))return error();
    const unsigned w=std::min(side,incoming.width),h=std::min(side,incoming.height);
    const unsigned size=w*h*3;
    std::unique_ptr<uint8_t[]> first(new(std::nothrow) uint8_t[size]),second;
    if(incoming.frames>1)second.reset(new(std::nothrow) uint8_t[size]);
    if(!first||(incoming.frames>1&&!second))return r->send(503);
    if(!incoming.decode(file,0,first.get(),size,w,h,peak))return error();
    std::lock_guard<std::mutex> schedule(scheduleMutex);
    if(rising||count||!myLamp.getPwr())return r->send(409);
    closeClip();
    std::lock_guard<std::mutex> lock(imageMutex);
    clip=incoming;clipFile=file;clipIndex=0;clipError=false;
    previous.reset();blendMs=0;painting.swap(first);nextClip.swap(second);
    frames=0;paintW=w;paintH=h;loopMax=peak;
    periodMs=json["ms"];loopStart=millis();
    live=segmented=false;show.mode=0;painted=true;
  }else if(!strcmp(op,"reel")||!strcmp(op,"ticker")){
    const bool scroll=!strcmp(op,"ticker");
    for(auto k:{"w","h","ms","n"})if(!json[k].is<uint16_t>())return error();
    unsigned w=json["w"],h=json["h"],ms=json["ms"],n=json["n"];
    if(!w||w>side||!h||h>side||ms<50||ms>60000||!n||n>2048)return error();
    if(!json["peak"].isNull()&&!json["peak"].is<uint8_t>())return error();
    const unsigned bytes=scroll?(h*n+7)/8:w*h*n;
    if(bytes>3840 || (scroll && n<w))return error();
    uint8_t color[3]{};
    auto fg=json["ink"].as<JsonString>();
    if(scroll&&!decode(fg.c_str(),fg.size(),color,3))return error();
    auto hex=json["pixels"].as<JsonString>();
    std::unique_ptr<uint8_t[]> buf(new(std::nothrow) uint8_t[bytes]);
    if(!buf)return r->send(503);
    if(!decode(hex.c_str(),hex.size(),buf.get(),bytes))return error();
    std::lock_guard<std::mutex> schedule(scheduleMutex);
    if(rising||count||!myLamp.getPwr())return r->send(409);
    std::lock_guard<std::mutex> lock(imageMutex);
    closeClip();previous.reset();blendMs=0;painting.swap(buf);paintW=w;paintH=h;
    loopMax=json["peak"]|255u;
    frames=scroll?1:n;scrollWidth=scroll?n:0;periodMs=ms;loopStart=millis();
    std::copy_n(color,3,ink);
    live=segmented=false;show.mode=0;painted=true;
  }else if(!strcmp(op,"paint")||!strcmp(op,"live")){
    if(!json["w"].is<unsigned>() || !json["h"].is<unsigned>())return error();
    unsigned w=json["w"],h=json["h"];
    if(!w || !h || w>side || h>side)return error();
    auto hex=json["rgb"].as<JsonString>();
    std::unique_ptr<uint8_t[]> next(new(std::nothrow) uint8_t[w*h*3]);
    if(!next)return r->send(503);
    if(!decode(hex.c_str(),hex.size(),next.get(),w*h*3))return error();
    std::lock_guard<std::mutex> schedule(scheduleMutex);
    bool stream=!strcmp(op,"live");
    if(!json["personal"].isNull()&&!json["personal"].is<bool>())return error();
    if(!json["blendMs"].isNull()&&(!json["blendMs"].is<unsigned>()||json["blendMs"]>500))return error();
    const bool personal=json["personal"]|false;
    if(personal && (shared||!stream))return r->send(403);
    const bool blend=stream && live && painted && !personal && !livePersonal;
    if(stream && (rising||count||!myLamp.getPwr()))return r->send(409);
    closeClip();livePersonal=stream && personal;
    live=stream;liveAt=millis();
    count=indexNext=0;rising=false;
    std::lock_guard<std::mutex> lock(imageMutex);
    blendMs=blend?(json["blendMs"]|0u):0u;
    previous.reset();
    if(blendMs&&painting&&paintW==w&&paintH==h){
      previous.swap(painting);blendStart=liveAt;
    }
    frames=0;show.mode=0;segmented=false;painting.swap(next);paintW=w;paintH=h;painted=true;
  }else if(!strcmp(op,"stop")){
    cancel();
  }else if(!strcmp(op,"queue")){
    auto list=json["steps"].as<JsonArrayConst>();
    if(!list.size() || list.size()>32)return error();
    Step plan[32];unsigned n=0;
    for(auto v:list){
      if(!v["id"].is<unsigned>()||!validEffect(v["id"].as<unsigned>())||
         !v["sec"].is<uint16_t>()||v["sec"]<2||v["sec"]>3600||
         !v["bri"].is<uint8_t>()||v["bri"]>100)return error();
      plan[n++]={v["id"].as<unsigned>(),v["sec"].as<uint16_t>(),v["bri"].as<uint8_t>()};
    }
    std::lock_guard<std::mutex> lock(scheduleMutex);
    closeClip();std::copy_n(plan,n,steps);count=n;indexNext=0;rising=false;painted=live=false;
  }else if(!strcmp(op,"calendar")||!strcmp(op,"alarm")||!strcmp(op,"schedule")){
    const bool both=!strcmp(op,"schedule");
    std::lock_guard<std::mutex> lock(scheduleMutex);
    if(both||!json["revision"].isNull()){
      if(!json["revision"].is<uint32_t>())return error();
      if(json["revision"]!=alarmRevision)return r->send(409);
    }
    Calendar next=calendar;Alarm a=alarmConfig;
    if(both||!strcmp(op,"calendar")){
      if(!json["awayFrom"].is<uint32_t>()||!json["awayTo"].is<uint32_t>()||
         !json["catchUp"].is<uint8_t>()||!json["skip"].is<bool>())return error();
      next=Calendar{json["awayFrom"],json["awayTo"],json["catchUp"],json["skip"]};
      if(!next.valid())return error();
    }
    const bool setAlarm=both||!strcmp(op,"alarm");
    if(setAlarm){
      if(!json["days"].is<uint8_t>()||!json["minute"].is<uint16_t>()||
         !json["duration"].is<uint8_t>()||!json["target"].is<uint8_t>())return error();
      a=Alarm{json["minute"],json["days"],json["duration"],json["target"]};
      if(!a.valid())return error();
    }
    if(!commitSchedule(a,next,lastDay))return r->send(507);
    if(setAlarm)rising=false;
  }else if(!strcmp(op,"params")||!strcmp(op,"set")){
    if(!json["id"].is<unsigned>())return error();
    const bool set=!strcmp(op,"set");
    JsonDocument answer;
    auto controls=answer["controls"].to<JsonArray>();
    const bool ok=myLamp.effwrkr.studioControls(json["id"].as<unsigned>(),[&](const auto& items){
      if(set){
        if(!json["idx"].is<unsigned>()||!json["value"].is<int>())return false;
        unsigned i=json["idx"];int v=json["value"];
        if(i>=items.size() || v<items[i].getMin() || v>items[i].getMax())return false;
        if(!json["previous"].isNull()&&(!json["previous"].is<int>()||json["previous"]!=items[i].getVal()))return false;
        myLamp.effwrkr.setControlValue(i,v);
      }
      for(const auto& c:items){
        auto entry=controls.add<JsonObject>();
        entry["label"]=c.getTitle();entry["min"]=c.getMin();entry["max"]=c.getMax();
        entry["value"]=c.getVal();
      }
      return true;
    });
    if(!ok)return r->send(409);
    auto *out=r->beginResponseStream("application/json");serializeJson(answer,*out);return r->send(out);
  }else return error();
  r->send(200,"application/json","{}");
}
static void loadStudio(){
  Preferences store;
  if(!store.begin("fl-studio",true))return;
  Schedule loaded;
  if(alarmJournal.load(store,loaded,[](const Schedule &s){return s.valid();}) ||
     (store.getBytes("sched2",&loaded,sizeof(loaded))==sizeof(loaded)&&loaded.valid())){
    alarmConfig=loaded.alarm;calendar=loaded.policy;lastDay=loaded.day;alarmRevision=loaded.revision;
  }else{
    Alarm a;
    if(store.getBytes("rise1",&a,sizeof(a))==sizeof(a)&&a.valid())alarmConfig=a;
    Calendar policy;
    if(store.getBytes("policy1",&policy,sizeof(policy))==sizeof(policy)&&policy.valid())calendar=policy;
  }
  Collection pins;
  if(store.getBytes("catalog1",&pins,sizeof(pins))==sizeof(pins)&&pins.size<=32&&pins.revision)collection=pins;
  Startup boot;
  if(store.getBytes("bootScene",&boot,sizeof(boot))==sizeof(boot)&&boot.valid()){
    startup=boot;pendingStartup=boot.effect!=0;
  }
  uint8_t privacy=1;
  if(store.getBytes("shared",&privacy,sizeof(privacy))==sizeof(privacy)&&privacy<=1)shared=privacy;
}
static void start(){
  loadStudio();
  api=std::make_unique<AsyncCallbackJsonWebHandler>("/studio",command);
  api->setMethod(HTTP_POST);api->setMaxContentLength(8192);
  embui.server.addHandler(api.get());
  embui.server.on("/frame",HTTP_GET,preview);
  new Task(250,TASK_FOREVER,tick,&ts,true);
}
}
