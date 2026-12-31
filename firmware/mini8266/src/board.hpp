#pragma once
#include <stdint.h>

// The Arduino variants use different D numbers. Use physical GPIOs throughout.
namespace board {
#if defined(CONFIG_IDF_TARGET_ESP32C3)
constexpr char chip[] = "ESP32-C3";
constexpr uint8_t flashMB = 4, led = 4, button = 9;
constexpr uint8_t buses[][2] = {{8,10}};
#elif defined(CONFIG_IDF_TARGET_ESP32S2)
constexpr char chip[] = "ESP32-S2";
constexpr uint8_t flashMB = 4, led = 11, button = 0;
constexpr uint8_t buses[][2] = {{33,35}};
#elif defined(ESP8266)
#if defined(ARDUINO_ESP8266_WEMOS_D1MINILITE)
constexpr char chip[] = "ESP8285";
constexpr uint8_t flashMB = 1;
#else
constexpr char chip[] = "ESP8266";
#if defined(ARDUINO_ESP8266_WEMOS_D1MINIPRO)
constexpr uint8_t flashMB = 16;
#else
constexpr uint8_t flashMB = 4;
#endif
#endif
constexpr uint8_t led = 13, button = 0;
constexpr uint8_t buses[][2] = {{14,12}, {12,14}, {4,5}, {5,4}};
#else
#error "Choose a FireLamp Mini board"
#endif
constexpr uint32_t bytes = uint32_t(flashMB) * 1024 * 1024;
static_assert(led != button, "Strip and setup button must not share a pin");
} // namespace board
