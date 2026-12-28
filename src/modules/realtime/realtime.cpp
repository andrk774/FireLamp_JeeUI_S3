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
#include <algorithm>
#include "lamp.h"
#include "log.h"
#ifdef FIRELAMP_PRO
#include "bridge_fade.hpp"
#include "lwip/igmp.h"
#include "lwip/priv/tcpip_priv.h"
// A single bound socket listens for unicast and all joined universes.
// Pair every IGMP join with a leave, including failed multi-group startup.
struct UniverseCall {
  struct tcpip_api_call_data api;
  ip4_addr_t address;
  bool join;
};
static err_t changeUniverse(struct tcpip_api_call_data *data){
  auto &request=*reinterpret_cast<UniverseCall*>(data);
  const ip4_addr_t any{};
  return request.join?igmp_joingroup(&any,&request.address):
                      igmp_leavegroup(&any,&request.address);
}
static bool universeMembership(unsigned universe,bool join){
  UniverseCall request{};
  request.join=join;
  IP4_ADDR(&request.address,239,255,universe>>8,universe&255);
  return tcpip_api_call(changeUniverse,&request.api)==ERR_OK;
}
void RealtimeReceiver::_leaveGroups(){
  while(_joined)universeMembership(_firstGroup+--_joined,false);
  groups=0;
}
#endif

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
  _cfg.timeout = std::clamp<uint32_t>(cfg[T_timeout] | 2500U, 100U, 60000U);
  timeout_ms = _cfg.timeout;
  _cfg.autopwr = cfg[T_autopwr] | true;
#ifdef FIRELAMP_PRO
  _multicast=cfg["sacnMulticast"]|false;
  _channel=std::clamp(cfg["dmxFirst"]|1u,1u,510u);
  _reserve=std::min(cfg["skipRows"]|0u,255u);
  _prefer=std::min(cfg["prefer"]|0u,3u);
#endif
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
#ifdef FIRELAMP_PRO
  cfg["sacnMulticast"]=_multicast;
  cfg["dmxFirst"]=_channel;cfg["skipRows"]=_reserve;cfg["prefer"]=_prefer;
#endif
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
#ifdef FIRELAMP_PRO
  interf->checkbox("sacnMulticast",_multicast,"E1.31 multicast · до 7 вселенных и 10 кадров/с");
  interf->number_constrained("dmxFirst",int(_channel),"Первый канал в стартовой вселенной",1,1,510);
  interf->number_constrained("skipRows",int(_reserve),"Оставить верхние строки для часов",1,0,255);
  interf->number_constrained("prefer",int(_prefer),"Приоритет 0 авто · 1 sACN · 2 Art-Net · 3 DDP",1,0,3);
#endif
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
#ifdef FIRELAMP_PRO
    _next.assign(_buff.size(),CRGB::Black);
    _stream.reset(_buff.size(),_channel);
    _since=millis();_frames=0;
    source=0;proto=0;fps=0;lost=0;stale=0;incomplete=0;lastPacket=0;
#endif
  }

  if (_cfg.e131 && _udp_e131.listen(E131_PORT)){
#ifdef FIRELAMP_PRO
    _lastMulticast=0;
    _firstGroup=_cfg.universe;
    unsigned total=_stream.seen.size();
    if(_multicast && total && total<=7 && _firstGroup && _firstGroup+total<=64000){
      while(_joined<total && universeMembership(_firstGroup+_joined,true))++_joined;
      if(_joined!=total)_leaveGroups();
      groups=_joined;
    }
#endif
    _udp_e131.onPacket([this](AsyncUDPPacket& p){ _on_e131(p); });
  }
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
#ifdef FIRELAMP_PRO
  _leaveGroups();
#endif
  _udp_artnet.close();
  _udp_ddp.close();
  _last_pkt = last_data = 0;
}

#include "pixel_receiver.ipp"

