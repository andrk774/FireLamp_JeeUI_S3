// FireLamp_JeeUI, GPL-3.0-or-later. See nightmode.cpp for authors and license.
#pragma once
void NightMode::_check(){
  std::time_t now = localClockNow();
  bool night{false};
  if (now > TIME_VALID_EPOCH){
    std::tm t;
    clockFields(&now, &t);
    uint16_t m = t.tm_hour * 60 + t.tm_min;
    night = _cfg.from < _cfg.to ? (m >= _cfg.from && m < _cfg.to) : (m >= _cfg.from || m < _cfg.to);
  }

  if (night == _active && display.getDimmer() == (night ? _cfg.div : 1)) return;
  _active = night;
  LOGI(T_nightmode, printf, "night mode %s\n", night ? "on" : "off");
  display.setDimmer(night ? _cfg.div : 1);
}
