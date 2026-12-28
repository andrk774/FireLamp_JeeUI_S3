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
#include "freertos/queue.h"
#include "gear_logic.hpp"
#ifdef FIRELAMP_PRO
#include "gear_rc5.hpp"
#endif

/**
 * @brief IR remote control (NEC protocol) with key learning from WebUI
 * (idea from FieryLedLamp project)
 */
class IRRemote : public GenericModule {
public:
  // actions that could be bound to remote keys
  enum class action_t : uint8_t {
    none = 0,
    pwrtoggle, pwron, pwroff,
    brtup, brtdown,
    next, prev, rnd,
    demo,
    sleep30,
    clock,
#ifdef FIRELAMP_PRO
    red, green, blue, white, warm, orange, yellow, mint, cyan, sky, violet, pink,
    redUp, redDown, greenUp, greenDown, blueUp, blueDown,
    garland, flame, music, stairsUp, stairsDown, sunset, ambient, endShow,
#ifdef LAMP_FEATURE_RADIO
    radioToggle, radioPrev, radioNext, radioDown, radioUp,
#endif
#endif
    count       // number of actions
  };

private:
  int _gpio{-1};
  std::array<uint32_t, static_cast<size_t>(action_t::count)> _codes{};   // key code for each action, 0 - not set

  QueueHandle_t _q{nullptr};
  TaskHandle_t _task_h{nullptr};
  volatile bool _run{false};

  // ISR decoder state
  volatile int64_t _last_edge{0};
  volatile uint32_t _data{0};
  volatile uint8_t _bits{0};
  volatile bool _rx{false};
  volatile int64_t _last_frame{0};

  gear::Key _key;
  uint32_t _lastToggle{0};
#ifdef FIRELAMP_PRO
  gear::RC5 _rc5;
  int64_t _change=0;
  decltype(_codes) _before{};
  bool _hasUndo=false;
  void _snapshot() const;
#endif
  // learning
  action_t _learn{action_t::none};
  uint32_t _learn_until{0};
  uint32_t _last_code{0};

  static void IRAM_ATTR _isr(void* arg);
  static void _task(void* self){ static_cast<IRRemote*>(self)->_loop(); }
  void _loop();
  void _on_code(uint32_t code, bool repeat);
  void _exec(action_t a, bool repeat);
  void _publish(const char* msg = nullptr);

  // pack class configuration into JsonObject
  void generate_cfg(JsonVariant cfg) const override;

  // load class configuration from a JsonObject
  void load_cfg(JsonVariantConst cfg) override;

public:
  IRRemote();
  ~IRRemote();

  void start() override;
  void stop() override;

  // build module's setup page
  void mkEmbUIpage(Interface *interf, JsonVariantConst data, const char* action) override;
};
