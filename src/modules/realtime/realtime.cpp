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

#ifdef LAMP_FEATURE_REALTIME
#include "realtime.hpp"
#include "lamp.h"
#include "log.h"

#define E131_PORT           5568
#define ARTNET_PORT         6454
#define DDP_PORT            4048
#define PIXELS_PER_UNIVERSE 170         // 510 DMX channels / 3
#define PWR_REQ_INTERVAL    5000        // do not repeat power-on requests more often than this, ms

static constexpr const char* T_e131 = "e131";
static constexpr const char* T_artnet = "artnet";
static constexpr const char* T_ddp = "ddp";
static constexpr const char* T_universe = "universe";
static constexpr const char* T_artnet_universe = "anuniverse";
static constexpr const char* T_autopwr = "autopwr";

RealtimeReceiver::RealtimeReceiver() : GenericModule(T_realtime){
  _cb.id = (size_t)this;
  _cb.callback = [this](LedFB_GFX *gfx){ _draw(gfx); };
}

RealtimeReceiver::~RealtimeReceiver(){
  stop();
}

void RealtimeReceiver::load_cfg(JsonVariantConst cfg){
  _cfg.e131 = cfg[T_e131] | true;
  _cfg.artnet = cfg[T_artnet] | true;
  _cfg.ddp = cfg[T_ddp] | true;
  _cfg.universe = cfg[T_universe] | 1;
  _cfg.artnet_universe = cfg[T_artnet_universe] | 0;
  _cfg.timeout = cfg[T_timeout] | 2500;
  _cfg.autopwr = cfg[T_autopwr] | true;
  // restart listeners with a new config
  if (_running){
    stop();
    start();
  }
}

void RealtimeReceiver::generate_cfg(JsonVariant cfg) const {
  cfg[T_e131] = _cfg.e131;
  cfg[T_artnet] = _cfg.artnet;
  cfg[T_ddp] = _cfg.ddp;
  cfg[T_universe] = _cfg.universe;
  cfg[T_artnet_universe] = _cfg.artnet_universe;
  cfg[T_timeout] = _cfg.timeout;
  cfg[T_autopwr] = _cfg.autopwr;
}

void RealtimeReceiver::mkEmbUIpage(Interface *interf, JsonVariantConst data, const char* action){
  interf->json_frame_interface();
  interf->json_section_main("set_modcfg_realtime", "📡 Поток E1.31 / Art-Net / DDP");
  interf->comment("Прием изображения по сети от xLights, Hyperion, LedFx, Jinx! и т.п. Пока идет поток, он выводится поверх эффекта. Пиксели нумеруются построчно, начиная с левого верхнего угла.");
  interf->checkbox(T_e131, _cfg.e131, "E1.31 (sACN), порт 5568");
  interf->number_constrained(T_universe, static_cast<int>(_cfg.universe), "E1.31: первая вселенная (universe)", 1, 1, 63999);
  interf->checkbox(T_artnet, _cfg.artnet, "Art-Net, порт 6454");
  interf->number_constrained(T_artnet_universe, static_cast<int>(_cfg.artnet_universe), "Art-Net: первая вселенная (universe)", 1, 0, 32767);
  interf->checkbox(T_ddp, _cfg.ddp, "DDP, порт 4048");
  interf->number_constrained(T_timeout, static_cast<int>(_cfg.timeout), "Возврат к эффекту при отсутствии потока, мс", 100, 100, 60000);
  interf->checkbox(T_autopwr, _cfg.autopwr, "Включать лампу при получении потока");
  mkEmbUIpage_footer(interf);
}

void RealtimeReceiver::start(){
  auto canvas = display.getCanvas();
  if (!canvas){
    LOGW(T_realtime, println, "display is not configured");
    return;
  }

  {
    std::lock_guard<std::mutex> lock(_bmtx);
    _w = canvas->w();
    _h = canvas->h();
    _buff.assign(_w * _h, CRGB::Black);
  }

  if (_cfg.e131 && _udp_e131.listen(E131_PORT))
    _udp_e131.onPacket([this](AsyncUDPPacket& p){ _on_e131(p); });
  if (_cfg.artnet && _udp_artnet.listen(ARTNET_PORT))
    _udp_artnet.onPacket([this](AsyncUDPPacket& p){ _on_artnet(p); });
  if (_cfg.ddp && _udp_ddp.listen(DDP_PORT))
    _udp_ddp.onPacket([this](AsyncUDPPacket& p){ _on_ddp(p); });

  display.attachOverlay(_cb);
  _running = true;
  LOGI(T_realtime, printf, "listening, %ux%u px, e131:%u artnet:%u ddp:%u\n", _w, _h, _cfg.e131, _cfg.artnet, _cfg.ddp);
}

