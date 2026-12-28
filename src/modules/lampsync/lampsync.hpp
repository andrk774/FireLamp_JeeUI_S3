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
#include "AsyncUDP.h"
#ifdef FIRELAMP_PRO
#include "bridge_sync.hpp"
#include <atomic>
#endif

/**
 * @brief Synchronization of several lamps in a local network
 * lamps within the same group follow each other's power state, brightness and current effect
 * state changes are broadcasted via UDP (idea from FieryLedLamp project)
 */
class LampSync : public GenericModule {

  struct SyncCfg {
    uint8_t group{1};
    uint8_t percent{100};
#ifdef FIRELAMP_PRO
    bool extended{false};
#endif
    bool send{true}, receive{true};
    bool pwr{true}, brt{true}, eff{true};
  };

  // lamp state snapshot
  struct state_t {
    bool pwr{false};
    uint8_t brt{0};         // brightness 0-255
    uint32_t eff{0};
    bool operator==(const state_t &o) const { return pwr == o.pwr && brt == o.brt && eff == o.eff; }
  };

  SyncCfg _cfg;
  AsyncUDP _udp;
  Task _ticker;
  state_t _last;            // last sent/applied state
#ifdef FIRELAMP_PRO
  uint32_t _session{},_sequence{};
  bridge::Controls _controls{},_pending{};
  uint32_t _pendingEffect{},_pendingAt{};
  std::atomic<uint32_t> _mute_until{0};
#else
  uint32_t _mute_until{0};
#endif
    // do not broadcast own state till this moment, to avoid echoes after applying remote state
  uint32_t _self_id;
  uint32_t _sentAt{0};

  state_t _get_state() const;
  void _check();
  void _send(const state_t &s);
  void _on_packet(AsyncUDPPacket& p);

  // pack class configuration into JsonObject
  void generate_cfg(JsonVariant cfg) const override;

  // load class configuration from a JsonObject
  void load_cfg(JsonVariantConst cfg) override;

public:
  LampSync();
  ~LampSync();

  void start() override;
  void stop() override;

  // build module's setup page
  void mkEmbUIpage(Interface *interf, JsonVariantConst data, const char* action) override;
};
