#pragma once
#include <Arduino.h>
#include <atomic>
#include <ArduinoJson.h>
#include <LittleFS.h>
#include "clock_policy.hpp"
#include <esp_sntp.h>
#include <esp_timer.h>
#ifdef FIRELAMP_PRO
#include <WiFi.h>
#include <mutex>
#include <memory>
#include "frame_stats.hpp"
#endif

namespace health {
inline constexpr unsigned uiVersion=12;
inline std::atomic<unsigned> installedUi{0};
inline void checkUi(){
    auto f=LittleFS.open("/ui-version.txt","r");
    if(f)installedUi=f.parseInt();
}
inline void uiStatus(JsonObject o){
    const auto found=installedUi.load();
    o["uiExpected"]=uiVersion;
    o["uiInstalled"]=found;
    o["uiMatch"]=found==uiVersion;
}
inline std::atomic<unsigned> timeSource{0},timeAt{0};
inline void clockChecked(unsigned source){
    timeAt=uint32_t(esp_timer_get_time()/1000000);
    timeSource=source;
}
inline void clockStatus(JsonObject o){
#ifndef FIRELAMP_PRO
    if(esp_sntp_get_sync_status()==SNTP_SYNC_STATUS_COMPLETED)clockChecked(2);
#endif
    const time_t now=time(nullptr);
    const auto source=timeSource.load();
    const bool valid=now>=1577836800 && int64_t(now)<4102444800LL;
    int offset=0;
    o["clock_s"]=now;
    o["clockSynced"]=valid&&source!=0;
    o["clockOrigin"]=!valid?"none":source==2?"NTP":source==1?"RTC":"system";
    if(valid&&lamp_time::offsetAt(now,offset))o["utcOffsetMin"]=offset;
    if(source)o["clockAge_s"]=uint32_t(esp_timer_get_time()/1000000)-timeAt.load();
}
}
#ifdef FIRELAMP_PRO
namespace health {
inline std::atomic<lamp_time::Rtc> rtcCheck{lamp_time::Rtc::absent};
inline std::atomic<unsigned> ntpVotes{0},ntpReplies{0},ntpGeneration{0};
void clockPoll(bool online);
inline FrameWindow frames;
inline std::mutex frameGuard;
inline void frame(unsigned id,uint32_t elapsed){
    std::lock_guard<std::mutex> lock(frameGuard);
    frames.record(id,elapsed);
}
inline std::atomic<int> rtcError{0};
inline std::atomic<uint32_t> rtcSync{0};
inline std::atomic<uint32_t> firstFrameMs{0};
inline std::atomic<uint32_t> loopHeadroom{0};
inline std::atomic<unsigned> wifiPhase{0}, wifiReason{0};
inline std::atomic<unsigned> reconnects{0};
inline std::atomic<bool> connected{false};
inline std::atomic<bool> recovery{false};
inline std::atomic<uint32_t> mem[11]{};
inline std::atomic<unsigned> stage{0};
inline constexpr const char *phases[]={"boot","events","network","http","mqtt","display","peripherals","lamp","gpio","modules","ready"};
inline unsigned previous=0;
inline RTC_NOINIT_ATTR uint32_t breadcrumb;
inline RTC_NOINIT_ATTR uint32_t moduleMark;
inline unsigned priorModule=0;
void moduleStatus(JsonObject o);
inline void diagnostic(JsonObject o){
    o["lastStage"]=phases[previous];
    o["reset_reason"]=int(esp_reset_reason());
    moduleStatus(o);
}

inline void mark(unsigned phase){
    if(phase>=11)return;
    breadcrumb=0x41690000u|phase;
    mem[phase]=ESP.getFreeHeap();stage=phase;
}
inline void begin(){
    WiFi.onEvent([](WiFiEvent_t ev,WiFiEventInfo_t info){
        switch(ev){
            case ARDUINO_EVENT_WIFI_STA_START: wifiPhase=1;break;
            case ARDUINO_EVENT_WIFI_STA_CONNECTED: wifiPhase=2;break;
            case ARDUINO_EVENT_WIFI_STA_GOT_IP: wifiPhase=3;wifiReason=0;break;
            case ARDUINO_EVENT_WIFI_STA_DISCONNECTED:
                wifiReason=info.wifi_sta_disconnected.reason;wifiPhase=4;break;
            case ARDUINO_EVENT_WIFI_STA_STOP: wifiPhase=5;break;
            default:break;
        }
    });
    previous=(breadcrumb&0xffffff00u)==0x41690000u && (breadcrumb&255)<11 ? breadcrumb&255 : 0;
    priorModule=(moduleMark&0xffffff00u)==0x4c410000u ? moduleMark&255 : 0;
    moduleMark=0;
    mark(0);
}
inline void poll(){
    static unsigned cursor=0,history[60]{};
    static bool seen=false;
    static uint32_t next=0,minute=0;
    const uint32_t t=millis();
    if(int32_t(t-next)<0)return;
    next=t+1000;
    clockPoll(WiFi.isConnected()&&!recovery.load());
    while(t-minute>=60000){
        minute+=60000;cursor=(cursor+1)%60;
        reconnects-=history[cursor];history[cursor]=0;
    }
    const bool up=WiFi.status()==WL_CONNECTED;
    if(up && !connected.exchange(true)){
        if(seen){++history[cursor];++reconnects;}
        seen=true;
    }
    if(!up)connected=false;
    loopHeadroom=uxTaskGetStackHighWaterMark(nullptr);
}
inline void status(JsonObject o){
    const auto n=stage.load();
    diagnostic(o);
    const char *states[]={"absent","sampling","valid","invalid","stalled","backwards","drift"};
    o["rtcCheck"]=states[unsigned(rtcCheck.load())];
    o["ntpVotes"]=ntpVotes.load();
    o["ntpReplies"]=ntpReplies.load();
    FrameWindow sample;
    {std::lock_guard<std::mutex> lock(frameGuard);sample=frames;}
    o["frameP95Us"]=sample.p95();o["frameSamples"]=sample.count;o["frameEffect"]=sample.id;
#if configUSE_TRACE_FACILITY == 1
    const auto tasks=uxTaskGetNumberOfTasks()+3;
    if(tasks<=48 && ESP.getMaxAllocHeap()>tasks*sizeof(TaskStatus_t)+8192){
        std::unique_ptr<TaskStatus_t[]> stats(new(std::nothrow) TaskStatus_t[tasks]);
        if(stats){
            const auto count=uxTaskGetSystemState(stats.get(),tasks,nullptr);
            auto stacks=o["taskStacks"].to<JsonObject>();
            for(unsigned i=0;i<count;++i)
                stacks[String(stats[i].xTaskNumber)]=stats[i].usStackHighWaterMark;
        }
    }
#endif
    o["phase"]=phases[n];
    o["recovering"]=recovery.load();
    o["reconnectsHour"]=reconnects.load();
    o["wifiPhase"]=wifiPhase.load();o["wifiReason"]=wifiReason.load();
    o["station"]=connected.load();
    o["loopStack"]=loopHeadroom.load();
    o["httpStack"]=uxTaskGetStackHighWaterMark(nullptr);
    o["firstFrameMs"]=firstFrameMs.load();
    if(auto at=rtcSync.load()){
        o["rtcDriftSec"]=rtcError.load();
        o["rtcSyncAge"]=(millis()-at)/1000;
    }
    auto sizes=o["phaseHeap"].to<JsonObject>();
    for(unsigned i=0;i<=n;++i)sizes[phases[i]]=mem[i].load();
}
}
#endif
