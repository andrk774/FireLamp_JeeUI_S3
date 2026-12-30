/*
    This file is a part of FireLamp_JeeUI project
    https://github.com/vortigont/FireLamp_JeeUI

    Copyright © 2023-2024 Emil Muratov (vortigont)

    FireLamp_JeeUI is free software: you can redistribute it and/or modify
    it under the terms of the GNU General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    FireLamp_JeeUI is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU General Public License for more details.

    You should have received a copy of the GNU General Public License
    along with FireLamp_JeeUI.  If not, see <https://www.gnu.org/licenses/>.

  (Этот файл — часть FireLamp_JeeUI.

   FireLamp_JeeUI - свободная программа: вы можете перераспространять ее и/или
   изменять ее на условиях Стандартной общественной лицензии GNU в том виде,
   в каком она была опубликована Фондом свободного программного обеспечения;
   либо версии 3 лицензии, либо (по вашему выбору) любой более поздней
   версии.

   FireLamp_JeeUI распространяется в надежде, что она будет полезной,
   но БЕЗО ВСЯКИХ ГАРАНТИЙ; даже без неявной гарантии ТОВАРНОГО ВИДА
   или ПРИГОДНОСТИ ДЛЯ ОПРЕДЕЛЕННЫХ ЦЕЛЕЙ. Подробнее см. в Стандартной
   общественной лицензии GNU.

   Вы должны были получить копию Стандартной общественной лицензии GNU
   вместе с этой программой. Если это не так, см.
   <https://www.gnu.org/licenses/>.)
*/

#include "rtc_clock.hpp"
#include "../../health.hpp"
#include "timeProcessor.h"
#include <chrono>
#include "log.h"

// convert a struct tm (expressed in UTC) to time_t type - https://stackoverflow.com/a/75714048
static std::time_t timegm(std::tm const& t){
  using namespace std::chrono;
  return system_clock::to_time_t(
      sys_days{year{t.tm_year+1900} / (t.tm_mon+1) / t.tm_mday} +
      hours{t.tm_hour} + minutes{t.tm_min} + seconds{t.tm_sec});
}

RTC_Clock::RTC_Clock(int32_t id) : GenericSensor(id){
  poll_rate = 1;
  last_poll_tstamp = millis();
  TimeProcessor::getInstance().attach_callback([this](){ _set_rtc_to_utc(); });
}

RTC_Clock::~RTC_Clock(){
  TimeProcessor::getInstance().attach_callback(nullptr);
}

void RTC_Clock::load_cfg(JsonVariantConst cfg){
  _chip = static_cast<rtc_chip_t>( cfg[T_model].as<uint32_t>() );

  switch (_chip){
    case rtc_chip_t::bm8563 :
      _rtc = std::make_unique<RTC_8563>();
      break;
    case rtc_chip_t::ds32xx :
      _rtc = std::make_unique<RTC_DS32>(URTCLIB_MODEL_DS3231);
      break;
    case rtc_chip_t::ds1307 :
      _rtc = std::make_unique<RTC_DS32>(URTCLIB_MODEL_DS1307);
      break;
    default:;
  }

}

bool RTC_Clock::init(){
  online = _rtc && _rtc->init();
#ifdef FIRELAMP_PRO
  _check={};
  health::rtcCheck=lamp_time::Rtc::absent;
#endif

  if (online){
    _init_from_utc_rtc();
  }
  return online;
}

void RTC_Clock::poll(){
#ifdef FIRELAMP_PRO
  if(_check.state==lamp_time::Rtc::sampling)_init_from_utc_rtc();
  // The consensus worker hands off to the main loop. I2C stays on the sensor task.
  const unsigned generation=health::ntpGeneration.load();
  if(generation!=_lastNtp && health::timeSource.load()==2){
    _lastNtp=generation;
    _set_rtc_to_utc();
  }
#endif
}

void RTC_Clock::_init_from_utc_rtc(){
  std::tm reading{};
  _rtc->get_tm(&reading);
  if(!lamp_time::civil(reading)){
#ifdef FIRELAMP_PRO
    health::rtcCheck=_check.state=lamp_time::Rtc::invalid;
#endif
    return;
  }
  const time_t epoch=timegm(reading);
#ifdef FIRELAMP_PRO
  const auto result=_check.observe(esp_timer_get_time()/1000,epoch);
  health::rtcCheck=result;
  if(result!=lamp_time::Rtc::valid)return;
#endif
  // Never replace an already synchronized clock when modules are reloaded.
  if(health::timeSource.load()==2 || std::time(nullptr)>=1577836800)return;
  timeval tv{epoch,0};
  if(settimeofday(&tv,nullptr)==0)health::clockChecked(1);
}

void RTC_Clock::_set_rtc_to_utc(){
  if (!online) return;

  std::time_t t{std::time({})};
#ifdef FIRELAMP_PRO
  std::tm previous{};
  _rtc->get_tm(&previous);
  if(previous.tm_year>=120 && previous.tm_year<200){
    const double delta=difftime(timegm(previous),t);
    if(delta>-2147483647.0 && delta<2147483647.0){
      health::rtcError=int(delta);health::rtcSync=millis();
    }
  }
#endif
  // update RTC to UTC time
  _rtc->set(std::gmtime(&t));

  char buff[std::size("yyyy-mm-ddThh:mm:ss")];
  std::strftime(std::data(buff), std::size(buff), "%FT%T",   std::gmtime(&t));
  LOGI(T_clock, printf, "Update RTC to UTC:%s\n", buff);

  /*
  tm rtc_tm;
  _rtc->get_tm(&rtc_tm);
  std::strftime(std::data(buff), std::size(buff), "%FT%T",   &rtc_tm );
  LOGI(T_clock, printf, "GMTime in RTC is:%s\n", buff);
  */
}


void RTC_DS32::get_tm(tm* time) {
  if(!_rtc.refresh()){*time={};return;}
  time->tm_year = _rtc.year() + 100;  // RTC returns year in 2 digits, tm_year is years since 1900
  time->tm_mon = _rtc.month() - 1;    // RTC returns month in 1-12, tm_mon is 0-11
  time->tm_mday = _rtc.day();
  time->tm_wday = _rtc.dayOfWeek() - 1; // RTC returns day of week in 1-7, tm_wday is 0-6
  time->tm_hour = _rtc.hour();
  time->tm_min = _rtc.minute();
  time->tm_sec = _rtc.second();
  time->tm_isdst = -1;
}

void RTC_DS32::set(tm* time){
  _rtc.set(time->tm_sec, time->tm_min, time->tm_hour, time->tm_wday + 1, time->tm_mday, time->tm_mon + 1, time->tm_year % 100);
}
