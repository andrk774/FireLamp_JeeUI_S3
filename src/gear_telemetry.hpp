#pragma once
#include "gear_logic.hpp"
#include <mutex>
#include <string>

namespace gear {
inline std::mutex stateMutex;
struct Telemetry {
  Sensor devices[5];
  Energy energy;
  Sensor cabinet;
  float cabinetC=0;
  uint32_t scanAt=0;
  uint8_t found[16]{};
  int delta[32]{};
  unsigned deltas=0;
  unsigned active=0,valid=0,co2=0;
  float die=0,lux=0,amps=0,watts=0,temp=0,rh=0;
  bool humid=false;
};
inline Telemetry bus;
inline Pressure pressure;
inline std::string forecast;
inline uint32_t forecastAt=0;
inline int outside=0;
inline bool weatherError=false,weatherCached=false,frostWarning=false;
struct Snapshot {
  uint32_t ms=0,actual=0,wanted=0,fps=0,show=0,ma=0,limited=0,valid=0;
  float cpu=0,amps=0;
};
inline Snapshot captured;
inline uint32_t rawEdges[48]{},traceAt=0;
inline unsigned rawCount=0;
inline void captureButton(uint32_t now){
  std::lock_guard<std::mutex> lock(stateMutex);
  captured={now,output.load(),requested.load(),drawFPS.load(),showUs.load(),estimateMa.load(),
            limitedMs.load(),bus.valid,bus.die,bus.amps};
}
inline uint32_t lastRemote=0,remoteTime=0;
inline Key::Phase phase=Key::press;
inline std::string action;
struct Binding {const char* label;uint32_t code;};
inline std::array<Binding,48> keys{};
inline unsigned keyCount=0;
inline uint32_t events[16]{};
inline unsigned nextEvent=0;
inline void buttonEvent(uint32_t now,unsigned kind){
  std::lock_guard<std::mutex> lock(stateMutex);
  events[nextEvent++%16]=(now<<8)|(kind&255);
}
inline void weather(const std::string& text,int temp,uint32_t now){
  std::lock_guard<std::mutex> lock(stateMutex);
  forecast=text;outside=temp;forecastAt=now;weatherError=false;weatherCached=false;
}
inline void failedWeather(){
  std::lock_guard<std::mutex> lock(stateMutex);
  weatherError=true;
}
}
