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

/**
 * @brief Night mode - reduces display brightness in 2/4/8 times during specified night hours
 * (idea from FieryLedLamp project)
 */
class NightMode : public GenericModule {

  struct NightCfg {
    uint16_t from{22 * 60}, to{7 * 60};     // night start/end, minutes since midnight
    uint8_t div{4};                         // brightness divider
  };

  NightCfg _cfg;
  Task _ticker;
  bool _active{false};

  void _check();

  // pack class configuration into JsonObject
  void generate_cfg(JsonVariant cfg) const override;

  // load class configuration from a JsonObject
  void load_cfg(JsonVariantConst cfg) override;

public:
  NightMode();
  ~NightMode();

  void start() override;
  void stop() override;

  // build module's setup page
  void mkEmbUIpage(Interface *interf, JsonVariantConst data, const char* action) override;
};
