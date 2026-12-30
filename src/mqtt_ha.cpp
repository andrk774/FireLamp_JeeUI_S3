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
      set/ha_radio      - Pro radio power: {"data":true} or {"data":false}
      ha/radio/state    - actual radio playback: ON or OFF
*/

#include "main.h"
#include "mqtt_ha.hpp"
#include "lamp.h"
#include "bridge_device.hpp"
#include <atomic>
#include "log.h"
#ifdef FIRELAMP_PRO
#include "radio_fw.hpp"
#include "espasyncbutton.hpp"
#include "components.hpp"
#include "modules/mod_textq.hpp"
extern GPIOButton<ESPEventPolicy> *button;
#endif

static constexpr const char* T_HA = "MQTT_HA";
static constexpr const char* A_ha_light     = "ha_light";
static constexpr const char* A_ha_sleep     = "ha_sleep";
static constexpr const char* T_light_state  = "ha/light/state";
static constexpr const char* T_sleep_state  = "ha/sleep/state";
static constexpr const char* T_radio_state  = "ha/radio/state";
#ifndef FIRELAMP_HA_PREFIX
#define FIRELAMP_HA_PREFIX "homeassistant"
#endif
static constexpr const char* HA_discovery_prefix = FIRELAMP_HA_PREFIX;

#define HA_CHECK_PERIOD   (5 * TASK_SECOND)

