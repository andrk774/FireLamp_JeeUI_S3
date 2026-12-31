#pragma once
#include <ArduinoJson.h>
#include <PubSubClient.h>

// Included by main.cpp after MiniConfig, MiniState and the effect table.
namespace mini_mqtt {
static WiFiClient tcp;
static PubSubClient client(tcp);
static String id, availability, brokerHost;
static uint32_t nextTry, lastCheck;
static bool retrying, dirty, allocated;
static uint8_t oldBrightness, oldEffect;
static bool oldPower;
static unsigned oldMinutes;

inline bool publishJson(const String &topic, const JsonDocument &doc) {
    if (doc.overflowed()) return false;
    String payload;
    const size_t size = measureJson(doc);
    payload.reserve(size + 1);
    if (serializeJson(doc, payload) != size) return false;
    return client.publish(topic.c_str(), payload.c_str(), true);
}

inline bool discovery(bool timer) {
    JsonDocument doc;
    doc["dev"]["ids"].add(id);
    doc["dev"]["name"] = String("FireLamp Mini ") + (id.c_str() + 8);
    doc["dev"]["mf"] = "FireLamp";
    doc["dev"]["mdl"] = board::chip;
    doc["dev"]["cu"] = String("http://") + WiFi.localIP().toString();
    doc["avty_t"] = availability;
    doc["retain"] = false;
    if (timer) {
        doc["name"] = "Sleep timer";
        doc["uniq_id"] = id + "_sleep";
        if (config.prefix == "firelamp/main/") doc["default_entity_id"] = "number.firelamp_sleep";
        doc["cmd_t"] = config.prefix + "set/ha_sleep";
        doc["cmd_tpl"] = "{\"data\": {{ value | int }} }";
        doc["stat_t"] = config.prefix + "ha/sleep/state";
        doc["min"] = 0;
        doc["max"] = 180;
        doc["step"] = 5;
        doc["unit_of_meas"] = "min";
        doc["ic"] = "mdi:sleep";
        return publishJson(String("homeassistant/number/") + id + "_sleep/config", doc);
    }
    doc["name"] = nullptr;
    doc["uniq_id"] = id + "_light";
    if (config.prefix == "firelamp/main/") doc["default_entity_id"] = "light.firelamp";
    if (config.prefix == "firelamp/balcony/") doc["default_entity_id"] = "light.firelamp_balcony";
    doc["schema"] = "template";
    doc["cmd_t"] = config.prefix + "set/ha_light";
    doc["cmd_on_tpl"] = "{\"data\":{\"state\":\"ON\""
                        "{%- if brightness is defined -%},\"brightness\":{{ brightness }}{%- endif -%}"
                        "{%- if effect is defined -%},\"effect\":{{ effect | to_json }}{%- endif -%}}}";
    doc["cmd_off_tpl"] = "{\"data\":{\"state\":\"OFF\"}}";
    doc["stat_t"] = config.prefix + "ha/light/state";
    doc["stat_tpl"] = "{{ value_json.state | lower }}";
    doc["bri_tpl"] = "{{ value_json.brightness }}";
    doc["fx_tpl"] = "{{ value_json.effect }}";
    for (unsigned i = 0; i < EFFECT_COUNT; ++i) doc["fx_list"].add(EFFECTS[i]);
    return publishJson(String("homeassistant/light/") + id + "/config", doc);
}

inline void receive(char *topic, uint8_t *payload, unsigned length) {
    if (!length || length > 192) return;
    JsonDocument cmd;
    if (deserializeJson(cmd, payload, length) || cmd.size() != 1) return;
    JsonVariantConst data = cmd["data"];
    if (config.prefix + "set/ha_sleep" == topic) {
        if (data.is<unsigned>() && data.as<unsigned>() <= 180) {
            lamp.setSleep(data.as<unsigned>(), millis());
            dirty = true;
        }
        return;
    }
    if (config.prefix + "set/ha_light" != topic || !data.is<JsonObjectConst>()) return;
    // Validate the entire message before applying any change, including power.
    auto obj = data.as<JsonObjectConst>();
    for (JsonPairConst kv : obj) {
        const char *key = kv.key().c_str();
        if (!strcmp(key, "state")) {
            if (kv.value() != "ON" && kv.value() != "OFF") return;
        } else if (!strcmp(key, "brightness")) {
            if (!kv.value().is<uint8_t>()) return;
        } else if (!strcmp(key, "effect")) {
            if (!kv.value().is<const char *>()) return;
        } else return;
    }
    if (obj["effect"].is<const char *>() && !lamp.setEffect(obj["effect"].as<const char *>())) return;
    if (obj["brightness"].is<uint8_t>()) {
        const auto value = obj["brightness"].as<uint8_t>();
        if (value) lamp.brightness = value;
        else { lamp.setPower(false); dirty = true; return; }
    }
    if (obj["state"].is<const char *>()) lamp.setPower(obj["state"] == "ON");
    dirty = true;
}

inline bool sendState(uint32_t now) {
    const unsigned minutes = lamp.sleep(now);
    if (dirty || oldBrightness != lamp.brightness || oldEffect != lamp.effect || oldPower != lamp.power) {
        JsonDocument status;
        status["state"] = lamp.power ? "ON" : "OFF";
        status["brightness"] = lamp.brightness;
        status["effect"] = lamp.label();
        if (!publishJson(config.prefix + "ha/light/state", status)) return false;
        oldBrightness = lamp.brightness;
        oldEffect = lamp.effect;
        oldPower = lamp.power;
    }
    if (dirty || oldMinutes != minutes) {
        char text[12];
        snprintf(text, sizeof(text), "%u", minutes);
        if (!client.publish((config.prefix + "ha/sleep/state").c_str(), text, true)) return false;
        oldMinutes = minutes;
    }
    dirty = false;
    return true;
}

inline void connectBroker() {
    if (!allocated) {
        uint8_t mac[6];
        WiFi.macAddress(mac);
        char hex[13];
        snprintf(hex, sizeof(hex), "%02X%02X%02X%02X%02X%02X", mac[0],mac[1],mac[2],mac[3],mac[4],mac[5]);
        id = hex;
        availability = String("firelamp/") + id + "/available";
        tcp.setTimeout(750);
#if defined(ESP32)
        tcp.setConnectionTimeout(750);
#endif
        brokerHost = config.host;
        client.setServer(brokerHost.c_str(), config.port);
        client.setCallback(receive);
        client.setSocketTimeout(1);
        if (!client.setBufferSize(1536)) return;
        allocated = true;
    }
    if (!client.connect((String("mini-") + id).c_str(), config.user.length() ? config.user.c_str() : nullptr,
                        config.user.length() ? config.password.c_str() : nullptr,
                        availability.c_str(), 1, true, "offline")) return;
    dirty = true;
    if (!client.subscribe((config.prefix + "set/ha_light").c_str()) ||
        !client.subscribe((config.prefix + "set/ha_sleep").c_str()) ||
        !discovery(false) || !discovery(true) || !sendState(millis()) ||
        !client.publish(availability.c_str(), "online", true)) tcp.stop();
}
} // namespace mini_mqtt

inline bool mqttConnected() { return mini_mqtt::client.connected(); }

inline void mqttDisconnect() {
    using namespace mini_mqtt;
    if (client.connected()) {
        if (client.publish(availability.c_str(), "offline", true)) client.disconnect();
        else tcp.stop();
    }
}

inline void mqttTick() {
    using namespace mini_mqtt;
    if (!WiFi.isConnected() || !config.host.length()) {
        if (client.connected()) tcp.stop();
        return;
    }
    const uint32_t now = millis();
    if (!client.connected()) {
        if (retrying && int32_t(now - nextTry) < 0) return;
        retrying = true;
        nextTry = now + 15000;
        connectBroker();
        return;
    }
    if (!client.loop()) return;
    if (dirty || now - lastCheck >= 500) {
        lastCheck = now;
        if (!sendState(now)) tcp.stop();
    }
}
