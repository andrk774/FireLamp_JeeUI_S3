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

#include "lampsync.hpp"
#include "lamp.h"
#include "esp_mac.h"
#include "log.h"
#ifdef FIRELAMP_PRO
#include <esp_random.h>
#include "bridge_device.hpp"
#endif

#define SYNC_PORT           4213
#define SYNC_CHECK_PERIOD   500         // state polling period, ms
#define SYNC_MUTE_TIME      2000        // echo suppression time after applying remote state, ms

static constexpr const char* T_group = "group";
static constexpr const char* T_send = "send";
static constexpr const char* T_receive = "receive";
static constexpr const char* T_pwr = "pwr";
static constexpr const char* T_brt = "brt";
static constexpr const char* T_eff = "eff";

// UDP packet
struct __attribute__((packed)) sync_pkt_t {
  char magic[4];            // "FLS1"
  uint8_t group;
  uint32_t origin;          // sender id
  uint8_t pwr;
  uint8_t brt;
  uint32_t eff;
};

#ifdef FIRELAMP_PRO
// Fixed layout for Pro-to-Pro packets. ESP32 transmitters use little endian.
// The extended protocol is opt-in. It never mixes legacy packets into a group.
struct sync2_t {
  sync_pkt_t state;
  uint8_t leader;
  uint32_t session, sequence;
  char name[24];
  uint8_t mask;
  uint8_t values[16];
  uint8_t reserved[3];
};
static_assert(sizeof(sync2_t)==68,"FLS2 wire format");
#endif

LampSync::LampSync() : GenericModule(T_lampsync), _ticker(SYNC_CHECK_PERIOD, TASK_FOREVER, [this](){ _check(); }, &ts, false) {
  uint8_t mac[6];
  esp_read_mac(mac, ESP_MAC_WIFI_STA);
  _self_id = uint32_t(mac[2]) << 24 | mac[3] << 16 | mac[4] << 8 | mac[5];
}

LampSync::~LampSync(){
  stop();
}

void LampSync::load_cfg(JsonVariantConst cfg){
#ifdef FIRELAMP_PRO
  _cfg.extended=cfg["sync2"]|false;
#endif
  _cfg.percent = constrain((cfg["percent"] | 100),1,100);
  _cfg.group = cfg[T_group] | 1;
  _cfg.send = cfg[T_send] | true;
  _cfg.receive = cfg[T_receive] | true;
  _cfg.pwr = cfg[T_pwr] | true;
  _cfg.brt = cfg[T_brt] | true;
  _cfg.eff = cfg[T_eff] | true;
}

void LampSync::generate_cfg(JsonVariant cfg) const {
#ifdef FIRELAMP_PRO
  cfg["sync2"]=_cfg.extended;
#endif
  cfg["percent"] = _cfg.percent;
  cfg[T_group] = _cfg.group;
  cfg[T_send] = _cfg.send;
  cfg[T_receive] = _cfg.receive;
  cfg[T_pwr] = _cfg.pwr;
  cfg[T_brt] = _cfg.brt;
  cfg[T_eff] = _cfg.eff;
}

void LampSync::start(){
#ifdef FIRELAMP_PRO
  if(!_session)_session=esp_random()|1u;
  _controls={};_pending={};
  {
    std::lock_guard<std::mutex> guard(bridge::groupLock);
    bridge::group.clear();
    bridge::localLeader=_cfg.extended && _cfg.send && !_cfg.receive;
  }
#endif
  _last = _get_state();
  if (_udp.listen(SYNC_PORT))
    _udp.onPacket([this](AsyncUDPPacket& p){ _on_packet(p); });
  _ticker.enable();
  LOGI(T_lampsync, printf, "started, group:%u\n", _cfg.group);
}

void LampSync::stop(){
  _ticker.disable();
  _udp.close();
#ifdef FIRELAMP_PRO
  std::lock_guard<std::mutex> guard(bridge::groupLock);
  bridge::group.clear();bridge::localLeader=false;bridge::syncLast=0;
#endif
}

