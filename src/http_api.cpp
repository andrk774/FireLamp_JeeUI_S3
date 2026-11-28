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
    Simple HTTP API for scripts/browsers and WLED-compatible JSON API

    GET /state                          - lamp state as JSON
    GET /cmd?<command>[=<value>]&...    - execute commands, several commands could be chained, returns lamp state
        on, off, toggle                 - power control
        bright=N                        - brightness in lamp's scale units (0..brightness scale)
        brtpct=N                        - brightness in percents 0-100
        effect=N                        - switch to effect number N
        next, prev, rnd                 - switch to next/previous/random effect
        demo=0|1                        - demo mode
        sleep=N                         - sleep timer, minutes (0 - cancel)
        msg=text                        - show text in a scroller (text scroller module must be enabled)

    WLED JSON API subset (https://kno.wled.ge/interfaces/json-api/), allows to control the lamp from WLED app, Home Assistant WLED integration, etc...
    GET  /json, /json/state, /json/info, /json/eff, /json/pal
    POST /json/state, /json            - {"on":true, "bri":128, "seg":[{"fx":3}]}
*/

#include "main.h"
#include "http_api.hpp"
#include "lamp.h"
#include "display.hpp"
#include "AsyncJson.h"
#include "ESPmDNS.h"
#include "components.hpp"
#include "modules/mod_textq.hpp"
#include "log.h"

static constexpr const char* T_HttpAPI = "HttpAPI";

// WLED API version we pretend to be compatible with
static constexpr const char* WLED_COMPAT_VERSION = "0.14.0";
static constexpr int WLED_COMPAT_VID = 2310130;

static std::unique_ptr<AsyncCallbackJsonWebHandler> _wled_json_hndlr, _wled_state_hndlr;


// ****  helpers  ****

static void post_cmd(evt::lamp_t cmd){
  EVT_POST(LAMP_SET_EVENTS, e2int(cmd));
}

template<typename T>
static void post_cmd(evt::lamp_t cmd, T value){
  EVT_POST_DATA(LAMP_SET_EVENTS, e2int(cmd), &value, sizeof(value));
}

// convert brightness from lamp's scale to 0-255 range and back
static int brt_to255(int b){ return map(b, 0, myLamp.getBrightnessScale(), 0, 255); }
static int brt_from255(int b){ return map(constrain(b, 0, 255), 0, 255, 0, myLamp.getBrightnessScale()); }

// WLED operates with effect indexes in a list, we use a list of non-hidden effects
static std::vector<effect_t> visible_effects(){
  std::vector<effect_t> v;
  for (const auto &e : myLamp.effwrkr.getEffectsList())
    if (!e.flags.hidden || e.eid == effect_t::empty) v.push_back(e.eid);
  return v;
}

static int effect_to_wled_idx(effect_t eid){
  auto v = visible_effects();
  auto i = std::find(v.cbegin(), v.cend(), eid);
  return i == v.cend() ? 0 : std::distance(v.cbegin(), i);
}

static void show_message(const char* text){
  auto scroller = zookeeper.getModulePtr(T_txtscroll);
  if (!scroller || !text) return;
  TextMessage m(text);
  static_cast<ModTextDisplay*>(scroller)->enqueueMSG(std::move(m));
}


// ****  simple API  ****

static void fill_state(JsonObject o){
  o["pwr"] = myLamp.getPwr();
  o["bright"] = myLamp.getBrightness();
  o["brtscale"] = myLamp.getBrightnessScale();
  o["brtpct"] = myLamp.getBrightnessScale() ? myLamp.getBrightness() * 100 / myLamp.getBrightnessScale() : 0;
  o["effect"] = e2int(myLamp.effwrkr.getCurrentEffectNumber());
  o["effect_lbl"] = myLamp.effwrkr.getCurrentEffectItem().getLbl();
  o["demo"] = myLamp.getDemoMode();
  o["sleep"] = myLamp.getSleepTimer();
  o["fw"] = LAMPFW_VERSION_STRING;
}

static void send_state(AsyncWebServerRequest *request){
  AsyncResponseStream *response = request->beginResponseStream(asyncsrv::T_application_json);
  JsonDocument doc;
  fill_state(doc.to<JsonObject>());
  serializeJson(doc, *response);
  request->send(response);
}

static void http_cmd(AsyncWebServerRequest *request){
  size_t params = request->params();
  for (size_t i = 0; i != params; ++i){
    const AsyncWebParameter* p = request->getParam(i);
    const String &n = p->name();
    const String &v = p->value();
    LOGD(T_HttpAPI, printf, "cmd: %s=%s\n", n.c_str(), v.c_str());

    if (n == "on") post_cmd(v.length() && (v == "0" || v == "false") ? evt::lamp_t::pwroff : evt::lamp_t::pwron);
    else if (n == "off") post_cmd(evt::lamp_t::pwroff);
    else if (n == "toggle") post_cmd(evt::lamp_t::pwrtoggle);
    else if (n == "bright") post_cmd(evt::lamp_t::brightness, static_cast<int>(constrain(v.toInt(), 0L, static_cast<long>(myLamp.getBrightnessScale()))));
    else if (n == "brtpct") post_cmd(evt::lamp_t::brightness, static_cast<int>(constrain(v.toInt(), 0L, 100L) * myLamp.getBrightnessScale() / 100));
    else if (n == "effect") post_cmd(evt::lamp_t::effSwitchTo, static_cast<uint32_t>(v.toInt()));
    else if (n == "next") post_cmd(evt::lamp_t::effSwitchNext);
    else if (n == "prev") post_cmd(evt::lamp_t::effSwitchPrev);
    else if (n == "rnd") post_cmd(evt::lamp_t::effSwitchRnd);
    else if (n == "demo") post_cmd(evt::lamp_t::demo, static_cast<uint32_t>(v.length() ? v.toInt() : 2));
    else if (n == "sleep") post_cmd(evt::lamp_t::sleepTimer, static_cast<uint32_t>(v.toInt()));
    else if (n == "msg") show_message(v.c_str());
  }
  send_state(request);
}


// ****  WLED compatible API  ****

static void wled_state(JsonObject o){
  o["on"] = myLamp.getPwr();
  o["bri"] = brt_to255(myLamp.getBrightness());
  o["transition"] = 7;
  o["ps"] = -1;
  o["pl"] = -1;
  JsonObject nl = o["nl"].to<JsonObject>();
  nl["on"] = myLamp.getSleepTimer() > 0;
  nl["dur"] = myLamp.getSleepTimer();
  nl["mode"] = 1;
  nl["tbri"] = 0;
  o["mainseg"] = 0;

  auto canvas = display.getCanvas();
  size_t len = canvas ? canvas->size() : 0;
  JsonObject seg = o["seg"].add<JsonObject>();
  seg["id"] = 0;
  seg["start"] = 0;
  seg["stop"] = len;
  seg["len"] = len;
  seg["on"] = true;
  seg["bri"] = 255;
  seg["fx"] = effect_to_wled_idx(myLamp.effwrkr.getCurrentEffectNumber());
  seg["sx"] = 128;
  seg["ix"] = 128;
  seg["pal"] = 0;
  seg["sel"] = true;
  JsonArray col = seg["col"].to<JsonArray>();
  for (int i = 0; i != 3; ++i){
    JsonArray c = col.add<JsonArray>();
    c.add(i ? 0 : 255); c.add(i ? 0 : 160); c.add(0);
  }
}

static void wled_info(JsonObject o){
  auto canvas = display.getCanvas();
  o["ver"] = WLED_COMPAT_VERSION;
  o["vid"] = WLED_COMPAT_VID;
  JsonObject leds = o["leds"].to<JsonObject>();
  leds["count"] = canvas ? canvas->size() : 0;
  leds["rgbw"] = false;
  leds["wv"] = false;
  leds["cct"] = false;
  leds["pwr"] = 0;
  leds["fps"] = myLamp.effwrkr.getFPS();
  leds["maxpwr"] = 0;
  leds["maxseg"] = 1;
  leds["seglc"].add(1);
  JsonObject matrix = leds["matrix"].to<JsonObject>();
  matrix["w"] = canvas ? canvas->w() : 0;
  matrix["h"] = canvas ? canvas->h() : 0;
  o["str"] = false;
  o["name"] = embui.hostname();
  o["udpport"] = 21324;
  o["live"] = false;
  o["fxcount"] = visible_effects().size();
  o["palcount"] = 1;
  JsonObject wifi = o["wifi"].to<JsonObject>();
  wifi["bssid"] = WiFi.BSSIDstr();
  wifi["rssi"] = WiFi.RSSI();
  wifi["signal"] = constrain(map(WiFi.RSSI(), -100, -50, 0, 100), 0, 100);
  wifi["channel"] = WiFi.channel();
  o["arch"] = "esp32";
  o["core"] = ESP.getSdkVersion();
  o["freeheap"] = ESP.getFreeHeap();
  o["uptime"] = esp_timer_get_time() / 1000000;
  o["brand"] = "FireLamp";
  o["product"] = "FireLamp " LAMPFW_VERSION_STRING;
  String mac = WiFi.macAddress();
  mac.replace(":", "");
  mac.toLowerCase();
  o["mac"] = mac;
  o["ip"] = WiFi.localIP().toString();
}

static void wled_effects(JsonArray a){
  for (auto e : visible_effects())
    a.add(EffectsListItem_t::getLbl(e));
}

static void wled_send(AsyncWebServerRequest *request, bool state, bool info, bool eff, bool pal){
  AsyncResponseStream *response = request->beginResponseStream(asyncsrv::T_application_json);
  JsonDocument doc;
  JsonObject root = doc.to<JsonObject>();
  // single element request returns object itself, not nested one
  if (state && !info && !eff && !pal) wled_state(root);
  else if (info && !state && !eff && !pal) wled_info(root);
  else if (eff && !state && !info && !pal) wled_effects(doc.to<JsonArray>());
  else if (pal && !state && !info && !eff) doc.to<JsonArray>().add("Default");
  else {
    if (state) wled_state(root["state"].to<JsonObject>());
    if (info) wled_info(root["info"].to<JsonObject>());
    if (eff) wled_effects(root["effects"].to<JsonArray>());
    if (pal) root["palettes"].to<JsonArray>().add("Default");
  }
  serializeJson(doc, *response);
  request->send(response);
}

static void wled_set_state(AsyncWebServerRequest *request, JsonVariant &json){
  if (request->method() == HTTP_GET)
    return wled_send(request, true, !request->url().endsWith("state"), !request->url().endsWith("state"), !request->url().endsWith("state"));

  JsonVariantConst s = json;
  LOGD(T_HttpAPI, println, "WLED state request");

  // brightness first, so that power-on would use new brightness value
  if (s["bri"].is<int>())
    post_cmd(evt::lamp_t::brightness, brt_from255(s["bri"].as<int>()));

  // effect
  JsonVariantConst fx = s["seg"].is<JsonArrayConst>() ? s["seg"][0]["fx"] : s["seg"]["fx"];
  if (fx.is<int>()){
    auto v = visible_effects();
    size_t idx = fx.as<int>();
    if (idx < v.size())
      post_cmd(evt::lamp_t::effSwitchTo, static_cast<uint32_t>(e2int(v.at(idx))));
  }

  // nightlight is mapped to sleep timer
  if (s["nl"]["on"].is<bool>())
    post_cmd(evt::lamp_t::sleepTimer, static_cast<uint32_t>(s["nl"]["on"].as<bool>() ? (s["nl"]["dur"] | 60) : 0));

  // power
  JsonVariantConst on = s["on"];
  if (on.is<bool>())
    post_cmd(on.as<bool>() ? evt::lamp_t::pwron : evt::lamp_t::pwroff);
  else if (on.is<const char*>() && on == "t")
    post_cmd(evt::lamp_t::pwrtoggle);

  // reply with a resulting state if requested (or by default as WLED does)
  if (s["v"] | true){
    // state changes are applied asynchronously via event bus, so reply with expected values
    AsyncResponseStream *response = request->beginResponseStream(asyncsrv::T_application_json);
    JsonDocument doc;
    JsonObject o = doc.to<JsonObject>();
    wled_state(o);
    if (on.is<bool>()) o["on"] = on;
    if (s["bri"].is<int>()) o["bri"] = s["bri"];
    serializeJson(doc, *response);
    request->send(response);
  } else
    request->send(200, asyncsrv::T_application_json, "{\"success\":true}");
}


// ****  registration  ****

void http_api_register(){
  embui.server.on("/state", HTTP_GET, send_state);
  embui.server.on("/cmd", HTTP_GET, http_cmd);

  // WLED API
  embui.server.on("/json/info", HTTP_GET, [](AsyncWebServerRequest *r){ wled_send(r, false, true, false, false); });
  embui.server.on("/json/eff", HTTP_GET, [](AsyncWebServerRequest *r){ wled_send(r, false, false, true, false); });
  embui.server.on("/json/pal", HTTP_GET, [](AsyncWebServerRequest *r){ wled_send(r, false, false, false, true); });
  embui.server.on("/json/si", HTTP_GET, [](AsyncWebServerRequest *r){ wled_send(r, true, true, false, false); });

  // GET and POST for /json/state and /json
  _wled_state_hndlr = std::make_unique<AsyncCallbackJsonWebHandler>("/json/state", wled_set_state);
  _wled_state_hndlr->setMethod(HTTP_GET | HTTP_POST);
  embui.server.addHandler(_wled_state_hndlr.get());
  _wled_json_hndlr = std::make_unique<AsyncCallbackJsonWebHandler>("/json", wled_set_state);
  _wled_json_hndlr->setMethod(HTTP_GET | HTTP_POST);
  embui.server.addHandler(_wled_json_hndlr.get());

  // let WLED apps discover the lamp, EmbUI restarts mDNS on each WiFi connection, so service is added with a delay after it
  WiFi.onEvent([](arduino_event_id_t event, arduino_event_info_t info){
    Task *t = new Task(5 * TASK_SECOND, TASK_ONCE, [](){
        MDNS.addService("wled", "tcp", 80);
        MDNS.addServiceTxt("wled", "tcp", "mac", WiFi.macAddress());
      }, &ts, false, nullptr, nullptr, true);
    t->enableDelayed();
  }, ARDUINO_EVENT_WIFI_STA_GOT_IP);
}
