#pragma once
#include "gear_telemetry.hpp"
#include <Preferences.h>
#include <ctime>
#include <cstring>
namespace gear {
struct WeatherRecord {
  uint32_t city,utc;
  int32_t degrees;
  char message[448];
};
inline void recoverWeather(uint32_t city){
  if(!cfg[weatherCache]||!city)return;
  {std::lock_guard<std::mutex> lock(stateMutex);if(forecastAt)return;}
  Preferences p;
  WeatherRecord old{};
  const int64_t utc=time(nullptr);
  if(!p.begin("fl-gear",true)||p.getBytes("weather",&old,sizeof(old))!=sizeof(old)
      || old.city!=city||old.utc<1704067200||utc<old.utc||utc-old.utc>86400
      || old.degrees<-100||old.degrees>80||!old.message[0]||old.message[sizeof(old.message)-1])return;
  std::lock_guard<std::mutex> lock(stateMutex);
  forecast=old.message;outside=old.degrees;weatherCached=true;
  forecastAt=uint32_t(millis()-(utc-old.utc)*1000);
  if(!forecastAt)forecastAt=1;
}
inline void storeWeather(uint32_t city,const std::string& message,int degrees){
  if(!cfg[weatherCache]||!city)return;
  const int64_t utc=time(nullptr);
  WeatherRecord item{};
  if(utc<1704067200 || message.empty() || message.size()>=sizeof(item.message))return;
  Preferences p;
  if(!p.begin("fl-gear",false))return;
  if(p.getBytes("weather",&item,sizeof(item))==sizeof(item)&&item.city==city
      &&utc>=item.utc&&utc-item.utc<3600)return;
  item={city,uint32_t(utc),degrees,{}};
  std::memcpy(item.message,message.data(),message.size());
  p.putBytes("weather",&item,sizeof(item));
}
}
