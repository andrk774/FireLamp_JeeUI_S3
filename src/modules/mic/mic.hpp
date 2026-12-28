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
#include "modules/mod_manager.hpp"
#include "driver/i2s_std.h"

/**
 * @brief I2S digital microphone (INMP441, SPH0645, ...) sound analyzer
 * calculates volume and spectrum bands and feeds it to sound reactive effects via audio::set()
 */
class MicI2S : public GenericModule {

  struct MicCfg {
    int sck{-1}, ws{-1}, sd{-1};
    bool right{false};
    unsigned window{512};
    uint32_t gain{8};
    uint32_t noise{10};         // noise floor, percents
  };

  MicCfg _cfg;
  i2s_chan_handle_t _rx{nullptr};
  TaskHandle_t _task_h{nullptr};
  volatile bool _run{false};

  static void _task(void* self){ static_cast<MicI2S*>(self)->_loop(); }
  void _loop();

  // pack class configuration into JsonObject
  void generate_cfg(JsonVariant cfg) const override;

  // load class configuration from a JsonObject
  void load_cfg(JsonVariantConst cfg) override;

public:
  MicI2S() : GenericModule(T_mic) {}
  ~MicI2S(){ stop(); }

  void start() override;
  void stop() override;

  // build module's setup page
  void mkEmbUIpage(Interface *interf, JsonVariantConst data, const char* action) override;
};
