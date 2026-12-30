#include <Arduino.h>
#include <ArduinoJson.h>
#include <Adafruit_NeoPixel.h>
#include <ESP8266WiFi.h>
#include <ESP8266WebServer.h>
#include <Wire.h>
#include <U8g2lib.h>

#include "settings.hpp"
#include "web.hpp"

MiniState lamp;
MiniConfig config;
#include "mqtt.hpp"

namespace {
constexpr uint8_t LED_PIN = 13;  // D7 on NodeMCU
constexpr uint8_t FLASH_BUTTON = 0;
constexpr uint32_t WIFI_WAIT_MS = 20000;
ESP8266WebServer server(80);
Adafruit_NeoPixel strip(MAX_PIXELS, LED_PIN, NEO_GRB + NEO_KHZ800);
U8G2_SSD1306_128X64_NONAME_F_HW_I2C* oled = nullptr;
uint8_t sdaPin, sclPin, address;
char portalName[16], portalKey[13];
bool portal = false, forced = false, restart = false, flashOK = false;
uint32_t lastOnline = 0, restartAt = 0;

void detectScreen() {
    // Probe only the two common onboard OLED buses, never the strip or boot pins.
    constexpr uint8_t buses[][2] = {{14,12}, {12,14}, {4,5}, {5,4}};
    for (const auto& bus : buses) {
        Wire.begin(bus[0], bus[1]);
        for (uint8_t addr : {0x3c, 0x3d}) {
            Wire.beginTransmission(addr);
            if (Wire.endTransmission() != 0) continue;
            sdaPin = bus[0];
            sclPin = bus[1];
            address = addr;
            static U8G2_SSD1306_128X64_NONAME_F_HW_I2C screen(
                U8G2_R0, U8X8_PIN_NONE, sclPin, sdaPin);
            oled = &screen;
            oled->setI2CAddress(address << 1);
            oled->begin();
            oled->setContrast(80);
            oled->setFont(u8g2_font_6x12_tf);
            Serial.printf("OLED SDA %d SCL %d 0x%02X\n", sdaPin, sclPin, address);
            return;
        }
    }
    Serial.println(F("OLED not found, use USB output"));
}

void updateScreen(uint32_t now) {
    static uint32_t last = 0;
    if (!oled || now - last < 1000) return;
    last = now;
    oled->clearBuffer();
    char line[24];
    if (portal) {
        oled->drawStr(0, 11, "FireLamp Mini / Wi-Fi");
        oled->drawStr(0, 24, portalName);
        snprintf(line, sizeof(line), "Key: %s", portalKey);
        oled->drawStr(0, 37, line);
        oled->drawStr(0, 50, "http://192.168.4.1");
        oled->drawStr(0, 63, flashOK ? "Setup mode" : "Need 4 MB flash");
    } else {
        const bool connected = WiFi.isConnected();
        oled->drawStr(0, 11, mqttConnected() ? "FireLamp Mini + MQTT" : "FireLamp Mini");
        oled->drawStr(0, 24, connected ? WiFi.localIP().toString().c_str() : "Connecting Wi-Fi...");
        snprintf(line, sizeof(line), "%s %u%%  %s", lamp.power ? "ON" : "OFF", lamp.percent(), lamp.label());
        oled->drawStr(0, 37, line);
        snprintf(line, sizeof(line), "%u LEDs  %u min", unsigned(lamp.count), lamp.sleep(now));
        oled->drawStr(0, 50, line);
        oled->drawStr(0, 63, "Setup: hold FLASH 3s");
    }
    oled->sendBuffer();
}

void startPortal(bool manual) {
    if (manual) {
        forced = true;
        mqttDisconnect();
    }
    WiFi.mode(forced || config.ssid.isEmpty() ? WIFI_AP : WIFI_AP_STA);
    // Draw 60 random bits with the radio on. No MAC-derived or shared password.
    constexpr char alphabet[] = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    uint8_t entropy[12];
    ESP.random(entropy, sizeof(entropy));
    for (size_t i = 0; i < sizeof(entropy); ++i) portalKey[i] = alphabet[entropy[i] & 31];
    snprintf(portalName, sizeof(portalName), "FireLamp-%06X", ESP.getChipId() & 0xffffffU);
    portal = WiFi.softAP(portalName, portalKey);
    if (portal) Serial.printf("Setup %s  Key %s  http://192.168.4.1\n", portalName, portalKey);
    else Serial.println(F("AP start failed"));
    lastOnline = millis();
}

void wifiTick(uint32_t now) {
    static bool held = false, announced = false;
    static uint32_t since = 0;
    if (digitalRead(FLASH_BUTTON) != LOW) held = false;
    else if (!held) { held = true; since = now; }
    else if (!forced && !portal && now - since >= 3000) {
        startPortal(true);
        return;
    }
    if (WiFi.isConnected() && !forced) {
        if (!announced) Serial.printf("FireLamp Mini http://%s\n", WiFi.localIP().toString().c_str());
        announced = true;
        lastOnline = now;
        if (portal) {
            WiFi.softAPdisconnect(true);
            portal = false;
            memset(portalKey, 0, sizeof(portalKey));
        }
    } else {
        announced = false;
        if (!portal && now - lastOnline >= WIFI_WAIT_MS) startPortal(forced);
    }
}

void draw(uint32_t now) {
    static uint32_t last = 0;
    static bool lit = false;
    if (!lamp.power && !lit) return;
    if (lamp.power && now - last < 40) return;
    last = now;
    lit = lamp.power;
    const uint8_t level = mini::drive(lamp);
    auto adjust = [level](uint8_t channel) { return (unsigned(channel) * level + 127) / 255; };
    strip.clear();
    if (level) {
        for (uint8_t i = 0; i < lamp.count; ++i) {
            auto px = mini::color(lamp.effect, i, lamp.count, now / 40);
            strip.setPixelColor(i, adjust(px.r), adjust(px.g), adjust(px.b));
        }
    }
    strip.show();
}

bool fromSetup() {
    return portal && server.client().localIP() == WiFi.softAPIP()
        && WiFi.softAPgetStationNum() != 0;
}

void sendJson(int code, const JsonDocument& doc) {
    server.sendHeader(F("Cache-Control"), F("no-store"));
    String body;
    serializeJson(doc, body);
    server.send(code, "application/json; charset=utf-8", body);
}

void fail(int code, const char* message) {
    JsonDocument error;
    error["error"] = message;
    sendJson(code, error);
}

bool localRequest(bool write) {
    const String ip = server.client().localIP().toString();
    const String host = server.hostHeader();
    const String origin = server.header("Origin");
    // Match the address actually serving this request to block DNS rebinding.
    if ((host != ip && host != ip + ":80") ||
        (origin.length() && origin != "http://" + ip && origin != "http://" + ip + ":80") ||
        (write && server.header("X-FireLamp") != "1")) {
        fail(403, "Откройте панель по IP лампы");
        return false;
    }
    if (write && restart) {
        fail(409, "Лампа перезапускается");
        return false;
    }
    return true;
}

void stateResponse() {
    const bool setupAP = fromSetup();
    JsonDocument doc;
    doc["fw"] = "Mini 1.0";
    doc["profile"] = "FireLamp Mini";
    doc["pwr"] = lamp.power;
    doc["bright"] = lamp.brightness;
    doc["brtscale"] = 255;
    doc["brtpct"] = lamp.percent();
    doc["effect"] = lamp.effect;
    doc["effect_lbl"] = lamp.label();
    for (const auto* name : EFFECTS) doc["effects"].add(name);
    doc["sleep"] = lamp.sleep(millis());
    doc["count"] = lamp.count;
    doc["max"] = MAX_PIXELS;
    doc["ledPin"] = LED_PIN;
    doc["limited"] = lamp.power && lamp.brightness > mini::drive(lamp);
    doc["drive"] = (mini::drive(lamp) * 100U + 127) / 255;
    doc["ip"] = server.client().localIP().toString();
    doc["ssid"] = config.ssid;
    doc["setup"] = setupAP;
    doc["connected"] = WiFi.isConnected();
    doc["oled"] = oled != nullptr;
    if (oled) {
        doc["addr"] = address;
        doc["sda"] = sdaPin;
        doc["scl"] = sclPin;
    }
    doc["mqtt"] = mqttConnected();
    doc["host"] = config.host;
    doc["port"] = config.port;
    doc["user"] = setupAP ? config.user : "";
    doc["prefix"] = config.prefix;
    sendJson(200, doc);
}

bool validForm(unsigned maxFields) {
    if (server.args() < 1 || unsigned(server.args()) > maxFields) return false;
    if (server.method() == HTTP_POST &&
        !server.header("Content-Type").startsWith("application/x-www-form-urlencoded")) return false;
    for (int i = 0; i < server.args(); ++i) {
        if (!mini::safeText(server.argName(i), 12) || !mini::safeText(server.arg(i), 64)) return false;
        for (int j = 0; j < i; ++j)
            if (server.argName(i) == server.argName(j)) return false;
    }
    return true;
}

void command() {
    if (!localRequest(true)) return;
    mini::Field fields[4];
    if (!validForm(4)) return fail(400, "Проверьте поля команды");
    for (int i = 0; i < server.args(); ++i)
        fields[i] = {server.argName(i).c_str(), server.arg(i).c_str()};
    if (!mini::apply(lamp, fields, server.args(), millis()))
        return fail(400, "Проверьте команду. Для таймера сначала включите свет");
    stateResponse();
}

void configure() {
    if (!localRequest(true)) return;
    if (!flashOK) return fail(409, "Нужна плата с 4 МБ флеш-памяти");
    if (!validForm(5) || !server.hasArg("plain")) return fail(400, "Проверьте параметры");
    // The ESP8266 form parser merges URL and body fields. Accept config only
    // when all of them appear in the form body, including empty values.
    const String& body = server.arg("plain");
    for (int i = 0; i < server.args(); ++i) {
        const String field = server.argName(i) + "=";
        if (!body.startsWith(field) && body.indexOf("&" + field) < 0)
            return fail(400, "Передавайте настройки в теле запроса");
    }
    const bool pixels = server.hasArg("count");
    const bool wifi = server.hasArg("ssid");
    if (!pixels && !fromSetup())
        return fail(403, "Удерживайте FLASH 3 секунды и откройте точку доступа лампы");
    MiniConfig next = config;
    unsigned count = lamp.count;
    if (pixels) {
        if (server.args() != 1 || !mini::decimal(server.arg("count").c_str(), MAX_PIXELS, count) || !count)
            return fail(400, "Укажите от 1 до 120 светодиодов");
        if (count == lamp.count) return stateResponse();
    } else if (wifi) {
        if (server.args() != 2 || !server.hasArg("pass") || !server.arg("ssid").length())
            return fail(400, "Укажите имя сети и пароль");
        next.ssid = server.arg("ssid");
        next.pass = server.arg("pass");
    } else {
        if (!server.hasArg("host")) return fail(400, "Укажите адрес MQTT");
        for (int i = 0; i < server.args(); ++i) {
            const auto& key = server.argName(i);
            if (key != "host" && key != "port" && key != "user" && key != "password" && key != "prefix")
                return fail(400, "Неизвестный параметр MQTT");
        }
        next.host = server.arg("host");
        if (server.hasArg("port")) {
            unsigned port;
            if (!mini::decimal(server.arg("port").c_str(), 65535, port) || !port)
                return fail(400, "Недопустимый порт");
            next.port = port;
        }
        if (server.hasArg("prefix")) next.prefix = server.arg("prefix");
        if (server.hasArg("user")) next.user = server.arg("user");
        if (next.host != config.host || next.user != config.user || next.port != config.port)
            next.password = "";
        if (server.hasArg("password")) next.password = server.arg("password");
        if (next.host.isEmpty()) { next.user = ""; next.password = ""; }
    }
    if (!mini::valid(next)) return fail(400, "Проверьте имя сети, адрес, пароль и префикс");
    static uint32_t lastWrite = 0;
    if (lastWrite && millis() - lastWrite < 2000) return fail(429, "Повторите через 2 секунды");
    if (!mini::save(next, count)) return fail(500, "Не удалось сохранить настройки");
    lastWrite = millis();
    if (pixels) {
        lamp.count = count;
        return stateResponse();
    }
    JsonDocument reply;
    reply["ok"] = true;
    reply["restart"] = true;
    sendJson(200, reply);
    restart = true;
    restartAt = millis();
}

void startWeb() {
    server.collectHeaders("Origin", "Content-Type", "X-FireLamp");
    server.on("/", HTTP_GET, [] {
        if (!localRequest(false)) return;
        server.sendHeader(F("X-Frame-Options"), F("DENY"));
        server.sendHeader(F("Cache-Control"), F("no-store"));
        server.send_P(200, PSTR("text/html; charset=utf-8"), MINI_HTML);
    });
    server.on("/state", HTTP_GET, [] { if (localRequest(false)) stateResponse(); });
    server.on("/cmd", HTTP_POST, command);
    server.on("/cmd", HTTP_GET, command);
    server.on("/config", HTTP_POST, configure);
    server.onNotFound([] { fail(404, "Адрес не найден"); });
    server.begin();
}
}  // namespace

void setup() {
    Serial.begin(115200);
    pinMode(FLASH_BUTTON, INPUT_PULLUP);
    strip.begin();
    strip.clear();
    strip.show();
    flashOK = ESP.getFlashChipRealSize() == 4194304;
    if (flashOK) mini::load(config, lamp);
    detectScreen();
    WiFi.persistent(false);
    if (config.ssid.isEmpty()) startPortal(true);
    else {
        WiFi.mode(WIFI_STA);
        WiFi.setAutoReconnect(true);
        WiFi.begin(config.ssid.c_str(), config.pass.c_str());
        lastOnline = millis();
    }
    startWeb();
}

void loop() {
    lamp.expire(millis());
    draw(millis());
    server.handleClient();
    if (restart && millis() - restartAt >= 500) {
        lamp.setPower(false);
        draw(millis());
        mqttDisconnect();
        ESP.restart();
    }
    wifiTick(millis());
    mqttTick();
    updateScreen(millis());
    yield();
}
