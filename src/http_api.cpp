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
#include "bridge_device.hpp"
#include "display.hpp"
#include "profile.hpp"
#include "audio.hpp"
#ifdef LAMP_FEATURE_REALTIME
#include "modules/realtime/realtime.hpp"
#endif
#include "AsyncJson.h"
#include "ESPmDNS.h"
#include "health.hpp"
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
static int brt_to255(int b){ return bridge::rescale(b,myLamp.getBrightnessScale(),255); }
static int brt_from255(int b){ return bridge::rescale(b,255,myLamp.getBrightnessScale()); }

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


#ifdef FIRELAMP_PRO
#include "plus_hardware.hpp"
#include "radio_fw.hpp"
#include <esp_app_desc.h>
void bridge::sensors(JsonObject o){plus50::status(o);}
void labPoll(){
  plus50::poll();
#ifdef LAMP_FEATURE_RADIO
  radio_fw::poll();
#endif
}
#include "studio_api.hpp"
#include "pro_actions.hpp"
#include "text_encoding.hpp"
#endif

// ****  simple API  ****

static void fill_state(JsonObject o){
  o["profile"] = lamp_profile;
  health::uiStatus(o);
  o["clock_s"]=time(nullptr);
#ifdef LAMP_FEATURE_PWRLIMIT
  o["current_limited"]=display.currentLimited();
#endif
#ifdef FIRELAMP_PRO
  o["psram_bytes"]=ESP.getPsramSize();
  o["heap_now"]=ESP.getFreeHeap();
  o["reset_reason"]=int(esp_reset_reason());
  o["chip"]=ESP.getChipModel();
  o["flash_bytes"]=ESP.getFlashChipSize();
  health::status(o);
  o["syncActive"]=bridge::syncActive();
  o["eventPending"]=evt::pending();o["eventLost"]=evt::dropped();
  studio::status(o);
  plus50::status(o);
  char id[65];
  const auto desc=esp_app_get_description();
  for(unsigned i=0;i<32;i++)snprintf(id+2*i,3,"%02x",unsigned(desc->app_elf_sha256[i]));
  o["elf"]=id;
#endif
  if (auto canvas = display.getCanvas()){
    o["width"]=canvas->w();
    o["height"]=canvas->h();
  }
  o["heap_min"]=ESP.getMinFreeHeap();
  o["heap_block"]=ESP.getMaxAllocHeap();
  o["psram_free"]=ESP.getFreePsram();
  o["uptime_s"]=esp_timer_get_time()/1000000;
  o["stream"]=false;
#ifdef LAMP_FEATURE_REALTIME
  o["stream"]=RealtimeReceiver::active();
#ifdef FIRELAMP_PRO
  using Rx=RealtimeReceiver;
  auto stream=o["video"].to<JsonObject>();
  const char *names[]={"","sACN","Art-Net","DDP"};
  stream["protocol"]=names[Rx::proto.load()%4];
  stream["ip"]=IPAddress(Rx::source.load()).toString();
  stream["fps"]=Rx::active()?Rx::fps.load():0;
  stream["lost"]=Rx::lost.load();stream["stale"]=Rx::stale.load();
  stream["partial"]=Rx::incomplete.load();
  auto at=Rx::lastPacket.load();
  stream["receiving"]=at && millis()-at<=Rx::timeout_ms.load();
  stream["blocked"]=Rx::blocked.load();
#endif
#endif
  o["mic"]=false;
#ifdef LAMP_FEATURE_MIC
  if (audio::active()){
    auto data=audio::get();
    o["mic"]=true;
    o["peak"]=data.peak;
    o["missed"]=data.missed;
    o["clipped"]=data.clipped;
    for (auto band:data.bands) o["bands"].add(band);
  }
#endif
  o["engine_bri"] = display.engineBrightness();
  o["hub75"] = display.get_engine_type() == engine_t::hub75;
  o["fps"] = myLamp.effwrkr.getFPS();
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

#ifdef FIRELAMP_PRO
#include "bridge_sync.hpp"
#include "bridge_wled.hpp"
#endif
static void http_cmd(AsyncWebServerRequest *request){
  size_t params = request->params();
#ifdef FIRELAMP_PRO
  std::lock_guard<std::mutex> serial(wledPro::writer);
  // Validate the complete command before queuing its first event.
  if(params>32)return request->send(400);
  actions::Command checked[32];
  for(size_t i=0;i<params;i++){
    const auto* p=request->getParam(i);
    if(auto a=actions::find(p->name().c_str())){
      if(!actions::parse(*a,p->value().c_str(),myLamp.getBrightnessScale(),bridge::visible,checked[i]))
        return request->send(400,"application/json","{\"error\":\"invalid command argument\"}");
    }else if((p->name()=="msg" && (p->value().isEmpty() || p->value().length()>384 || !lamp_text::valid({p->value().c_str(),p->value().length()}))) ||
             (p->name()=="blockStream" && p->value()!="0" && p->value()!="1"))return request->send(400);
  }
#endif
  for (size_t i = 0; i != params; ++i){
    const AsyncWebParameter* p = request->getParam(i);
    const String &n = p->name();
    const String &v = p->value();
    LOGD(T_HttpAPI, println, "Command received");

#ifdef FIRELAMP_PRO
    if(actions::find(n.c_str())){
      auto &cmd=checked[i];
      ++wledPro::revision;wledPro::preset=-1;
      if(cmd.id==evt::lamp_t::brightness||cmd.id==evt::lamp_t::pwroff)wledPro::fade.duration=0;
      if(cmd.id!=evt::lamp_t::pwron && cmd.id!=evt::lamp_t::brightness && cmd.id!=evt::lamp_t::sleepTimer)studio::cancel();
      if(cmd.numeric)post_cmd(cmd.id,cmd.value);else post_cmd(cmd.id);
      continue;
    }
#endif
#if defined(FIRELAMP_PRO) && defined(LAMP_FEATURE_REALTIME)
    if(n=="blockStream" && (v=="0"||v=="1")){
      RealtimeReceiver::blocked=(v=="1");RealtimeReceiver::last_data=0;continue;
    }
#endif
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

// Same order as EffectCalc::palettesload. Application is supported on effects
// exposing the matching 0..22 palette control.
static const char* const palettes[]={
  "Acid","Alcohol Fire","Aurora","Autumn","Cloud","Copper Fire","Evening",
  "Forest","Heat","Holy Lights","Lava","Lithium Fire","Neon","Normal Fire",
  "Ocean","Party","Potassium Fire","Rainbow","Rubidium Fire","Sodium Fire",
  "Stepkos","Waterfall","Wood Fire"
};
static void palette_list(JsonArray list){
  for(auto name:palettes)list.add(name);
}
#ifdef FIRELAMP_PRO
static int palette(int change=-1){
  int value=-1;
  myLamp.effwrkr.studioControls(unsigned(myLamp.effwrkr.getCurrentEffectNumber()),[&](const auto& items){
    for(const auto &c:items) if(c.getIdx()==2 && c.getUiType()==EffectControl::ui_t::palette &&
        c.getMin()==0 && c.getMax()==22){
      if(change>=0)myLamp.effwrkr.setControlValue(2,change);
      value=c.getVal();
      return true;
    }
    return false;
  });
  return value;
}
#endif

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
#ifdef FIRELAMP_PRO
  o["rev"]=wledPro::revision.load();
  o["ps"]=wledPro::preset.load();
  o["transition"]=0;
  if(wledPro::splitState(o))return;
#endif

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
#ifdef FIRELAMP_PRO
  int pal=palette();
  if(pal>=0)seg["pal"]=pal;
#endif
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
#ifdef FIRELAMP_PRO
  if(canvas && canvas->w()>=2){
    leds["maxseg"]=2;
    leds["seglc"].add(1);
  }
#endif
  JsonObject matrix = leds["matrix"].to<JsonObject>();
  matrix["w"] = canvas ? canvas->w() : 0;
  matrix["h"] = canvas ? canvas->h() : 0;
  o["str"] = false;
  o["name"] = embui.hostname();
  o["udpport"] = 21324;
  o["live"] = false;
#ifdef LAMP_FEATURE_REALTIME
  o["live"] = RealtimeReceiver::active();
#endif
  o["fxcount"] = visible_effects().size();
  o["palcount"] = sizeof(palettes)/sizeof(palettes[0]);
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
  else if (pal && !state && !info && !eff) palette_list(doc.to<JsonArray>());
  else {
    if (state) wled_state(root["state"].to<JsonObject>());
    if (info) wled_info(root["info"].to<JsonObject>());
    if (eff) wled_effects(root["effects"].to<JsonArray>());
    if (pal) palette_list(root["palettes"].to<JsonArray>());
  }
  serializeJson(doc, *response);
  request->send(response);
}

static void wled_set_state(AsyncWebServerRequest *request, JsonVariant &json){
  if (request->method() == HTTP_GET)
    return wled_send(request, true, !request->url().endsWith("state"), !request->url().endsWith("state"), !request->url().endsWith("state"));

  JsonVariantConst s = json;
#ifdef FIRELAMP_PRO
  std::lock_guard<std::mutex> serial(wledPro::writer);
  if(!s["rev"].isNull()&&(!s["rev"].is<uint32_t>()||s["rev"].as<uint32_t>()!=wledPro::revision.load()))
    return request->send(409,"application/json","{\"error\":\"stale revision\"}");
  JsonDocument saved;
  int slot=-1;
  if(!s["psave"].isNull()||!s["ps"].isNull()){
    bool saving=!s["psave"].isNull();
    auto number=s[saving?"psave":"ps"];
    if(!number.is<unsigned>())return request->send(400);
    for(auto kv:s.as<JsonObjectConst>()){
      std::string_view k(kv.key().c_str());
      if(k!="rev"&&k!="v"&&k!=(saving?"psave":"ps"))return request->send(400);
    }
    slot=number.as<int>();
    if(int status=wledPro::slot(number.as<unsigned>(),saving,saved))return request->send(status);
    if(saving){
      ++wledPro::revision;wledPro::preset=slot;
      return wled_send(request,true,false,false,false);
    }
    s=saved.as<JsonVariantConst>();
  }
#endif
  LOGD(T_HttpAPI, println, "WLED state request");
  JsonVariantConst seg=s["seg"].is<JsonArrayConst>()?s["seg"][0]:s["seg"];
  auto fx=seg["fx"];
  auto invalid=[&](){request->send(400,"application/json","{\"error\":\"invalid state\"}");};
  if(!s.is<JsonObjectConst>() ||
      (!s["bri"].isNull() && !s["bri"].is<uint8_t>()) ||
      (!s["on"].isNull() && !s["on"].is<bool>() && s["on"]!="t") ||
      (!s["nl"]["dur"].isNull() && (!s["nl"]["dur"].is<unsigned>()|| s["nl"]["dur"].as<unsigned>()>1440)) ||
      (!fx.isNull()&&(!fx.is<unsigned>()||fx.as<unsigned>()>=visible_effects().size())))return invalid();
#ifdef FIRELAMP_PRO
  if(!s["transition"].isNull()&&(!s["transition"].is<unsigned>()||s["transition"].as<unsigned>()>600))return invalid();
  if(!s["nl"]["on"].isNull()&&!s["nl"]["on"].is<bool>())return invalid();
  const bool dual=s["seg"].is<JsonArrayConst>()&&s["seg"].size()>1;
  if(dual){
    if(!wledPro::split(s["seg"].as<JsonArrayConst>()))return invalid();
  }else if(!seg["pal"].isNull()){
    if(!seg["pal"].is<unsigned>() || seg["pal"].as<unsigned>()>=23)return invalid();
    if((!fx.isNull()&&fx.as<int>()!=effect_to_wled_idx(myLamp.effwrkr.getCurrentEffectNumber())) ||
        palette(seg["pal"].as<int>())<0)
      return request->send(409,"application/json","{\"error\":\"select a compatible effect first\"}");
  }
  if(!dual&&(!s["on"].isNull() || !s["seg"].isNull()))studio::cancel();
  ++wledPro::revision;
  wledPro::preset=slot;
  if(s["on"]==false)wledPro::fade.duration=0;
  if(s["bri"].is<int>()){
    wledPro::fade.begin(millis(),myLamp.getBrightness(),brt_from255(s["bri"].as<int>()),s["transition"]|0u);
    if(!wledPro::fade.duration)post_cmd(evt::lamp_t::brightness,wledPro::fade.to);
  }
  const bool changeEffect=!dual&&fx.is<unsigned>();
#else
  if (s["bri"].is<int>())post_cmd(evt::lamp_t::brightness, brt_from255(s["bri"].as<int>()));
  const bool changeEffect=fx.is<unsigned>();
#endif
  if(changeEffect){
    auto v=visible_effects();
    unsigned index=fx.as<unsigned>();
    if(index<v.size())post_cmd(evt::lamp_t::effSwitchTo,static_cast<uint32_t>(e2int(v[index])));
  }

  // Queue power first. Lamp::setSleepTimer only arms while powered on.
  JsonVariantConst on = s["on"];
  if (on.is<bool>())
    post_cmd(on.as<bool>() ? evt::lamp_t::pwron : evt::lamp_t::pwroff);
  else if (on.is<const char*>() && on == "t")
    post_cmd(evt::lamp_t::pwrtoggle);

  if (s["nl"]["on"].is<bool>())
    post_cmd(evt::lamp_t::sleepTimer, static_cast<uint32_t>(s["nl"]["on"].as<bool>() ? (s["nl"]["dur"] | 60) : 0));

  // reply with a resulting state if requested (or by default as WLED does)
  if (s["v"] | true){
    // state changes are applied asynchronously via event bus, so reply with expected values
    AsyncResponseStream *response = request->beginResponseStream(asyncsrv::T_application_json);
    JsonDocument doc;
    JsonObject o = doc.to<JsonObject>();
    wled_state(o);
    if(request->hasParam("debug")){
      JsonArray ignored=o["ignored"].to<JsonArray>();
      for(auto kv:s.as<JsonObjectConst>()){
        std::string_view k(kv.key().c_str());
#ifdef FIRELAMP_PRO
        if(k=="transition"||k=="rev"||k=="native")continue;
#endif
        if(k!="on"&&k!="v"&&k!="seg"&&k!="bri"&&k!="nl")ignored.add(kv.key().c_str());
      }
      for(auto kv:seg.as<JsonObjectConst>()){
        std::string_view k(kv.key().c_str());
        if(k!="fx"
#ifdef FIRELAMP_PRO
           &&k!="pal"&&!(dual&&(k=="id"||k=="col"||k=="sx"))
#endif
        ) ignored.add(String("seg.")+kv.key().c_str());
      }
    }
    if (on.is<bool>()) o["on"] = on;
    if (s["bri"].is<int>()) o["bri"] = s["bri"];
    serializeJson(doc, *response);
    request->send(response);
  } else
    request->send(200, asyncsrv::T_application_json, "{\"success\":true}");
}


// ****  registration  ****

void http_api_register(){
#ifdef FIRELAMP_PRO
  studio::start();
#ifdef LAMP_FEATURE_RADIO
  radio_fw::begin();
#endif
  new Task(50,TASK_FOREVER,wledPro::tick,&ts,true);
#endif
  embui.server.on("/state", HTTP_GET, send_state);
  embui.server.on("/bridge/info", HTTP_GET, [](AsyncWebServerRequest *r){
    JsonDocument d;
    d["compat"]=WLED_COMPAT_VERSION;
    d["profile"]=lamp_profile;
    d["segments"]=1;
    for(auto field:{"on","bri","seg.fx","nl.on","nl.dur","v"})d["writes"].add(field);
    d["mqtt"]=embui.mqttAvailable();
    d["text"]=bool(zookeeper.getModulePtr(T_txtscroll));
    d["realtime"]=false;
#ifdef LAMP_FEATURE_REALTIME
    d["realtime"]=true;
#ifdef FIRELAMP_PRO
    d["multicastGroups"]=RealtimeReceiver::groups.load();
#endif
#endif
#ifdef FIRELAMP_PRO
    {
      std::lock_guard<std::mutex> lock(bridge::groupLock);
      const uint32_t now=millis();
      auto sync=d["sync"].to<JsonObject>();
      sync["conflict"]=bridge::group.leaders(now)+unsigned(bridge::localLeader)>1;
      sync["missing"]=bridge::group.missing;sync["stale"]=bridge::group.stale;
      auto peers=sync["peers"].to<JsonArray>();
      for(auto &p:bridge::group.peers)if(p.active(now)){
        auto peer=peers.add<JsonObject>();peer["name"]=String(p.name);
        peer["id"]=p.id;peer["leader"]=p.leader;peer["ageMs"]=now-p.seen;
      }
    }
    d["segments"]=2;
    for(auto field:{"transition","ps","psave","rev","seg[2].{id,col,fx,sx}"})d["writes"].add(field);
    d["writes"].add("seg.pal (current 0..22 palette effect)");
    d["effect"]=unsigned(myLamp.effwrkr.getCurrentEffectNumber());
    d["ready"]=myLamp.effwrkr.studioControls(d["effect"].as<unsigned>(),[&](const auto& items){
      auto controls=d["controls"].to<JsonArray>();
      for(auto &c:items){
        auto o=controls.add<JsonObject>();
        o["id"]=c.getIdx();o["label"]=c.getTitle();o["type"]=unsigned(c.getUiType());
        o["min"]=c.getMin();o["max"]=c.getMax();o["value"]=c.getVal();
      }
      return true;
    });
#endif
    auto *response=r->beginResponseStream(asyncsrv::T_application_json);
    serializeJson(d,*response);r->send(response);
  });
  embui.server.on("/catalog", HTTP_GET, [](AsyncWebServerRequest *request){
    String tag=String("\"")+String(bridge::catalog(),HEX)+"\"";
    if(request->hasHeader("If-None-Match") && request->getHeader("If-None-Match")->value()==tag){
      auto *same=request->beginResponse(304);
      same->addHeader("ETag",tag);request->send(same);return;
    }
    auto *out = request->beginResponseStream(asyncsrv::T_application_json);
    out->addHeader("ETag",tag);
    out->addHeader("Cache-Control","private, no-cache");
    out->print("[");
    bool comma=false;
    for (const auto &item: myLamp.effwrkr.getEffectsList()){
      if (item.flags.hidden || item.eid==effect_t::empty) continue;
      if (comma) out->print(",");
      comma=true;
      JsonDocument entry;
      entry["id"]=e2int(item.eid);
      entry["name"]=item.getLbl();
      entry["favorite"]=bool(item.flags.favorite);
      serializeJson(entry,*out);
    }
    out->print("]");
    request->send(out);
  });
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

  // EmbUI starts mDNS on each station connection. Advertise only the service
  // and port for Remote. The app reads /state after an explicit selection.
  if (WiFi.isConnected()) MDNS.addService("firelamp", "tcp", 80);
  WiFi.onEvent([](arduino_event_id_t event, arduino_event_info_t info){
    Task *t = new Task(5 * TASK_SECOND, TASK_ONCE, [](){
        MDNS.addService("firelamp", "tcp", 80);
        MDNS.addService("wled", "tcp", 80);
        MDNS.addServiceTxt("wled", "tcp", "mac", WiFi.macAddress());
      }, &ts, false, nullptr, nullptr, true);
    t->enableDelayed();
  }, ARDUINO_EVENT_WIFI_STA_GOT_IP);
}