#ifdef FIRELAMP_PRO
void RealtimeReceiver::_packet(AsyncUDPPacket &pkt,bridge::Stream::Protocol type,unsigned weight,
                              unsigned sequence,unsigned index,const uint8_t *bytes,size_t len){
  if(blocked)return;
  std::lock_guard<std::mutex> lock(_bmtx);
  const auto now=millis();
  const bool multicast=type==bridge::Stream::sacn && pkt.isMulticast();
  if(multicast && (!_joined || (_lastMulticast && now-_lastMulticast<100)))return;
  if(type!=bridge::Stream::ddp && !index){
    if(len<_channel-1)return;
    len-=_channel-1;bytes+=_channel-1;
  }
  if(_prefer==unsigned(type))weight+=201;
  const bool ok=_stream.accept(type,uint32_t(pkt.remoteIP()),weight,sequence,index,len/3,now,_cfg.timeout);
  lost=_stream.lost;stale=_stream.stale;incomplete=_stream.incomplete;
  if(!ok)return;
  source=_stream.ip;proto=unsigned(type);lastPacket=now;
  size_t pos=type==bridge::Stream::ddp?index:_stream.offset(index);
  const size_t count=std::min<size_t>(len/3,_next.size()-pos);
  for(size_t i=0;i<count;++i,bytes+=3)_next[pos+i]=CRGB(bytes[0],bytes[1],bytes[2]);
  if(!_stream.complete())return;
  if(multicast)_lastMulticast=now;
  _buff.swap(_next);
  ++_frames;
  if(now-_since>=1000){
    fps=1000u*_frames/(now-_since);_frames=0;_since=now;
  }
  _last_pkt=now;last_data=now;
  if(_cfg.autopwr && !myLamp.getPwr() && now-_last_pwr_req>PWR_REQ_INTERVAL){
    _last_pwr_req=now;
    EVT_POST(LAMP_SET_EVENTS,e2int(evt::lamp_t::pwron));
  }
}
#endif

void RealtimeReceiver::_on_e131(AsyncUDPPacket& p){
  const uint8_t* d = p.data();
  size_t len = p.length();
  // root layer identifier and DMX start code
  if (len < 126 || memcmp(d + 4, "ASC-E1.17", 9) || d[125] != 0) return;
  uint16_t universe = (d[113] << 8) | d[114];
  if (universe < _cfg.universe) return;
  // property value count includes start code
  size_t count = (d[123] << 8) | d[124];
  if (count < 4 || count > 513 || count-1 > len-126) return;
  size_t cnt = count-1;
#ifdef FIRELAMP_PRO
  if(!universe || universe>63999 || d[108]>200 || (d[112]&0xc0))return;
  _packet(p,bridge::Stream::sacn,d[108],d[111],universe-_cfg.universe,d+126,cnt);
#else
  _put_pixels((universe - _cfg.universe) * PIXELS_PER_UNIVERSE, d + 126, cnt);
#endif
}

void RealtimeReceiver::_on_artnet(AsyncUDPPacket& p){
  const uint8_t* d = p.data();
  size_t len = p.length();
  // ArtDMX packet, opcode 0x5000 (little endian)
  if (len < 18 || memcmp(d, "Art-Net", 8) || d[8] != 0x00 || d[9] != 0x50) return;
  uint16_t universe = d[14] | (d[15] << 8);
  if (universe < _cfg.artnet_universe) return;
  size_t cnt = (d[16] << 8) | d[17];
  if (cnt > 512 || cnt > len-18) return;
#ifdef FIRELAMP_PRO
  _packet(p,bridge::Stream::artnet,100,d[12],universe-_cfg.artnet_universe,d+18,cnt);
#else
  _put_pixels((universe - _cfg.artnet_universe) * PIXELS_PER_UNIVERSE, d + 18, cnt);
#endif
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
  size_t cnt = (d[8] << 8) | d[9];
  if (cnt > len-hdr || offset % 3 || cnt % 3) return;
#ifdef FIRELAMP_PRO
  _packet(p,bridge::Stream::ddp,100,d[1]&15,offset/3,d+hdr,cnt);
#else
  _put_pixels(offset / 3, d + hdr, cnt);
#endif
}

void RealtimeReceiver::_draw(LedFB_GFX *gfx){
#ifndef FIRELAMP_PRO
  if (!_last_pkt || millis() - _last_pkt > _cfg.timeout) return;
#endif

  std::unique_lock<std::mutex> lock(_bmtx, std::defer_lock);
  if (!lock.try_lock()) return;
  size_t i = 0;
#ifdef FIRELAMP_PRO
  const uint32_t age=millis()-_last_pkt;
  if(blocked||!_last_pkt||age>=_cfg.timeout+500)return;
  const unsigned fade=age>_cfg.timeout?age-_cfg.timeout:0;
  auto frame=display.getCanvas();
  if(!frame || frame->w()!=_w || frame->h()!=_h)return;
  i=std::min<unsigned>(_reserve,_h)*_w;
  for(uint16_t y=std::min<unsigned>(_reserve,_h);y<_h;++y){
    for(uint16_t x=0;x<_w;++x){
      CRGB pixel=_buff[i++];
      if(fade){
        const auto &under=frame->at(x,y);
        pixel.r=bridge::dissolve(pixel.r,under.r,fade);
        pixel.g=bridge::dissolve(pixel.g,under.g,fade);
        pixel.b=bridge::dissolve(pixel.b,under.b,fade);
      }
      gfx->writePixel(x,y,pixel);
    }
  }
#else
  for (uint16_t y = 0; y != _h; ++y)
    for (uint16_t x = 0; x != _w; ++x)
      gfx->writePixel(x, y, _buff[i++]);
#endif
}

#endif  // LAMP_FEATURE_REALTIME
