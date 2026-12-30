#if defined(FIRELAMP_PRO) && defined(LAMP_FEATURE_RADIO)
#include "main.h"
#include "interface.h"
#include "display.hpp"
#include "lamp.h"
#include "components.hpp"
#include "pin_plan.hpp"
#include "radio_config.hpp"
#include "radio_player.hpp"
#include <AsyncJson.h>
#include <Preferences.h>
#include <ctime>
#include <mutex>
#include <new>

namespace radio_fw {
namespace {
using Guard=std::lock_guard<std::mutex>;
std::mutex mutex;
std::unique_ptr<Directory> directory;
std::unique_ptr<AsyncCallbackJsonWebHandler> api;
const char* state="stopped";
char title[193]{},station[129]{},error[192]{};
Selection selection;
int lastDay=-1;
bool requested=false,busy=false,loaded=false,dirty=false;
unsigned retries=0;
uint32_t due=0,dirtyAt=0;
std::atomic<unsigned> ir{0};
enum class Power { none, off, on };
std::atomic<Power> pendingPower{Power::none};
std::atomic<Playback> currentPlayback{Playback::unavailable};

bool save(const Directory& entry){
    JsonDocument d;
    dumpConfig(entry,d);
    if(d.overflowed())return false;
    String encoded;
    size_t n=measureJson(d);
    if(n>8192||!encoded.reserve(n+1)||serializeJson(d,encoded)!=n)return false;
    Preferences store;
    return store.begin("fl-radio",false) && store.putBytes("cfg1",encoded.c_str(),n)==n;
}
bool restore(){
    Preferences store;
    if(!store.begin("fl-radio",false))return false;
    lastDay=store.getInt("day",-1);
    size_t n=store.getBytesLength("cfg1");
    if(!n)return true;
    if(n>8192)return false;
    std::unique_ptr<char[]> bytes(new(std::nothrow) char[n+1]);
    if(!bytes||store.getBytes("cfg1",bytes.get(),n)!=n)return false;
    bytes[n]=0;
    JsonDocument j;
    if(deserializeJson(j,bytes.get(),n))return false;
    return readList(j["stations"],*directory)&&readOptions(j.as<JsonObjectConst>(),*directory);
}
bool canUsePins(const Options& o){
    if(!o.enabled())return true;
    JsonDocument screen,proposed;
    // Require a known display configuration. Never guess the active LED pins.
    if(embuifs::deserializeFile(screen,TCONST_fcfg_display))return false;
    proposed["bclk"]=o.bclk;proposed["lrck"]=o.lrck;proposed["dout"]=o.dout;
    return !proposed.overflowed()&&check_pins(nullptr,screen.as<JsonVariantConst>(),
                                               "radio.i2s",proposed.as<JsonVariantConst>());
}
void setError(const char* text){
    state="error";
    snprintf(error,sizeof(error),"%s",text);
}
void stop(){
    ++generation;prebufferOnly=false;requested=false;levels=0;station[0]=title[0]=error[0]=0;
    state="stopped";retries=0;selection.clearPreview();
}
const char* play(int index,const Station* candidate=nullptr,bool prepare=false){
    if(!candidate&&(index<0||index>=directory->count))return "Выберите сохранённую станцию";
    const auto& o=directory->cfg;
    if(!o.enabled())return "Укажите выводы BCLK, LRC и DIN усилителя";
    if(!canUsePins(o))return "Настройте дисплей и проверьте конфликты GPIO";
    stop();prebufferOnly=prepare;selection.start(index,candidate);requested=true;due=millis();state="connecting";
    if(!prepare&&o.light&&!myLamp.getPwr())EVT_POST(LAMP_SET_EVENTS,e2int(evt::lamp_t::pwron));
    return nullptr;
}
void worker(void*){
    uint32_t ticket=0,io=0;
    char url[321]{},message[192]{};
    bool catalogOnly=false;
    {
        Guard guard(mutex);
        const Station* source=selection.source(*directory);
        if(requested&&source){
            ticket=generation.load();io=directory->cfg.gpio();
            strlcpy(url,source->url,sizeof(url));
            catalogOnly=selection.tuned||source->uuid[0];
        }
    }
    if(url[0])run(url,io,ticket,message,catalogOnly);
    {
        Guard guard(mutex);
        busy=false;
        if(url[0]&&requested&&ticket==generation.load()){
            levels=0;
            if(retries<3){
                due=millis()+(2000u<<retries++);
                state="connecting";strlcpy(error,message,sizeof(error));
            }else{
                requested=false;setError(message);
            }
        }
    }
    vTaskDelete(nullptr);
}
void status(AsyncWebServerRequest* req){
    AsyncResponseStream* out=nullptr;
    {
        Guard guard(mutex);
        if(!directory)return req->send(503,"application/json","{\"error\":\"Недостаточно памяти\"}");
        JsonDocument d;
        dumpConfig(*directory,d);
        d["state"]=state;d["station"]=station;d["title"]=title;d["error"]=error;
        d["prebuffering"]=prebufferOnly.load();
        dumpSelection(selection,d);d["eq"]=true;d["clockReady"]=time(nullptr)>1704067200;
        if(d.overflowed())return req->send(503);
        out=req->beginResponseStream("application/json");
        if(!out)return req->send(503);
        // A station name may refer to the current directory until serialization.
        serializeJson(d,*out);
    }
    out->addHeader("Cache-Control","no-store");
    req->send(out);
}
void command(AsyncWebServerRequest* r,JsonVariant& value){
    auto reject=[&](int code,const char* why){
        JsonDocument doc;doc["error"]=why;
        String out;serializeJson(doc,out);
        r->send(code,"application/json",out);
    };
    auto j=value.as<JsonObjectConst>();
    if(!j["op"].is<const char*>())return reject(400,"Укажите команду");
    Guard guard(mutex);
    if(!directory||!loaded)return reject(503,"Лампа запускается");
    View op=j["op"].as<const char*>();
    if(op=="stop")stop();
    else if(op=="tune"){
        Station candidate;
        if(!readTune(j,candidate))return reject(400,"Проверьте UUID, имя и адрес станции из каталога");
        if(auto issue=play(directory->locate(candidate.url),&candidate))return reject(409,issue);
    }else if(op=="play"||op=="next"||op=="prev"){
        int i=op=="play"?(j["index"].is<int>()?j["index"].as<int>():-1):
            directory->step(selection.index,op=="next"?1:-1);
        if(auto issue=play(i))return reject(409,issue);
    }else if(op=="save"||op=="settings"){
        std::unique_ptr<Directory> next(new(std::nothrow) Directory(*directory));
        if(!next)return reject(503,"Недостаточно памяти для сохранения");
        int i=selection.index;
        if(op=="save"){
            if(!readList(j["stations"],*next))return reject(400,"Проверьте имена, адреса и повторы станций");
            i=selection.remap(*directory,*next);
        }else{
            if(!readOptions(j,*next))return reject(400,"Проверьте настройки GPIO, звука или будильника");
            bool changed=next->cfg.gpio()!=directory->cfg.gpio();
            if(changed&&(requested||busy))return reject(409,"Остановите радио и дождитесь закрытия потока");
            if(changed&&!canUsePins(next->cfg))return reject(409,"Конфликт выводов или дисплей не настроен");
        }
        if(!save(*next))return reject(503,"Не удалось записать настройки в NVS");
        if(prebufferOnly.load()||(i<0&&selection.index>=0))stop();
        selection.commit(i);
        directory.swap(next);
        dirty=false;
        pins=directory->cfg.gpio();mix=directory->cfg.mixer();
        if(!directory->cfg.light)levels=0;
        if(!selection.transient()){
            if(!requested)state="stopped";
            error[0]=0;
        }
    }else return reject(400,"Неизвестная команда радио");
    r->send(200,"application/json","{\"ok\":true}");
}
}
void begin(){
    directory.reset(new(std::nothrow) Directory);
    if(directory){
        if(!restore()){
            directory.reset(new(std::nothrow) Directory);
            setError("Не удалось прочитать настройки радио");
        }
        if(directory){
            pins=directory->cfg.gpio();mix=directory->cfg.mixer();
            if(directory->count)selection.index=0;
        }
    }
    embui.server.on("/radio/status",HTTP_GET,status);
    api.reset(new AsyncCallbackJsonWebHandler("/radio",command));
    api->setMethod(HTTP_POST);
    api->setMaxContentLength(8192);
    embui.server.addHandler(api.get());
}
void info(uint32_t ticket,const char* name,const char* track,bool ready){
    Guard guard(mutex);
    if(generation.load()!=ticket||!requested)return;
    if(ready){state="playing";error[0]=0;}
    strlcpy(station,name?name:"",sizeof(station));
    strlcpy(title,track?track:"",sizeof(title));
}
void remote(unsigned key){if(key<5)ir=key+1;}
Playback playback(){return currentPlayback.load();}
void requestPower(bool on){pendingPower=on?Power::on:Power::off;}
void poll(){
    static uint32_t last=0,alarmClock=0;
    const uint32_t now=millis();
    if(now-last<50)return;
    last=now;
    std::unique_lock<std::mutex> guard(mutex,std::try_to_lock);
    if(!guard||!directory)return;
    if(!loaded){
        loaded=true;
        if(!canUsePins(directory->cfg)){
            pins=0;
            directory->cfg.bclk=directory->cfg.lrck=directory->cfg.dout=-1;
            directory->cfg.alarm=false;
            setError("Выход отключён. Проверьте дисплей и GPIO");
        }
    }
    auto& cfg=directory->cfg;
    unsigned key=ir.exchange(0);
    if(key>0&&!gear::childLocked.load()){
        if(key>=4){
            cfg.volume=std::clamp(cfg.volume+(key==4?-3:3),0,100);
            mix=cfg.mixer();dirty=true;dirtyAt=now;
        }else if(key==1&&requested)stop();
        else{
            int i=key==1?std::max(selection.index,0):directory->step(selection.index,key==2?-1:1);
            if(auto issue=play(i))setError(issue);
        }
    }
    if(dirty&&now-dirtyAt>=3000){
        dirty=false;
        if(!save(*directory))strlcpy(error,"Громкость не сохранена",sizeof(error));
    }
    if(cfg.alarm&&now-alarmClock>=1000){
        bool upcoming=false;
        alarmClock=now;
        time_t wall=time(nullptr);tm local{};
        if(wall>1704067200&&localtime_r(&wall,&local)){
            int day=(local.tm_year+1900)*1000+local.tm_yday;
            if(alarmDue(cfg,day,local.tm_hour*60+local.tm_min,lastDay)){
                // Never retrigger after reboot or a backward clock adjustment.
                lastDay=day;
                Preferences store;
                if(store.begin("fl-radio",false)&&store.putInt("day",day)==sizeof(int)){
                    if(prebufferOnly.load()&&requested&&selection.index==cfg.alarmIndex){
                        prebufferOnly=false;
                        if(cfg.light&&!myLamp.getPwr())EVT_POST(LAMP_SET_EVENTS,e2int(evt::lamp_t::pwron));
                    }else if(auto issue=play(cfg.alarmIndex))setError(issue);
                }else{
                    if(prebufferOnly.load())stop();
                    setError("Не удалось сохранить срабатывание будильника");
                }
            }else if(local.tm_sec>=57){
                // Use the local clock at the future instant, including DST and date rollover.
                time_t future=wall+3;
                tm next{};
                upcoming=localtime_r(&future,&next)&&alarmDue(cfg,(next.tm_year+1900)*1000+
                             next.tm_yday,next.tm_hour*60+next.tm_min,lastDay);
                if(upcoming&&!requested&&!busy)play(cfg.alarmIndex,nullptr,true);
            }
        }
        if(!upcoming&&prebufferOnly.load())stop();
    }
    // A repeated ON while connecting or playing must not restart the stream.
    // Allow OFF during connection attempts and while the child lock is active.
    const auto power=pendingPower.exchange(Power::none);
    if(power==Power::off&&requested)stop();
    if(power==Power::on&&!gear::childLocked.load()&&cfg.enabled()&&directory->count
            &&(!requested||prebufferOnly.load())){
        if(auto issue=play(std::max(selection.index,0)))setError(issue);
    }
    if(requested&&!busy&&int32_t(now-due)>=0){
        busy=true;
        if(xTaskCreatePinnedToCore(worker,"RadioNet",20480,nullptr,2,nullptr,0)!=pdPASS){
            requested=busy=false;setError("Недостаточно памяти для радио");
        }
    }
    const bool available=cfg.enabled()&&(directory->count||requested);
    const bool playing=requested&&!prebufferOnly.load()&&strcmp(state,"playing")==0;
    currentPlayback=!available?Playback::unavailable:playing?Playback::playing:Playback::stopped;
}
}
#endif