class MqttHA {
  bool _announced{false};
  const void* _attached=nullptr;
  String _availability; // AsyncMqttClient stores the pointer until the next connect
  std::atomic<bool> _connected{false};
  uint32_t _catalog{0};
  void _attach(){
    if(!embui.mqttClient){_attached=nullptr;return;}
    if(_attached==&*embui.mqttClient)return;
    _announced=false;
    _availability=String("firelamp/")+embui.macid()+"/available";
    embui.mqttClient->setWill(_availability.c_str(),1,true,"offline",7);
    embui.mqttClient->onConnect([this](bool){_connected=true;});
#if defined(FIRELAMP_PRO) && defined(LAMP_FEATURE_RADIO)
    // EmbUI subscribes to set/#, but its action dispatcher discards the retain
    // flag. Handle only this topic here so that a replay cannot start audio.
    embui.mqttClient->onMessage([this](char* topic,char* payload,AsyncMqttClientMessageProperties props,
                                      size_t len,size_t index,size_t total){
      if(props.retain||index||!len||len!=total||len>64||_topic("set/ha_radio")!=topic)return;
      JsonDocument cmd;
      if(deserializeJson(cmd,static_cast<const char*>(payload),len)||cmd.size()!=1||!cmd["data"].is<bool>())return;
      radio_fw::requestPower(cmd["data"].as<bool>());
    });
#endif
    _attached=&*embui.mqttClient;
  }
#if defined(FIRELAMP_PRO) && defined(LAMP_FEATURE_RADIO)
  radio_fw::Playback _lastRadio=radio_fw::Playback::unavailable;
#endif
  void _radio(bool reconnect);
#ifdef FIRELAMP_PRO
  unsigned _sensors{0};
  uint32_t _weatherAt=0,_buttonAt=0;
  bool _buttonPresent=false;
  std::atomic<bool> _dirty{false};
  esp_event_handler_instance_t _buttonEvent=nullptr;
  void _options(JsonDocument &dev);
  void _buttonDiscovery();
  void _diagnostics(bool force);
#endif
  uint32_t _lastRemaining{UINT32_MAX};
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
  _attach();
  embui.action.add(A_ha_light, [this](Interface *interf, JsonVariantConst data, const char* action){ _on_light(data); });
  embui.action.add(A_ha_sleep, [](Interface *interf, JsonVariantConst data, const char* action){
    if(!data.is<unsigned>()||data.as<unsigned>()>180)return;
    uint32_t m = data.as<unsigned>();
    EVT_POST_DATA(LAMP_SET_EVENTS, e2int(evt::lamp_t::sleepTimer), &m, sizeof(m));
  });

#ifdef FIRELAMP_PRO
  embui.action.add("ha_quiet",[](Interface*,JsonVariantConst data,const char*){
    if(!data.is<bool>())return;
    bridge::quiet=data.as<bool>();
    embui.publish("ha/quiet",bridge::quiet?"ON":"OFF",true);
  });
  embui.action.add("ha_scene",[this](Interface*,JsonVariantConst data,const char*){
    if(!data.is<const char*>())return;
    for(auto &e:myLamp.effwrkr.getEffectsList())
      if(e.eid!=effect_t::empty && !e.flags.hidden && e.flags.favorite && data==e.getLbl()){
        uint32_t effect=e2int(e.eid);
        EVT_POST_DATA(LAMP_SET_EVENTS,e2int(evt::lamp_t::effSwitchTo),&effect,sizeof(effect));
        _dirty=true;
        return;
      }
    embui.publish("ha/result","unknown_scene",false);
  });
  embui.action.add("ha_weather",[this](Interface*,JsonVariantConst data,const char*){
    if(bridge::quiet||!data["c"].is<float>()||!data["rh"].is<float>())return;
    float c=data["c"],rh=data["rh"];
    if(!(c>=-90 && c<=70 && rh>=0 && rh<=100))return;
    const uint32_t now=millis();
    if(_weatherAt && now-_weatherAt<60000)return;
    auto scroller=zookeeper.getModulePtr(T_txtscroll);
    if(!scroller)return;
    _weatherAt=now;
    char line[48];snprintf(line,sizeof(line),"%.1f °C   %.0f %%",double(c),double(rh));
    static_cast<ModTextDisplay*>(scroller)->enqueueMSG(TextMessage(line));
  });
  esp_event_handler_instance_register_with(evt::get_hndlr(),EBTN_EVENTS,ESP_EVENT_ANY_ID,
    [](void *self,esp_event_base_t,int32_t id,void *data){
      if(!data||!button||!embui.mqttAvailable())return;
      auto event=ESPButton::int2event_t(id);
      auto &msg=*static_cast<EventMsg*>(data);
      const char* kind=event==ESPButton::event_t::longPress?"hold":
        event==ESPButton::event_t::multiClick?(msg.cntr==1?"single":msg.cntr==2?"double":"multiple"):nullptr;
      if(!kind || msg.gpio<0 || msg.gpio>=GPIO_NUM_MAX)return;
      auto &last=static_cast<MqttHA*>(self)->_buttonAt;
      uint32_t now=millis();
      if(last&&now-last<120)return;
      last=now;
      JsonDocument d;
      d["event_type"]=kind;d["gpio"]=msg.gpio;d["clicks"]=msg.cntr;
      embui.publish("ha/button",d.as<JsonVariantConst>(),false);
    },this,&_buttonEvent);
#endif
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
#ifdef FIRELAMP_PRO
          static_cast<MqttHA*>(self)->_dirty=true;
#else
          static_cast<MqttHA*>(self)->publish_state();
#endif
        default:;
      }
    }, this, &_evt_hndlr);
}

void MqttHA::_check(){
  _attach();
  if (!embui.mqttAvailable()){
    // discovery must be repeated on each new broker connection
    _lastRemaining = UINT32_MAX;
    _announced = false;
    return;
  }

  bool reconnect=_connected.exchange(false)||!_announced;
  auto stamp=bridge::catalog();
  if (reconnect || _catalog!=stamp){
    _catalog=stamp;
    _lastRemaining=UINT32_MAX;
    embui.mqttClient->publish(_availability.c_str(),1,true,"online");
    _announce();
    _announced = true;
  }
  _radio(reconnect);
#ifdef FIRELAMP_PRO
  if(reconnect||bool(button)!=_buttonPresent)_buttonDiscovery();
  if(_dirty.exchange(false))publish_state();
  _diagnostics(reconnect);
#endif
  uint32_t remaining=myLamp.getSleepTimer();
  if (remaining!=_lastRemaining){
    embui.publish(T_sleep_state,std::to_string(remaining).c_str(),true);
    embui.publish("ha/sleep/remaining",std::to_string(remaining).c_str(),true);
    _lastRemaining=remaining;
  }
}

