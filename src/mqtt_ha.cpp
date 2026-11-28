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

/*
    Home Assistant MQTT integration
    Lamp is announced via MQTT discovery as a 'light' entity with template schema
    https://www.home-assistant.io/integrations/light.mqtt/#template-schema

    Commands are sent by HA to EmbUI's command topics (~set/ha_light, ~set/ha_sleep) wrapped into {"data":...} object,
    so that EmbUI dispatches them to action handlers by itself, no own MQTT subscriptions are needed.

    topics (relative to EmbUI's MQTT prefix):
      set/ha_light      - commands from HA: {"data":{"state":"ON", "brightness":128, "effect":"magma"}}
      ha/light/state    - lamp state (retained): {"state":"ON", "brightness":128, "effect":"magma"}
      set/ha_sleep      - sleep timer, minutes: {"data":30}
      ha/sleep/state    - remaining sleep timer, minutes
*/

#include "main.h"
#include "mqtt_ha.hpp"
#include "lamp.h"
#include "log.h"

static constexpr const char* T_HA = "MQTT_HA";
static constexpr const char* A_ha_light     = "ha_light";
static constexpr const char* A_ha_sleep     = "ha_sleep";
static constexpr const char* T_light_state  = "ha/light/state";
static constexpr const char* T_sleep_state  = "ha/sleep/state";
static constexpr const char* HA_discovery_prefix = "homeassistant";

#define HA_CHECK_PERIOD   (5 * TASK_SECOND)

class MqttHA {
  bool _announced{false};
  Task _checker;
  esp_event_handler_instance_t _evt_hndlr = nullptr;

  std::string _topic(const char* t) const { std::string s(embui.mqttPrefix().c_str()); s += t; return s; }

  void _check();
  void _announce();
  void _on_light(JsonVariantConst data);

public:
  MqttHA() : _checker(HA_CHECK_PERIOD, TASK_FOREVER, [this](){ _check(); }, &ts, false) {}
  void start();
  void publish_state();
};

static MqttHA ha;

void MqttHA::start(){
  embui.action.add(A_ha_light, [this](Interface *interf, JsonVariantConst data, const char* action){ _on_light(data); });
  embui.action.add(A_ha_sleep, [](Interface *interf, JsonVariantConst data, const char* action){
    uint32_t m = data.as<unsigned>();
    EVT_POST_DATA(LAMP_SET_EVENTS, e2int(evt::lamp_t::sleepTimer), &m, sizeof(m));
  });

  _checker.enableDelayed();

  // publish lamp state on changes
  esp_event_handler_instance_register_with(evt::get_hndlr(), LAMP_CHANGE_EVENTS, ESP_EVENT_ANY_ID,
    [](void* self, esp_event_base_t base, int32_t id, void* data){
      switch (static_cast<evt::lamp_t>(id)){
        case evt::lamp_t::pwron :
        case evt::lamp_t::pwroff :
        case evt::lamp_t::brightness :
        case evt::lamp_t::effSwitchTo :
        case evt::lamp_t::sleepTimer :
          static_cast<MqttHA*>(self)->publish_state();
        default:;
      }
    }, this, &_evt_hndlr);
}

void MqttHA::_check(){
  if (!embui.mqttAvailable()){
    // discovery must be repeated on each new broker connection
    _announced = false;
    return;
  }

  if (!_announced){
    _announce();
    _announced = true;
  }
}

