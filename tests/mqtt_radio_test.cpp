#include <cassert>
#include <functional>
#include <string>
#include "radio_fw.hpp"

struct AsyncMqttClientMessageProperties { bool retain; };
struct RadioBroker {
    std::function<void(char*,char*,AsyncMqttClientMessageProperties,size_t,size_t,size_t)> receive;
    template<typename F> void onMessage(F callback){assert(!receive);receive=callback;}
    void send(std::string topic,std::string msg,bool retain=false,size_t index=0,size_t missing=0){
        receive(topic.data(),msg.data(),{retain},msg.size(),index,msg.size()+missing);
    }
};

#include "mqtt_fixture.hpp"
namespace radio_fw {
Playback actual=Playback::unavailable;
Playback playback(){return actual;}
std::vector<bool> requests;
void requestPower(bool on){requests.push_back(on);}
}
#include "mqtt_ha_host.hpp"

int main(){
    using namespace radio_fw;
    const String config="homeassistant/switch/abc_radio/config";
    const String command="test/set/ha_radio",state="test/ha/radio/state";
    mqtt_ha_start();
    broker.reconnect();scheduled();
    assert(!embui.action.callbacks.count("ha_radio"));
    assert(broker.counts[config]==1&&broker.retained[config].empty());
    assert(broker.retained[state].empty());
    actual=Playback::stopped;scheduled();
    JsonDocument d;
    assert(!deserializeJson(d,broker.retained[config]));
    assert(d["cmd_t"]==command&&d["stat_t"]==state&&d["avty_t"]=="firelamp/abc/available");
    assert(d["uniq_id"]=="abc_radio"&&d["dev"]["ids"][0]=="abc");
    assert(d["state_on"]=="ON"&&d["state_off"]=="OFF"&&d["retain"]==false);
    assert(broker.retained[config].find("://")==String::npos);
    const String on=d["payload_on"].as<String>(),off=d["payload_off"].as<String>();
    assert(on==R"({"data":true})"&&off==R"({"data":false})");
    broker.send(command,on,true);
    broker.send(command,off,true);
    broker.send(command,on,false,2);
    broker.send(command,on,false,0,4);
    broker.send("other/set/ha_radio",on);
    for(auto msg:{"", "ON", "true", "{", R"({"data":1})", R"({"data":"true"})",
                  R"({"data":true,"url":"x"})"})broker.send(command,msg);
    assert(requests.empty());
    broker.send(command,on);broker.send(command,on);scheduled();
    assert((requests==std::vector<bool>{true,true}));
    assert(broker.retained[state]=="OFF"); // A command is not playback confirmation.
    actual=Playback::playing;scheduled();scheduled();
    assert(broker.retained[state]=="ON"&&broker.counts[config]==2);
    broker.reconnect();scheduled();
    assert(broker.counts[config]==3&&broker.retained[state]=="ON");
    broker.send(command,off);scheduled();
    assert(!requests.back()&&broker.retained[state]=="ON");
    actual=Playback::stopped;scheduled();assert(broker.retained[state]=="OFF");
    actual=Playback::unavailable;scheduled();
    assert(broker.retained[state].empty()&&broker.retained[config].empty());
    myLamp.sleep=19;scheduled();
    assert(broker.retained["ha/sleep/state"]=="19"&&broker.retained["ha/sleep/remaining"]=="19");
    const String light="homeassistant/light/abc/config",timer="homeassistant/number/abc_sleep/config";
    auto idFor=[&](const String& path){
        JsonDocument cfg;
        assert(!deserializeJson(cfg,broker.retained[path]));
        return String(cfg["default_entity_id"]|"");
    };
    assert(idFor(light).empty()&&idFor(timer).empty());
    actual=Playback::stopped;
    embui.prefix="firelamp/main/";
    broker.reconnect();scheduled();
    assert(idFor(light)=="light.firelamp"&&idFor(timer)=="number.firelamp_sleep");
    assert(idFor(config)=="switch.firelamp_radio");
    embui.prefix="firelamp/balcony/";
    broker.reconnect();scheduled();
    assert(idFor(light)=="light.firelamp_balcony"&&idFor(timer).empty()&&idFor(config).empty());
    puts("MQTT radio discovery, replay rejection, confirmed playback and removal passed");
}
