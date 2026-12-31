#pragma once
#include <EEPROM.h>
#if defined(ESP8266)
#include <coredecls.h>
#else
#include <esp_rom_crc.h>
#endif
#include "mini_logic.hpp"

struct MiniConfig {
    String ssid, pass, host, user, password;
    String prefix = "firelamp/main/";
    uint16_t port = 1883;
};

namespace mini {
// EEPROM uses a dedicated ESP8266 sector or the ESP32 NVS partition. Do not format
// a filesystem belonging to another sketch. Never save Wi-Fi SDK settings.
struct Stored {
    uint32_t version;
    char ssid[33], pass[64], host[64], user[33], password[65], prefix[49];
    uint16_t port;
    uint8_t count;
    uint8_t reserved[3];
    uint32_t checksum;
};

constexpr uint32_t RECORD_ID = 0x4d494e01;

inline bool safeText(const String& value, size_t max) {
    if (value.length() > max) return false;
    for (size_t i = 0; i < value.length(); ++i)
        if (uint8_t(value[i]) < 32 || uint8_t(value[i]) == 127) return false;
    return true;
}

inline bool valid(const MiniConfig& cfg) {
    return safeText(cfg.ssid, 32) && safeText(cfg.pass, 63)
        && (cfg.ssid.length() ? cfg.pass.length() >= 8 : cfg.pass.isEmpty())
        && safeText(cfg.host, 63) && (cfg.host.isEmpty() || validHost(cfg.host.c_str()))
        && safeText(cfg.prefix, 48) && validPrefix(cfg.prefix.c_str()) && cfg.port
        && safeText(cfg.user, 32) && safeText(cfg.password, 64)
        && (cfg.user.length() || cfg.password.isEmpty());
}

inline uint32_t checksum(const Stored& record) {
    constexpr auto size = offsetof(Stored, checksum);
#if defined(ESP8266)
    return crc32(&record, size); // Preserve Mini 1.0 records.
#else
    return esp_rom_crc32_le(0, reinterpret_cast<const uint8_t*>(&record), size);
#endif
}

inline bool save(const MiniConfig& cfg, uint8_t count) {
    if (!count || count > MAX_PIXELS || !valid(cfg)) return false;
    Stored record{};
    record.version = RECORD_ID;
    cfg.ssid.toCharArray(record.ssid, sizeof(record.ssid));
    cfg.pass.toCharArray(record.pass, sizeof(record.pass));
    cfg.host.toCharArray(record.host, sizeof(record.host));
    cfg.user.toCharArray(record.user, sizeof(record.user));
    cfg.password.toCharArray(record.password, sizeof(record.password));
    cfg.prefix.toCharArray(record.prefix, sizeof(record.prefix));
    record.port = cfg.port;
    record.count = count;
    record.checksum = checksum(record);
    EEPROM.put(0, record);
    return EEPROM.commit();
}

inline void load(MiniConfig& cfg, MiniState& state) {
#if defined(ESP8266)
    EEPROM.begin(sizeof(Stored));
#else
    if (!EEPROM.begin(sizeof(Stored))) return;
#endif
    Stored record{};
    EEPROM.get(0, record);
    if (record.version != RECORD_ID || record.checksum != checksum(record)
            || !record.count || record.count > MAX_PIXELS) return;
    record.ssid[32] = record.pass[63] = record.host[63] = record.user[32] = 0;
    record.password[64] = record.prefix[48] = 0;
    MiniConfig saved;
    saved.ssid = record.ssid;
    saved.pass = record.pass;
    saved.host = record.host;
    saved.user = record.user;
    saved.password = record.password;
    saved.prefix = record.prefix;
    saved.port = record.port;
    if (!valid(saved)) return;
    cfg = saved;
    state.count = record.count;
}
}  // namespace mini
