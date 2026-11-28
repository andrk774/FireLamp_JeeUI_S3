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

#pragma once
#include "effectworker.h"

/**
 * @brief FireLamp effect that runs one of the FieryLedLamp effects via compatibility layer
 * controls: 0 - speed (1-255), 1 - scale (1-100), same as in FieryLedLamp
 */
class EffectFiery : public EffectCalc {
  const uint8_t _fid;     // FieryLedLamp effect id
  bool _ok;               // buffers allocated

public:
  EffectFiery(LedFB<CRGB> *framebuffer, uint8_t fiery_id);
  ~EffectFiery();

  bool run() override;
  void setControl(size_t idx, int32_t value) override;

  /**
   * @brief get FieryLedLamp effect id for FireLamp effect
   * @return int FieryLedLamp id or -1 if effect is not a FieryLedLamp one
   */
  static int fieryId(effect_t eid);
};
