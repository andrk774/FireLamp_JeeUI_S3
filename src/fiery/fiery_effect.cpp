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

#include "fiery_effect.hpp"
#include "fiery_compat.h"
#include "evtloop.h"
#include "log.h"

#include "fiery_map.inc"

int EffectFiery::fieryId(effect_t eid){
  for (const auto &i : fiery_map)
    if (i.first == eid) return i.second;
  return -1;
}

EffectFiery::EffectFiery(LedFB<CRGB> *framebuffer, uint8_t fiery_id) : EffectCalc(framebuffer), _fid(fiery_id) {
  // effects state is kept in compatibility layer globals, only one instance could run at a time
  // canvas could be larger than max supported size, clear it to avoid garbage outside of effect's area
  fb->clear();
  _ok = fiery::begin(fb->w(), fb->h());
  if (!_ok)
    LOGE(T_Effect, println, "FieryLedLamp effect: no memory for buffer");
  fiery::modes[_fid].Speed = fiery::defaultSettings[_fid][1];
  fiery::modes[_fid].Scale = fiery::defaultSettings[_fid][2];
}

EffectFiery::~EffectFiery(){
  fiery::end();
}

void EffectFiery::setControl(size_t idx, int32_t value){
  switch (idx){
    case 0:
      fiery::modes[_fid].Speed = constrain(value, 1, 255);
      break;
    case 1:
      fiery::modes[_fid].Scale = constrain(value, 0, 255);
      break;
    default:;
  }
  // effects re-read settings on 'loadingFlag'
  fiery::loadingFlag = true;
}

bool EffectFiery::run(){
  if (!_ok || !fiery::run(_fid)) return false;

  // copy buffer to canvas, FieryLedLamp's y axis goes from bottom to top
  const uint16_t w = fiery::matrixWidth, h = fiery::matrixHeight;
  const CRGB *src = fiery::leds;
  for (uint16_t y = 0; y != h; ++y)
    for (uint16_t x = 0; x != w; ++x)
      fb->at(x, h - 1 - y) = src[y * w + x];
  return true;
}

// FireLamp hook for effects that power off the lamp
void fiery::lampPowerOff(){
  EVT_POST(LAMP_SET_EVENTS, e2int(evt::lamp_t::pwroff));
}
