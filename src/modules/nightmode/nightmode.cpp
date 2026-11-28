/*
    This file is part of FireLamp_JeeUI.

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
*/

#include "nightmode.hpp"
#include "display.hpp"
#include <ctime>
#include "log.h"

#define NIGHT_CHECK_PERIOD  (30 * TASK_SECOND)
#define TIME_VALID_EPOCH    1700000000      // time before this moment means clock is not synced yet

static constexpr const char* T_from = "from";
static constexpr const char* T_to = "to";
static constexpr const char* T_div = "div";

// "HH:MM" -> minutes since midnight
static uint16_t parse_hhmm(const char* s, uint16_t def){
  unsigned h, m;
  if (!s || std::sscanf(s, "%u:%u", &h, &m) != 2 || h > 23 || m > 59) return def;
  return h * 60 + m;
}

static String fmt_hhmm(uint16_t v){
  char buff[8];
  std::snprintf(buff, sizeof(buff), "%02u:%02u", v / 60, v % 60);
  return buff;
}

NightMode::NightMode() : GenericModule(T_nightmode), _ticker(NIGHT_CHECK_PERIOD, TASK_FOREVER, [this](){ _check(); }, &ts, false) {}

NightMode::~NightMode(){
  stop();
}

void NightMode::load_cfg(JsonVariantConst cfg){
  _cfg.from = parse_hhmm(cfg[T_from], 22 * 60);
  _cfg.to = parse_hhmm(cfg[T_to], 7 * 60);
  uint8_t d = cfg[T_div] | 4;
  _cfg.div = (d == 2 || d == 4 || d == 8) ? d : 4;
  // apply new config immediately
  _active = false;
  if (_ticker.isEnabled()) _check();
}

void NightMode::generate_cfg(JsonVariant cfg) const {
  cfg[T_from] = fmt_hhmm(_cfg.from);
  cfg[T_to] = fmt_hhmm(_cfg.to);
  cfg[T_div] = _cfg.div;
}

void NightMode::start(){
  _ticker.enable();
}

void NightMode::stop(){
  _ticker.disable();
  _active = false;
  display.setDimmer(1);
}

void NightMode::_check(){
  std::time_t now = std::time(nullptr);
  bool night{false};
  if (now > TIME_VALID_EPOCH){
    std::tm t;
    localtime_r(&now, &t);
    uint16_t m = t.tm_hour * 60 + t.tm_min;
    night = _cfg.from < _cfg.to ? (m >= _cfg.from && m < _cfg.to) : (m >= _cfg.from || m < _cfg.to);
  }

  if (night == _active && display.getDimmer() == (night ? _cfg.div : 1)) return;
  _active = night;
  LOGI(T_nightmode, printf, "night mode %s\n", night ? "on" : "off");
  display.setDimmer(night ? _cfg.div : 1);
}

void NightMode::mkEmbUIpage(Interface *interf, JsonVariantConst data, const char* action){
  interf->json_frame_interface();
  interf->json_section_main("set_modcfg_nightmode", "🌙 Ночной режим");
  interf->comment("В заданные часы яркость лампы снижается в выбранное число раз. Требуется синхронизация времени (NTP).");
  interf->json_section_line();
    interf->time(T_from, fmt_hhmm(_cfg.from), "Начало ночи");
    interf->time(T_to, fmt_hhmm(_cfg.to), "Конец ночи");
  interf->json_section_end();
  interf->select(T_div, _cfg.div, "Снижение яркости");
    interf->option(2, "в 2 раза (на 50%)");
    interf->option(4, "в 4 раза (на 75%)");
    interf->option(8, "в 8 раз (на 87%)");
  interf->json_section_end();
  mkEmbUIpage_footer(interf);
}
