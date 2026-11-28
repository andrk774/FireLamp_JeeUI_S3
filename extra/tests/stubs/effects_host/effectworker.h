// Host replacement for src/effectworker.h: just enough of FastLED/LedFB to run effects without hardware
#pragma once
#include <algorithm>
#include <array>
#include <cmath>
#include <cstddef>
#include <cstdint>
#include <cstdlib>
#include <stdexcept>
#include <vector>

extern uint32_t fake_millis;
inline uint32_t millis() { return fake_millis; }

struct CRGB {
  uint8_t r{0}, g{0}, b{0};
  CRGB() = default;
  CRGB(uint8_t r, uint8_t g, uint8_t b) : r(r), g(g), b(b) {}
  CRGB& nscale8(uint8_t s) {
    r = (r * (s + 1)) >> 8;
    g = (g * (s + 1)) >> 8;
    b = (b * (s + 1)) >> 8;
    return *this;
  }
  CRGB& operator+=(const CRGB& o) {
    r = std::min(255, r + o.r);
    g = std::min(255, g + o.g);
    b = std::min(255, b + o.b);
    return *this;
  }
};

inline uint8_t random8() { return std::rand() & 0xff; }
inline uint8_t random8(uint8_t lim) { return (random8() * lim) >> 8; }
inline uint16_t random16(uint16_t lim) { return (((std::rand() & 0xffff) * static_cast<uint32_t>(lim)) >> 16); }
inline uint8_t sin8(uint8_t a) { return 128 + 127 * std::sin(a * 2 * M_PI / 256); }
inline CRGB blend(const CRGB& a, const CRGB& b, uint8_t m) {
  auto mix = [m](uint8_t x, uint8_t y) { return static_cast<uint8_t>((x * (255 - m) + y * m) / 255); };
  return CRGB(mix(a.r, b.r), mix(a.g, b.g), mix(a.b, b.b));
}

// smooth rainbow in place of FastLED palettes
using TProgmemRGBPalette16 = int;
inline CRGB ColorFromPalette(const TProgmemRGBPalette16&, uint8_t idx, uint8_t bri = 255) {
  float h = idx * 6.0f / 256;
  float f = h - static_cast<int>(h);
  uint8_t up = 255 * f, dn = 255 * (1 - f);
  CRGB c;
  switch (static_cast<int>(h)) {
    case 0: c = CRGB(255, up, 0); break;
    case 1: c = CRGB(dn, 255, 0); break;
    case 2: c = CRGB(0, 255, up); break;
    case 3: c = CRGB(0, dn, 255); break;
    case 4: c = CRGB(up, 0, 255); break;
    default: c = CRGB(255, 0, dn);
  }
  return c.nscale8(bri);
}

template <typename T>
class LedFB {
  uint16_t _w, _h;
  std::vector<T> _px;

public:
  LedFB(uint16_t w, uint16_t h) : _w(w), _h(h), _px(size_t(w) * h) {}
  uint16_t w() const { return _w; }
  uint16_t h() const { return _h; }
  // unlike the real one it fails on out of canvas access, so that tests catch it
  T& at(int16_t x, int16_t y) {
    if (x < 0 || y < 0 || x >= _w || y >= _h) throw std::out_of_range("canvas access");
    return _px[size_t(y) * _w + x];
  }
  void clear() { std::fill(_px.begin(), _px.end(), T()); }
};

class EffectCalc {
protected:
  LedFB<CRGB>* fb;
  int32_t speed{1}, scale{1};
  TProgmemRGBPalette16 _rainbow{0};
  const TProgmemRGBPalette16* curPalette{&_rainbow};

public:
  explicit EffectCalc(LedFB<CRGB>* framebuffer) : fb(framebuffer) {}
  virtual ~EffectCalc() = default;
  virtual void load() {}
  virtual bool run() = 0;
  virtual void palettesload() {}
  virtual void setControl(size_t idx, int32_t value) {
    if (idx == 0) speed = value;
    if (idx == 1) scale = value;
  }
};
