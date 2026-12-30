#pragma once
#if defined(FIRELAMP_PRO) && defined(LAMP_FEATURE_RADIO)
#include <atomic>
#include <cstdint>
namespace radio_fw {
void begin();
void poll();
void remote(unsigned key);
// Absolute power commands from the network are applied by poll(), never by
// the AsyncTCP callback. Playback exposes no station data or stream URL.
enum class Playback { unavailable, stopped, playing };
Playback playback();
void requestPower(bool on);
inline std::atomic<uint32_t> pins{0}, levels{0};
inline int pin(uint32_t packed, unsigned n) {return int((packed >> (n*8))&255)-1;}
}
#endif