void MqttHA::_announce(){
  LOGI(T_HA, println, "publishing HA discovery");

  String id(embui.macid());
  JsonDocument dev;
  dev["ids"].add(id);
  dev["name"] = embui.hostname();
  dev["mf"] = "FireLamp";
  dev["mdl"] = "FireLamp EmbUI";
  dev["sw"] = LAMPFW_VERSION_STRING;
  dev["cu"] = String("http://") + WiFi.localIP().toString();

  // light entity
  {
    JsonDocument doc;
    doc["name"] = nullptr;      // use device name
    doc["uniq_id"] = id + "_light";
    doc["schema"] = "template";
    doc["cmd_t"] = _topic("set/") + A_ha_light;
    doc["cmd_on_tpl"] = "{\"data\":{\"state\":\"ON\""
                        "{%- if brightness is defined -%},\"brightness\":{{ brightness }}{%- endif -%}"
                        "{%- if effect is defined -%},\"effect\":\"{{ effect }}\"{%- endif -%}}}";
    doc["cmd_off_tpl"] = "{\"data\":{\"state\":\"OFF\"}}";
    doc["stat_t"] = _topic(T_light_state);
    doc["stat_tpl"] = "{{ value_json.state | lower }}";
    doc["bri_tpl"] = "{{ value_json.brightness }}";
    doc["fx_tpl"] = "{{ value_json.effect }}";
    JsonArray fx = doc["fx_list"].to<JsonArray>();
    for (const auto &e : myLamp.effwrkr.getEffectsList())
      if (!e.flags.hidden && e.eid != effect_t::empty) fx.add(e.getLbl());
    doc["dev"] = dev;
    String t(HA_discovery_prefix); t += "/light/"; t += id; t += "/config";
    std::string payload;
    serializeJson(doc, payload);
    if (embui.mqttAvailable())
      embui.mqttClient->publish(t.c_str(), 0, true, payload.c_str(), payload.length());
  }

  // sleep timer entity
  {
    JsonDocument doc;
    doc["name"] = "Sleep timer";
    doc["uniq_id"] = id + "_sleep";
    doc["cmd_t"] = _topic("set/") + A_ha_sleep;
    doc["cmd_tpl"] = "{\"data\": {{ value | int }} }";
    doc["stat_t"] = _topic(T_sleep_state);
    doc["min"] = 0;
    doc["max"] = 180;
    doc["step"] = 5;
    doc["unit_of_meas"] = "min";
    doc["ic"] = "mdi:sleep";
    doc["dev"]["ids"].add(id);
    String t(HA_discovery_prefix); t += "/number/"; t += id; t += "_sleep/config";
    std::string payload;
    serializeJson(doc, payload);
    if (embui.mqttAvailable())
      embui.mqttClient->publish(t.c_str(), 0, true, payload.c_str(), payload.length());
  }

  publish_state();
}

void MqttHA::publish_state(){
  if (!embui.mqttAvailable()) return;
  JsonDocument doc;
  doc["state"] = myLamp.getPwr() ? "ON" : "OFF";
  doc["brightness"] = myLamp.getBrightnessScale() ? myLamp.getBrightness() * 255 / myLamp.getBrightnessScale() : 0;
  doc["effect"] = myLamp.effwrkr.getCurrentEffectItem().getLbl();
  embui.publish(T_light_state, doc.as<JsonVariantConst>(), true);
  embui.publish(T_sleep_state, std::to_string(myLamp.getSleepTimer()).c_str(), true);
}

void MqttHA::_on_light(JsonVariantConst data){
  if (!data.is<JsonObjectConst>()) return;
  LOGD(T_HA, println, "HA light command");

  // brightness first, so that power-on would use a new brightness value
  if (data["brightness"].is<int>()){
    int b = map(constrain(data["brightness"].as<int>(), 0, 255), 0, 255, 0, myLamp.getBrightnessScale());
    EVT_POST_DATA(LAMP_SET_EVENTS, e2int(evt::lamp_t::brightness), &b, sizeof(b));
  }

  if (data["effect"].is<const char*>()){
    std::string_view name(data["effect"].as<const char*>());
    for (const auto &e : myLamp.effwrkr.getEffectsList()){
      if (name == e.getLbl()){
        uint32_t n = e2int(e.eid);
        EVT_POST_DATA(LAMP_SET_EVENTS, e2int(evt::lamp_t::effSwitchTo), &n, sizeof(n));
        break;
      }
    }
  }

  if (data["state"].is<const char*>())
    EVT_POST(LAMP_SET_EVENTS, e2int(data["state"] == "ON" ? evt::lamp_t::pwron : evt::lamp_t::pwroff));

  // power-on/off events are not generated for idle calls, so publish state anyway
  publish_state();
}

void mqtt_ha_start(){
  ha.start();
}
