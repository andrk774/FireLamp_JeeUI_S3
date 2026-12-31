#pragma once
#include <stdint.h>

// One moving band shared by the Mini strip and the long axis of an ESP32 panel.
// Fixed point only. Time repeats every 16384 ms, including across millis() wrap.
namespace firelamp_balance {
inline uint16_t ease(uint16_t u) {  // smoothstep, 0..256 inclusive
  return (uint32_t(u) * u * (768 - 2 * u) + 32768) >> 16;
}

inline uint32_t blend(uint32_t a, uint32_t b, uint16_t u) {
  // Red and blue can share a multiply. The spare byte keeps the sums separate.
  const uint32_t rb = (a & 0xff00ff) * (256 - u) + (b & 0xff00ff) * u;
  const uint32_t g = (a & 0x00ff00) * (256 - u) + (b & 0x00ff00) * u;
  return ((rb >> 8) & 0xff00ff) | ((g >> 8) & 0x00ff00);
}

struct Frame {
  uint32_t edge, center;
  uint16_t position;

  explicit Frame(uint32_t ms) {
    const uint16_t phase = ms & 16383;
    const uint16_t u = ease((phase <= 8192 ? phase : 16384 - phase) / 32);
    edge = blend(0xf113d7, 0x2231ff, u);
    // Pass through azure so the turquoise and magenta never mix to grey.
    center = u <= 128 ? blend(0x00f6d6, 0x498cff, 2 * u)
                      : blend(0x498cff, 0xff00b0, 2 * u - 256);
    const uint16_t sweep = (phase + 2048) & 8191;
    position = 184 + (656 * ease((sweep <= 4096 ? sweep : 8192 - sweep) / 16) >> 8);
  }

  uint32_t pixel(uint16_t index, uint16_t count) const {
    const int x = count > 1 ? (uint32_t(index) * 1024 + (count - 1) / 2) / (count - 1) : 512;
    const int d = x >= position ? x - position : position - x;
    if (d >= 328) return edge;
    if (d <= 102) return center;
    return blend(edge, center, ease((328 - d) * 256 / 226));
  }
};

inline uint32_t color(uint16_t index, uint16_t count, uint32_t ms) {
  return Frame(ms).pixel(index, count);
}
}  // namespace firelamp_balance