void MqttHA::_radio(bool reconnect){
#if defined(FIRELAMP_PRO) && defined(LAMP_FEATURE_RADIO)
  using radio_fw::Playback;
  const auto state=radio_fw::playback();
  if(!reconnect&&state==_lastRadio)return;
  const bool available=state!=Playback::unavailable;
  const bool discover=reconnect||available!=(_lastRadio!=Playback::unavailable);
  _lastRadio=state;
  if(discover){
    const String id(embui.macid());
    const String path=String(HA_discovery_prefix)+"/switch/"+id+"_radio/config";
    std::string payload;
    if(available){
      JsonDocument d;
      if(embui.mqttPrefix()=="firelamp/main/")d["default_entity_id"]="switch.firelamp_radio";
      d["name"]="Internet radio";d["uniq_id"]=id+"_radio";d["dev"]["ids"].add(id);
      d["avty_t"]=_availability;d["ic"]="mdi:radio";
      d["cmd_t"]=_topic("set/ha_radio");d["stat_t"]=_topic(T_radio_state);
      d["payload_on"]=R"({"data":true})";d["payload_off"]=R"({"data":false})";
      d["state_on"]="ON";d["state_off"]="OFF";d["retain"]=false;
      serializeJson(d,payload);
    }
    embui.mqttClient->publish(path.c_str(),1,true,payload.c_str(),payload.size());
  }
  const char* value=!available?"":state==Playback::playing?"ON":"OFF";
#else
  // Firmware without audio must remove discovery retained by an earlier Pro build.
  if(!reconnect)return;
  const String path=String(HA_discovery_prefix)+"/switch/"+embui.macid()+"_radio/config";
  embui.mqttClient->publish(path.c_str(),1,true,"");
  const char* value="";
#endif
  embui.mqttClient->publish(_topic(T_radio_state).c_str(),1,true,value);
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

#ifdef FIRELAMP_PRO
  _options(dev);
#endif
  // Only suggest IDs for the bundled dashboard's two reserved prefixes.
  // The device-specific unique IDs and existing entity registry remain authoritative.
  const auto prefix=embui.mqttPrefix();
  // light entity
  {
    JsonDocument doc;
    doc["name"] = nullptr;      // use device name
    doc["avty_t"]=_availability;
    doc["uniq_id"] = id + "_light";
    if(prefix=="firelamp/main/")doc["default_entity_id"]="light.firelamp";
    else if(prefix=="firelamp/balcony/")doc["default_entity_id"]="light.firelamp_balcony";
    doc["schema"] = "template";
    doc["cmd_t"] = _topic("set/") + A_ha_light;
    doc["cmd_on_tpl"] = "{\"data\":{\"state\":\"ON\""
                        "{%- if brightness is defined -%},\"brightness\":{{ brightness }}{%- endif -%}"
                        "{%- if effect is defined -%},\"effect\":{{ effect | to_json }}{%- endif -%}}}";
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
    if(prefix=="firelamp/main/")doc["default_entity_id"]="number.firelamp_sleep";
    doc["avty_t"]=_availability;
    doc["uniq_id"] = id + "_sleep";
    doc["cmd_t"] = _topic("set/") + A_ha_sleep;
    doc["cmd_tpl"] = "{\"data\": {{ value | int }} }";
    doc["stat_t"] = _topic(T_sleep_state);
    doc["min"] = 0;
    doc["max"] = 180;
    doc["step"] = 5;
    doc["unit_of_meas"] = "min";
    doc["ic"] = "mdi:sleep";
    doc["dev"]=dev;
    String t(HA_discovery_prefix); t += "/number/"; t += id; t += "_sleep/config";
    std::string payload;
    serializeJson(doc, payload);
    if (embui.mqttAvailable())
      embui.mqttClient->publish(t.c_str(), 0, true, payload.c_str(), payload.length());
  }

  {
    JsonDocument doc;
    doc["name"]="Sleep remaining";
    doc["avty_t"]=_availability;
    doc["uniq_id"]=id+"_sleep_remaining";
    doc["stat_t"]=_topic("ha/sleep/remaining");
    doc["dev_cla"]="duration";
    doc["ent_cat"]="diagnostic";
    doc["unit_of_meas"]="min";
    doc["dev"]=dev;
    String t(HA_discovery_prefix);
    t += "/sensor/"; t += id; t += "_sleep_remaining/config";
    std::string payload;
    serializeJson(doc,payload);
    if (embui.mqttAvailable())
      embui.mqttClient->publish(t.c_str(),0,true,payload.c_str(),payload.length());
  }
  publish_state();
}

