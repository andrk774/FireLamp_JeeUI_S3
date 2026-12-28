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
#include "display.hpp"
#include "AsyncUDP.h"
#include <atomic>
#ifdef FIRELAMP_PRO
#include "bridge_stream.hpp"
#endif

/**
 * @brief Realtime UDP pixel stream receiver
 * supports E1.31 (sACN), Art-Net and DDP protocols, i.e. could be used with xLights, Hyperion, LedFx, Jinx!, etc...
 * received frames are drawn as a display overlay over the running effect,
 * effect is shown back when stream stops for a 'timeout' period
 */
class RealtimeReceiver : public GenericModule {

  struct RealtimeCfg {
    bool e131{true}, artnet{true}, ddp{true};
    // first universe used for the panel, E1.31 universes start from 1, Art-Net from 0
    uint16_t universe{1}, artnet_universe{0};
    // stream timeout, ms
    uint32_t timeout{2500};
    // power on the lamp when stream starts
    bool autopwr{true};
  };

#ifdef FIRELAMP_PRO
  bridge::Stream _stream;
  std::vector<CRGB> _next;
  uint32_t _since{},_frames{};
  bool _multicast=false;
  unsigned _joined=0,_firstGroup=0;
  uint32_t _lastMulticast{};
  void _leaveGroups();
  unsigned _channel{1},_reserve{0},_prefer{0};
  void _packet(AsyncUDPPacket &pkt,bridge::Stream::Protocol type,unsigned weight,
               unsigned sequence,unsigned index,const uint8_t *bytes,size_t len);
#endif
  RealtimeCfg _cfg;
  AsyncUDP _udp_e131, _udp_artnet, _udp_ddp;

  // received pixels buffer and it's dimensions
  std::vector<CRGB> _buff;
  uint16_t _w{0}, _h{0};
  std::mutex _bmtx;

  volatile uint32_t _last_pkt{0};
  uint32_t _last_pwr_req{0};
  overlay_cb_t _cb{};
  bool _running{false};

  void _on_e131(AsyncUDPPacket& p);
  void _on_artnet(AsyncUDPPacket& p);
  void _on_ddp(AsyncUDPPacket& p);

  // copy RGB triplets into buffer starting from specified pixel
  void _put_pixels(size_t pixel_offset, const uint8_t* data, size_t len);

  void _draw(LedFB_GFX *gfx);

  // pack class configuration into JsonObject
  void generate_cfg(JsonVariant cfg) const override;

  // load class configuration from a JsonObject
  void load_cfg(JsonVariantConst cfg) override;

public:
  // Only one realtime module can own the overlay.
  inline static std::atomic<uint32_t> last_data{0}, timeout_ms{2500};
  static bool active(){
    const uint32_t last = last_data.load();
    return last && uint32_t(millis()-last) <= timeout_ms.load();
  }
#ifdef FIRELAMP_PRO
  inline static std::atomic<uint32_t> source{},proto{},fps{},lost{},stale{},incomplete{},lastPacket{};
  inline static std::atomic<bool> blocked{};
  inline static std::atomic<unsigned> groups{};
#endif
  RealtimeReceiver();
  ~RealtimeReceiver();

  void start() override;
  void stop() override;

  // build module's setup page
  void mkEmbUIpage(Interface *interf, JsonVariantConst data, const char* action) override;
};