LampSync::state_t LampSync::_get_state() const {
  state_t s;
  s.pwr = myLamp.getPwr();
  s.brt = myLamp.getBrightnessScale() ? myLamp.getBrightness() * 255 / myLamp.getBrightnessScale() : 0;
  s.eff = e2int(myLamp.effwrkr.getCurrentEffectNumber());
  return s;
}

void LampSync::_check(){
  state_t s = _get_state();
  const uint32_t now=millis();
#ifdef FIRELAMP_PRO
  if(_cfg.extended){
    std::lock_guard<std::mutex> guard(bridge::groupLock);
    if(_pending.mask && now-_pendingAt>3000)_pending={};
    bridge::Controls local{};
    if(_cfg.eff && myLamp.effwrkr.studioControls(s.eff,[&](const auto& items){
      for(auto &c:items){
        const unsigned i=c.getIdx();
        if(i>=4)continue;
        int value=_pending.v[i];
        if(_pendingEffect==s.eff && (_pending.mask&(1u<<i)) &&
           value>=c.getMin() && value<=c.getMax() && c.getVal()!=value)
          myLamp.effwrkr.setControlValue(i,value);
        local.mask|=1u<<i;local.v[i]=c.getVal();
      }
      if(_pendingEffect==s.eff)_pending={};
      return true;
    })){
      if(!(_controls==local))_last.eff=~s.eff;
      _controls=local;
    }else if(s.eff!=_last.eff)_controls={};
  }
#endif
  // A send-only leader refreshes late receivers without causing echoes.
  if (s == _last && (_cfg.receive || !_cfg.send || now-_sentAt < 10000)) return;
  // state changed after applying remote command, it's not a local change
  if (_mute_until && int32_t(now-_mute_until)<0){
    _last = s;
    return;
  }
  _mute_until=0;
  _last = s;
  if (_cfg.send && WiFi.isConnected())
    _send(s);
}

void LampSync::_send(const state_t &s){
  _sentAt=millis();
#ifdef FIRELAMP_PRO
  bridge::syncLast=_sentAt;
#endif
  sync_pkt_t p{};
  memcpy(p.magic, "FLS1", 4);
  p.group = _cfg.group;
  p.origin = _self_id;
  p.pwr = s.pwr;
  p.brt = s.brt;
  p.eff = s.eff;
#ifdef FIRELAMP_PRO
  if(_cfg.extended){
    sync2_t ext{};
    ext.state=p;ext.state.magic[3]='2';
    ext.session=_session;ext.sequence=++_sequence;ext.leader=!_cfg.receive;
    snprintf(ext.name,sizeof(ext.name),"%s",String(embui.hostname()).c_str());
    ext.mask=_controls.mask;
    memcpy(ext.values,_controls.v,sizeof(ext.values));
    _udp.broadcastTo(reinterpret_cast<uint8_t*>(&ext),sizeof(ext),SYNC_PORT);
    return;
  }
#endif
  _udp.broadcastTo(reinterpret_cast<uint8_t*>(&p), sizeof(p), SYNC_PORT);
  LOGD(T_lampsync, printf, "sent pwr:%u brt:%u eff:%u\n", p.pwr, p.brt, p.eff);
}