#ifdef FIRELAMP_PRO
void MqttHA::_options(JsonDocument &dev){
  const String id(embui.macid());
  JsonDocument d;
  d["dev"]=dev;d["avty_t"]=_availability;
  d["name"]="Quiet notifications";d["uniq_id"]=id+"_quiet";
  d["cmd_t"]=_topic("set/ha_quiet");d["stat_t"]=_topic("ha/quiet");
  d["cmd_tpl"]=R"({"data":{{ 'true' if value == 'ON' else 'false' }}})";
  std::string payload;
  serializeJson(d,payload);
  String path=String(HA_discovery_prefix)+"/switch/"+id+"_quiet/config";
  embui.mqttClient->publish(path.c_str(),1,true,payload.c_str(),payload.size());
  embui.publish("ha/quiet",bridge::quiet?"ON":"OFF",true);
  d.clear();payload.clear();
  d["dev"]=dev;d["avty_t"]=_availability;
  d["name"]="Favorite scenes";d["uniq_id"]=id+"_scene";
  d["cmd_t"]=_topic("set/ha_scene");d["stat_t"]=_topic("ha/scene");
  d["cmd_tpl"]=R"({"data":{{ value | to_json }}})";
  auto options=d["options"].to<JsonArray>();
  for(auto &e:myLamp.effwrkr.getEffectsList())
    if(e.eid!=effect_t::empty && !e.flags.hidden && e.flags.favorite)options.add(e.getLbl());
  if(options.size())serializeJson(d,payload);
  path=String(HA_discovery_prefix)+"/select/"+id+"_scene/config";
  embui.mqttClient->publish(path.c_str(),1,true,payload.c_str(),payload.size());
}
void MqttHA::_buttonDiscovery(){
  const String id(embui.macid());
  String path=String(HA_discovery_prefix)+"/event/"+id+"_button/config";
  std::string payload;
  _buttonPresent=bool(button);
  if(_buttonPresent){
    JsonDocument d;
    d["name"]="Hardware button";d["uniq_id"]=id+"_button";d["dev"]["ids"].add(id);
    d["avty_t"]=_availability;d["stat_t"]=_topic("ha/button");d["dev_cla"]="button";
    for(auto t:{"single","double","multiple","hold"})d["event_types"].add(t);
    serializeJson(d,payload);
  }
  embui.mqttClient->publish(path.c_str(),1,true,payload.c_str(),payload.size());
}
void MqttHA::_diagnostics(bool force){
  JsonDocument snap;
  bridge::sensors(snap.to<JsonObject>());
#ifdef LAMP_FEATURE_PWRLIMIT
  snap["limited"]=display.currentLimited()?"ON":"OFF";
#endif
  struct Sensor{const char *key,*name,*type,*unit;};
  static constexpr Sensor sensors[]={
    {"lux","Illuminance","illuminance","lx"},{"roomC","Temperature","temperature","°C"},
    {"rh","Humidity","humidity","%"},{"co2","CO₂","carbon_dioxide","ppm"},
    {"amps","Current","current","A"},{"watts","Power","power","W"},
    {"limited","Current limited",nullptr,nullptr}
  };
  String id(embui.macid());
  unsigned bit=1;
  for(auto &s:sensors){
    bool active=!snap[s.key].isNull();
    if(force || bool(_sensors&bit)!=active){
      String uid=id+"_"+s.key;
      String path=String(HA_discovery_prefix)+(s.type?"/sensor/":"/binary_sensor/")+uid+"/config";
      std::string payload;
      if(active){
        JsonDocument d;
        d["dev"]["ids"].add(id);
        d["uniq_id"]=uid;d["name"]=s.name;d["avty_t"]=_availability;
        d["stat_t"]=_topic("ha/sensors");
        d["val_tpl"]=String("{{ value_json.")+s.key+" }}";
        d["exp_aft"]=30;
        if(s.type){d["dev_cla"]=s.type;d["unit_of_meas"]=s.unit;d["stat_cla"]="measurement";}
        serializeJson(d,payload);
      }
      // Empty retained discovery removes a previously configured accessory.
      embui.mqttClient->publish(path.c_str(),1,true,payload.c_str(),payload.size());
      if(active)_sensors|=bit;else _sensors&=~bit;
    }
    bit<<=1;
  }
  if(_sensors){
    JsonDocument data;
    for(auto &s:sensors)if(!snap[s.key].isNull())data[s.key]=snap[s.key];
    embui.publish("ha/sensors",data.as<JsonVariantConst>(),false);
  }
}
#endif