void RealtimeReceiver::stop(){
  _running = false;
  display.detachOverlay(_cb.id);
  _udp_e131.close();
  _udp_artnet.close();
  _udp_ddp.close();
}

void RealtimeReceiver::_put_pixels(size_t pixel_offset, const uint8_t* data, size_t len){
  std::lock_guard<std::mutex> lock(_bmtx);
  // Unrelated universes and incomplete RGB values must not activate the overlay or power.
  if (pixel_offset >= _buff.size() || len < 3) return;
  for (size_t i = 0; i + 2 < len && pixel_offset < _buff.size(); i += 3, ++pixel_offset)
    _buff[pixel_offset] = CRGB(data[i], data[i+1], data[i+2]);

  _last_pkt = millis();

  // wake up the lamp if stream arrives while it is off
  if (_cfg.autopwr && !myLamp.getPwr() && millis() - _last_pwr_req > PWR_REQ_INTERVAL){
    _last_pwr_req = millis();
    EVT_POST(LAMP_SET_EVENTS, e2int(evt::lamp_t::pwron));
  }
}

void RealtimeReceiver::_on_e131(AsyncUDPPacket& p){
  const uint8_t* d = p.data();
  size_t len = p.length();
  // root layer identifier and DMX start code
  if (len < 126 || memcmp(d + 4, "ASC-E1.17", 9) || d[125] != 0) return;
  uint16_t universe = (d[113] << 8) | d[114];
  if (universe < _cfg.universe) return;
  // property value count includes start code
  size_t cnt = ((d[123] << 8) | d[124]) - 1;
  cnt = std::min(cnt, len - 126);
  _put_pixels((universe - _cfg.universe) * PIXELS_PER_UNIVERSE, d + 126, cnt);
}

void RealtimeReceiver::_on_artnet(AsyncUDPPacket& p){
  const uint8_t* d = p.data();
  size_t len = p.length();
  // ArtDMX packet, opcode 0x5000 (little endian)
  if (len < 18 || memcmp(d, "Art-Net", 8) || d[8] != 0x00 || d[9] != 0x50) return;
  uint16_t universe = d[14] | (d[15] << 8);
  if (universe < _cfg.artnet_universe) return;
  size_t cnt = std::min<size_t>((d[16] << 8) | d[17], len - 18);
  _put_pixels((universe - _cfg.artnet_universe) * PIXELS_PER_UNIVERSE, d + 18, cnt);
}

void RealtimeReceiver::_on_ddp(AsyncUDPPacket& p){
  const uint8_t* d = p.data();
  size_t len = p.length();
  if (len < 10 || (d[0] & 0xc0) != 0x40) return;      // protocol version 1
  // only RGB 8 bit data is supported (or undefined data type)
  if (d[2] && (d[2] & 0x3f) != 0x0b) return;
  size_t hdr = (d[0] & 0x10) ? 14 : 10;                 // timecode present
  if (len < hdr) return;
  uint32_t offset = (d[4] << 24) | (d[5] << 16) | (d[6] << 8) | d[7];    // in bytes
  size_t cnt = std::min<size_t>((d[8] << 8) | d[9], len - hdr);
  _put_pixels(offset / 3, d + hdr, cnt);
}

void RealtimeReceiver::_draw(LedFB_GFX *gfx){
  if (!_last_pkt || millis() - _last_pkt > _cfg.timeout) return;    // no active stream, effect is shown

  std::unique_lock<std::mutex> lock(_bmtx, std::defer_lock);
  if (!lock.try_lock()) return;
  size_t i = 0;
  for (uint16_t y = 0; y != _h; ++y)
    for (uint16_t x = 0; x != _w; ++x)
      gfx->writePixel(x, y, _buff[i++]);
}

#endif  // LAMP_FEATURE_REALTIME