void LampSync::_on_packet(AsyncUDPPacket& pkt){
  sync_pkt_t p;
#ifdef FIRELAMP_PRO
  if(_cfg.extended){
    if(pkt.length()!=sizeof(sync2_t))return;
    sync2_t ext;
    memcpy(&ext,pkt.data(),sizeof(ext));p=ext.state;
    if(memcmp(p.magic,"FLS2",4)||p.group!=_cfg.group||p.origin==_self_id ||
       p.pwr>1||ext.leader>1||ext.mask>15)return;
    bridge::Peer peer{p.origin,ext.session,ext.sequence,millis(),bool(ext.leader)};
    memcpy(peer.name,ext.name,sizeof(ext.name));
    std::lock_guard<std::mutex> guard(bridge::groupLock);
    if(!bridge::group.accept(peer)||!_cfg.receive)return;
    unsigned leaders=bridge::group.leaders(peer.seen);
    if(leaders>1 || (leaders && !ext.leader)){_pending={};return;}
    if(_cfg.eff){
      _pendingAt=peer.seen;_pendingEffect=p.eff;_pending.mask=ext.mask;
      memcpy(_pending.v,ext.values,sizeof(ext.values));
    }
  }else
#endif
  {
    if (!_cfg.receive || pkt.length()!=sizeof(p))return;
    memcpy(&p,pkt.data(),sizeof(p));
    if(memcmp(p.magic,"FLS1",4)||p.group!=_cfg.group||p.origin==_self_id||p.pwr>1)return;
  }
  LOGD(T_lampsync, printf, "got pwr:%u brt:%u eff:%u\n", p.pwr, p.brt, p.eff);

#ifdef FIRELAMP_PRO
  bridge::syncLast=millis();
#endif
  _mute_until = millis() + SYNC_MUTE_TIME;

  if (_cfg.brt){
    // Per-room trim only on a follower. Never relay an attenuated value.
    int b = (p.brt * myLamp.getBrightnessScale() * (_cfg.send ? 100 : _cfg.percent) + 12750) / 25500;
    if (b != myLamp.getBrightness())
      EVT_POST_DATA(LAMP_SET_EVENTS, e2int(evt::lamp_t::brightness), &b, sizeof(b));
  }
  if (_cfg.eff && p.eff != e2int(myLamp.effwrkr.getCurrentEffectNumber())){
    for (const auto &item:myLamp.effwrkr.getEffectsList()){
      if (e2int(item.eid)!=p.eff || item.flags.hidden) continue;
      uint32_t e=p.eff;
      EVT_POST_DATA(LAMP_SET_EVENTS, e2int(evt::lamp_t::effSwitchTo), &e, sizeof(e));
      break;
    }
  }
  if (_cfg.pwr && p.pwr != myLamp.getPwr())
    EVT_POST(LAMP_SET_EVENTS, e2int(p.pwr ? evt::lamp_t::pwron : evt::lamp_t::pwroff));
}

void LampSync::mkEmbUIpage(Interface *interf, JsonVariantConst data, const char* action){
  interf->json_frame_interface();
  interf->json_section_main("set_modcfg_lampsync", "🔗 Синхронизация ламп");
  interf->comment("Лампы одной группы в локальной сети повторяют друг за другом включение, яркость и эффект. На всех лампах должна быть одна версия прошивки.");
  interf->number_constrained(T_group, static_cast<int>(_cfg.group), "Номер группы", 1, 1, 255);
  interf->json_section_line();
    interf->checkbox(T_send, _cfg.send, "Передавать состояние");
    interf->checkbox(T_receive, _cfg.receive, "Принимать состояние");
  interf->json_section_end();
#ifdef FIRELAMP_PRO
  interf->checkbox("sync2",_cfg.extended,"FLS2 · номера пакетов и параметры эффекта (только Pro)");
  interf->comment("Включите FLS2 во всей группе. На ведущей оставьте только передачу, на остальных только приём.");
#endif
  interf->range("percent", static_cast<int>(_cfg.percent),1,100,1,"Яркость ведомой лампы, % (только приём)");
  interf->spacer("Синхронизировать");
  interf->json_section_line();
    interf->checkbox(T_pwr, _cfg.pwr, "Включение");
    interf->checkbox(T_brt, _cfg.brt, "Яркость");
    interf->checkbox(T_eff, _cfg.eff, "Эффект");
  interf->json_section_end();
  mkEmbUIpage_footer(interf);
}