void MqttHA::publish_state(){
  if (!embui.mqttAvailable()) return;
  JsonDocument doc;
  doc["state"] = myLamp.getPwr() ? "ON" : "OFF";
  doc["brightness"] = bridge::rescale(myLamp.getBrightness(),myLamp.getBrightnessScale(),255);
  doc["effect"] = myLamp.effwrkr.getCurrentEffectItem().getLbl();
#ifdef FIRELAMP_PRO
  const auto &item=myLamp.effwrkr.getCurrentEffectItem();
  embui.publish("ha/scene",item.flags.favorite&&!item.flags.hidden?item.getLbl():"",true);
#endif
  embui.publish(T_light_state, doc.as<JsonVariantConst>(), true);
  embui.publish(T_sleep_state, std::to_string(myLamp.getSleepTimer()).c_str(), true);
}

void MqttHA::_on_light(JsonVariantConst data){
  if (!data.is<JsonObjectConst>()) return;
  LOGD(T_HA, println, "HA light command");

  // Validate the whole request before queuing any lamp events.
  auto fail=[](const char *reason){embui.publish("ha/result",reason,false);};
  if(!data["state"].isNull() && data["state"]!="ON" && data["state"]!="OFF")return fail("invalid_state");
  if(!data["brightness"].isNull()&&!data["brightness"].is<uint8_t>())return fail("invalid_brightness");
  uint32_t n=0;
  if(!data["effect"].isNull()){
    if(!data["effect"].is<const char*>())return fail("invalid_effect");
    std::string_view name(data["effect"].as<const char*>());
    bool found=false;
    for(const auto &e:myLamp.effwrkr.getEffectsList()){
      if(!e.flags.hidden && e.eid!=effect_t::empty && name==e.getLbl()){
        n=e2int(e.eid);found=true;break;
      }
    }
    if(!found)return fail("unknown_effect");
  }
  if(data["brightness"].is<int>()){
    int b=bridge::rescale(data["brightness"].as<int>(),255,myLamp.getBrightnessScale());
    EVT_POST_DATA(LAMP_SET_EVENTS,e2int(evt::lamp_t::brightness),&b,sizeof(b));
  }
  if(!data["effect"].isNull())EVT_POST_DATA(LAMP_SET_EVENTS,e2int(evt::lamp_t::effSwitchTo),&n,sizeof(n));
  if(!data["state"].isNull())
    EVT_POST(LAMP_SET_EVENTS,e2int(data["state"]=="ON"?evt::lamp_t::pwron:evt::lamp_t::pwroff));

  // Power-on/off events are not generated for idle calls.
#ifdef FIRELAMP_PRO
  _dirty=true;
#else
  publish_state();
#endif
}

void mqtt_ha_start(){
  ha.start();
}
