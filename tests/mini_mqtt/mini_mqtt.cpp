#include "mini_logic.hpp"
#include <PubSubClient.h>
struct Config {
    String host="", user="test", password="private-pwd", prefix="firelamp/main/";
    uint16_t port=1883;
} config;
MiniState lamp;
namespace board { constexpr char chip[] = "ESP8266"; }
#include "mqtt.hpp"

int main() {
    auto &c=mini_mqtt::client;
    mqttTick();
    assert(!mqttConnected() && c.attempts==0);
    config.host="192.0.2.10";
    c.fail=true;
    clockMs=UINT32_MAX-1000;
    mqttTick();
    assert(!mqttConnected() && c.attempts==1);
    clockMs+=14999;
    mqttTick();
    assert(c.attempts==1);
    ++clockMs;
    c.fail=false;
    mqttTick();
    assert(c.attempts==2 && mqttConnected() && c.subscriptions.size()==2);
    assert(c.messages.at("firelamp/A0A1A2A3A4A5/available")=="online");
    const String light=config.prefix+"set/ha_light",sleep=config.prefix+"set/ha_sleep";
    JsonDocument d;
    const auto& msg=c.messages.at("homeassistant/light/A0A1A2A3A4A5/config");
    assert(msg.find(config.password)==String::npos && !deserializeJson(d,msg));
    assert(d["default_entity_id"]=="light.firelamp" && d["cmd_t"]==light);
    assert(d["fx_list"].size()==EFFECT_COUNT && d["fx_list"][0]=="fire2012");
    assert(d["fx_list"][5]=="balance");
    assert(!deserializeJson(d,c.messages.at("homeassistant/number/A0A1A2A3A4A5_sleep/config")));
    assert(d["default_entity_id"]=="number.firelamp_sleep" && d["cmd_t"]==sleep);
    c.send(sleep,R"({"data":30})");
    assert(!lamp.sleep(clockMs));
    c.send("firelamp/balcony/set/ha_light",R"({"data":{"state":"ON"}})");
    for (const auto *bad : {R"({"data":{"state":"ON","brightness":256}})",
                            R"({"data":{"state":"ON","effect":"invalid"}})",
                            R"({"data":{"state":"ON","unknown":1}})",
                            R"({"data":{"state":"on"}})", R"({"data":true})", "{"})
        c.send(light,bad);
    assert(!lamp.power && lamp.brightness==13);
    c.send(light,R"({"data":{"state":"ON","brightness":128,"effect":"aurora"}})");
    c.send(sleep,R"({"data":30})");
    c.send(sleep,R"({"data":181})");
    mqttTick();
    assert(lamp.power && lamp.brightness==128 && lamp.sleep(clockMs)==30);
    assert(!deserializeJson(d,c.messages.at(config.prefix+"ha/light/state")));
    assert(d["state"]=="ON" && d["effect"]=="aurora" && d["brightness"]==128);
    c.send(light,R"({"data":{"effect":"balance"}})");
    mqttTick();
    assert(lamp.power && lamp.effect==5 && lamp.brightness==128 && lamp.sleep(clockMs)==30);
    assert(!deserializeJson(d,c.messages.at(config.prefix+"ha/light/state")));
    assert(d["effect"]=="balance");
    clockMs+=60000;
    mqttTick();
    assert(c.messages.at(config.prefix+"ha/sleep/state")=="29");
    c.send(sleep,R"({"data":0})");
    assert(!lamp.sleep(clockMs));
    c.send(light,R"({"data":{"state":"ON","brightness":0}})");
    assert(!lamp.power);
    mqttDisconnect();
    assert(c.messages.at("firelamp/A0A1A2A3A4A5/available")=="offline" && !mqttConnected());
    config.prefix="firelamp/balcony/";
    mqttTick();
    assert(!deserializeJson(d,msg) && d["default_entity_id"]=="light.firelamp_balcony");
    WiFi.up=false;
    mqttTick();
    assert(!mqttConnected());
    puts("FireLamp Mini MQTT discovery, command validation, timer and reconnect OK");
}
