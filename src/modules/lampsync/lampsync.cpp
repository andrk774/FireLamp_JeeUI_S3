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

LampSync::LampSync() : GenericModule(T_lampsync), _ticker(SYNC_CHECK_PERIOD, TASK_FOREVER, [this](){ _check(); }, &ts, false) {
  uint8_t mac[6];
  esp_read_mac(mac, ESP_MAC_WIFI_STA);
  _self_id = mac[2] << 24 | mac[3] << 16 | mac[4] << 8 | mac[5];
}

LampSync::~LampSync(){
  stop();
}

void LampSync::load_cfg(JsonVariantConst cfg){
  _cfg.group = cfg[T_group] | 1;
  _cfg.send = cfg[T_send] | true;
  _cfg.receive = cfg[T_receive] | true;
  _cfg.pwr = cfg[T_pwr] | true;
  _cfg.brt = cfg[T_brt] | true;
  _cfg.eff = cfg[T_eff] | true;
}

void LampSync::generate_cfg(JsonVariant cfg) const {
  cfg[T_group] = _cfg.group;
  cfg[T_send] = _cfg.send;
  cfg[T_receive] = _cfg.receive;
  cfg[T_pwr] = _cfg.pwr;
  cfg[T_brt] = _cfg.brt;
  cfg[T_eff] = _cfg.eff;
}

void LampSync::start(){
  _last = _get_state();
  if (_udp.listen(SYNC_PORT))
    _udp.onPacket([this](AsyncUDPPacket& p){ _on_packet(p); });
  _ticker.enable();
  LOGI(T_lampsync, printf, "started, group:%u\n", _cfg.group);
}

void LampSync::stop(){
  _ticker.disable();
  _udp.close();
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
  if (s == _last) return;
  // state changed after applying remote command, it's not a local change
  if (millis() < _mute_until){
    _last = s;
    return;
  }
  _last = s;
  if (_cfg.send && WiFi.isConnected())
    _send(s);
}

void LampSync::_send(const state_t &s){
  sync_pkt_t p{};
  memcpy(p.magic, "FLS1", 4);
  p.group = _cfg.group;
  p.origin = _self_id;
  p.pwr = s.pwr;
  p.brt = s.brt;
  p.eff = s.eff;
  _udp.broadcastTo(reinterpret_cast<uint8_t*>(&p), sizeof(p), SYNC_PORT);
  LOGD(T_lampsync, printf, "sent pwr:%u brt:%u eff:%u\n", p.pwr, p.brt, p.eff);
}

void LampSync::_on_packet(AsyncUDPPacket& pkt){
  if (!_cfg.receive || pkt.length() != sizeof(sync_pkt_t)) return;
  sync_pkt_t p;
  memcpy(&p, pkt.data(), sizeof(p));
  if (memcmp(p.magic, "FLS1", 4) || p.group != _cfg.group || p.origin == _self_id) return;
  LOGD(T_lampsync, printf, "got pwr:%u brt:%u eff:%u\n", p.pwr, p.brt, p.eff);

  _mute_until = millis() + SYNC_MUTE_TIME;

  if (_cfg.brt){
    int b = p.brt * myLamp.getBrightnessScale() / 255;
    if (b != myLamp.getBrightness())
      EVT_POST_DATA(LAMP_SET_EVENTS, e2int(evt::lamp_t::brightness), &b, sizeof(b));
  }
  if (_cfg.eff && p.eff != e2int(myLamp.effwrkr.getCurrentEffectNumber())){
    uint32_t e = p.eff;
    EVT_POST_DATA(LAMP_SET_EVENTS, e2int(evt::lamp_t::effSwitchTo), &e, sizeof(e));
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
  interf->spacer("Синхронизировать");
  interf->json_section_line();
    interf->checkbox(T_pwr, _cfg.pwr, "Включение");
    interf->checkbox(T_brt, _cfg.brt, "Яркость");
    interf->checkbox(T_eff, _cfg.eff, "Эффект");
  interf->json_section_end();
  mkEmbUIpage_footer(interf);
}
