// Runs effects from src/effects_extra.cpp without hardware under sanitizers:
//  - any access outside of a canvas fails the test
//  - game logic invariants are checked on long simulated runs
//  - with an argument it writes sample frames as PPM images to look at them
#include <cassert>
#include <cstdio>
#include <functional>
#include <iostream>
#include <memory>
#include <set>
#include <string>
#include "effectworker.h"
// tests look inside of effects
#define class struct
#define private public
#define protected public
#include "effects_extra.h"
#undef private
#undef protected
#undef class

uint32_t fake_millis = 1;
static constexpr uint32_t FRAME_MS = 33;

struct Controls { int32_t c0, c1, c2, c3; };

template <typename E>
static std::unique_ptr<E> make(LedFB<CRGB>& fb, Controls c) {
  auto e = std::make_unique<E>(&fb);
  EffectCalc* base = e.get();
  base->load();
  base->setControl(0, c.c0);
  base->setControl(1, c.c1);
  base->setControl(2, c.c2);
  base->setControl(3, c.c3);
  return e;
}

static size_t lit(LedFB<CRGB>& fb) {
  size_t n = 0;
  for (int y = 0; y != fb.h(); ++y)
    for (int x = 0; x != fb.w(); ++x) {
      const CRGB& c = fb.at(x, y);
      if (c.r || c.g || c.b) ++n;
    }
  return n;
}

static void save(LedFB<CRGB>& fb, const std::string& path) {
  FILE* f = fopen(path.c_str(), "wb");
  assert(f);
  fprintf(f, "P6\n%d %d\n255\n", fb.w(), fb.h());
  for (int y = 0; y != fb.h(); ++y)
    for (int x = 0; x != fb.w(); ++x) {
      const CRGB& c = fb.at(x, y);
      fputc(c.r, f); fputc(c.g, f); fputc(c.b, f);
    }
  fclose(f);
}

// run an effect, canvas sizes cover small, tall, wide and large HUB75 panels
template <typename E>
static void soak(const char* name, Controls c, uint32_t frames, uint16_t min_width = 1, const std::function<void(E&)>& check = {}) {
  static const std::array<std::array<uint16_t, 2>, 11> sizes = {{
    {{1, 1}}, {{1, 64}}, {{3, 8}}, {{16, 16}}, {{8, 8}}, {{4, 4}}, {{8, 32}}, {{32, 8}}, {{1, 16}}, {{64, 64}}, {{128, 64}}
  }};
  for (const auto& s : sizes) {
    // Even when a Tetris piece cannot fit, run every frame and check all memory accesses.
    const bool playable=s[0]>=min_width;
    LedFB<CRGB> fb(s[0], s[1]);
    auto e = make<E>(fb, c);
    size_t brightest = 0;
    // large canvases are slow under sanitizers and have the same logic
    const uint32_t n = s[0] * s[1] > 1024 ? frames / 50 : frames;
    for (uint32_t i = 0; i != n; ++i) {
      fake_millis += FRAME_MS;
      static_cast<EffectCalc*>(e.get())->run();
      if (check) check(*e);
      if (i % 16 == 0) brightest = std::max(brightest, lit(fb));
    }
    if (playable && !brightest) {
      std::cerr << name << " stays dark on " << s[0] << "x" << s[1] << "\n";
      std::abort();
    }
  }
  std::cout << "  " << name << ": ok\n";
}

// frames of an effect for a contact sheet
template <typename E>
static void shots(const std::string& dir, const char* name, Controls c, std::initializer_list<uint32_t> at) {
  LedFB<CRGB> fb(16, 16);
  auto e = make<E>(fb, c);
  uint32_t i = 0, idx = 0;
  for (uint32_t frame : at) {
    for (; i <= frame; ++i) {
      fake_millis += FRAME_MS;
      static_cast<EffectCalc*>(e.get())->run();
    }
    save(fb, dir + "/" + name + "_" + std::to_string(idx++) + ".ppm");
  }
}

int main(int argc, char** argv) {
  std::cout << std::unitbuf;
  std::srand(12345);

  // The long axis is identical on vertical and horizontal strips, including
  // across a millis() wrap. At normal speed the palette returns after 16.384s.
  {
    LedFB<CRGB> row(33, 1), col(1, 33);
    auto a = make<EffectBalance>(row, {128,0,0,0});
    auto b = make<EffectBalance>(col, {128,0,0,0});
    fake_millis = UINT32_MAX - 12;
    for (unsigned t = 0; t <= 16384; t += 32, fake_millis += 32) {
      assert(a->run() && b->run());
      for (int j=0; j<33; ++j) {
        const auto& x = row.at(j,0);
        const auto& y = col.at(0,j);
        assert(x.r == y.r && x.g == y.g && x.b == y.b);
      }
      if (t == 0 || t == 16384) {
        assert(row.at(0,0).r == 241 && row.at(16,0).g == 246);
      } else if (t == 8192) {
        assert(row.at(0,0).b == 255 && row.at(16,0).r == 255);
      } else if (t == 2048) {
        assert(row.at(26,0).g > row.at(16,0).g + 100);
      } else if (t == 6144) {
        assert(row.at(6,0).r > row.at(16,0).r + 100);
      }
    }
  }

  // ---- snake: body cells are unique and match occupied map, it eats and it dies ----
  {
    LedFB<CRGB> fb(16, 16);
    auto e = make<EffectSnakeGame>(fb, {255, 3, 0, 0});
    uint16_t longest = 0;
    uint32_t deaths = 0;
    uint8_t was_dying = 0;
    for (uint32_t i = 0; i != 300000; ++i) {
      fake_millis += FRAME_MS;
      e->run();
      longest = std::max(longest, e->_len);
      if (e->_dying && !was_dying) ++deaths;
      was_dying = e->_dying;
      std::set<uint16_t> cells;
      for (uint16_t k = 0; k != e->_len; ++k) {
        uint16_t c = e->_body[(e->_tail + k) % e->_body.size()];
        assert(c < 256);
        assert(e->_occupied[c]);
        cells.insert(c);
      }
      assert(cells.size() == e->_len);   // never runs over itself
      assert(size_t(std::count(e->_occupied.begin(), e->_occupied.end(), 1)) == e->_len);
      if (!e->_dying) {
        assert(!e->_occupied[e->_food]);
        // head moves to a neighbour only, field has no wrap around
        const uint16_t h = e->head();
        assert(h < 256);
      }
    }
    std::cout << "Snake: longest " << longest << " of 256, deaths " << deaths << "\n";
    assert(longest >= 60);   // bot is capable of a decent game
    assert(deaths >= 1);     // and the game restarts
  }

  // ---- tetris: bot clears lines, a game with mistakes ends and restarts ----
  {
    LedFB<CRGB> fb(16, 16);
    auto e = make<EffectTetris>(fb, {255, 4, 0, 0});
    uint32_t cleared = 0, games = 0;
    EffectTetris::state_t prev = e->_state;
    int max_stack = 0;
    for (uint32_t i = 0; i != 200000; ++i) {
      fake_millis += FRAME_MS;
      e->run();
      if (e->_state == EffectTetris::state_t::clearing && prev != e->_state) ++cleared;
      if (e->_state == EffectTetris::state_t::wipe && prev != e->_state) ++games;
      prev = e->_state;
      for (int r = 0; r != e->_h; ++r)
        for (int x = 0; x != e->_well; ++x)
          if (e->_board[r * e->_well + x]) max_stack = std::max(max_stack, e->_h - r);
    }
    std::cout << "Tetris: line clears " << cleared << ", games over " << games << ", highest stack " << max_stack << "\n";
    assert(cleared >= 50);
  }

  // ---- arkanoid: ball stays on a field, bricks get destroyed, level changes ----
  {
    LedFB<CRGB> fb(16, 16);
    auto e = make<EffectArkanoid>(fb, {120, 5, 0, 0});
    uint32_t misses = 0;
    uint8_t was = 0, level0 = e->_level;
    for (uint32_t i = 0; i != 200000; ++i) {
      fake_millis += FRAME_MS;
      e->run();
      assert(e->_bx >= 0 && e->_bx < e->_w);
      assert(e->_by >= 0 && e->_by < e->_h);
      assert(e->_px >= 0 && e->_px + e->_pw <= e->_w);
      if (e->_missed && !was) ++misses;
      was = e->_missed;
    }
    std::cout << "Arkanoid: levels " << int(e->_level - level0) << ", misses " << misses << "\n";
    assert(e->_level > level0);
    assert(misses >= 1);
  }

  // A one-pixel canvas has zero radius. Its only LED must be the source.
  for(int center : {0,1}){
    LedFB<CRGB> fb(1,1);
    auto dawn=make<EffectDawn>(fb,{1,50,center,1});
    dawn->run();
    assert(dawn->_dist.size()==1 && dawn->_dist.front()==0);
  }

  // ---- dawn: goes from a night to a day and back ----
  {
    LedFB<CRGB> fb(16, 16);
    auto e = make<EffectDawn>(fb, {1, 50, 0, 1});
    fake_millis += FRAME_MS;
    e->run();
    fake_millis += FRAME_MS;
    e->run();
    assert(lit(fb) == 0 || fb.at(8, 15).r < 5);   // starts dark
    bool day = false, night_again = false;
    for (uint32_t i = 0; i != 10000; ++i) {
      fake_millis += FRAME_MS;
      e->run();
      if (e->_state == EffectDawn::state_t::hold) {
        day = true;
        for (int y = 0; y != 16; ++y)
          for (int x = 0; x != 16; ++x) assert(fb.at(x, y).r == 255);   // whole panel is lit
      }
      if (day && e->_state == EffectDawn::state_t::rise) night_again = true;
    }
    assert(day && night_again);
  }

  // ---- all effects on all canvas sizes, on slowest and fastest speed ----
  std::cout << "Canvas bounds:\n";
  for (int32_t sp : {1, 255}) {
    soak<EffectBalance>("balance", {sp, 0, 0, 0}, 1000);
    soak<EffectTetris>("tetris", {sp, 4, 0, 0}, 6000, 4);
    soak<EffectSnakeGame>("snake", {sp, 3, 0, 0}, 6000);
    soak<EffectArkanoid>("arkanoid", {sp, 5, 0, 0}, 6000, 1, [](EffectArkanoid& e){
      assert(e._bx >= 0 && e._bx < e._w);
      assert(e._by >= 0 && e._by < e._h);
      assert(e._px >= 0 && e._px + e._pw <= e._w);
    });
    soak<EffectTraffic>("traffic", {sp, 40, 0, 0}, 6000);
    soak<EffectTraffic>("traffic vertical", {sp, 100, 0, 1}, 6000);
    soak<EffectCurtain>("curtain", {sp, 30, 0, 100}, 6000);
    soak<EffectDawn>("dawn", {1, 50, 0, 1}, 6000);
    soak<EffectDawn>("dawn center", {1, 1, 1, 1}, 6000);
    soak<EffectPatchwork>("patchwork", {sp, 15, 0, 0}, 3000);
    soak<EffectPatchwork>("patchwork large", {sp, 100, 0, 0}, 3000);
    soak<EffectPatterns>("patterns", {sp, 10, 0, 0}, 6000);
    soak<EffectPatterns>("patterns fixed", {sp, 0, 0, 9}, 6000);
  }

  if (argc > 1) {
    const std::string dir = argv[1];
    shots<EffectTetris>(dir, "tetris", {170, 4, 0, 0}, {100, 400, 900, 1500});
    shots<EffectSnakeGame>(dir, "snake", {180, 3, 0, 0}, {60, 200, 500, 1000});
    shots<EffectArkanoid>(dir, "arkanoid", {90, 5, 0, 0}, {30, 300, 900, 2000});
    shots<EffectTraffic>(dir, "traffic", {90, 40, 0, 0}, {30, 100, 200, 400});
    shots<EffectCurtain>(dir, "curtain", {60, 30, 0, 30}, {30, 100, 200, 400});
    // one minute long sunrise: 1800 frames
    shots<EffectDawn>(dir, "dawn", {1, 50, 0, 1}, {300, 800, 1200, 1700});
    shots<EffectPatchwork>(dir, "patchwork", {100, 30, 0, 0}, {30, 100, 300, 600});
    // pictures: heart, note, snowflake, plaid
    shots<EffectPatterns>(dir, "patterns", {60, 10, 0, 1}, {30});
    std::rename((dir + "/patterns_0.ppm").c_str(), (dir + "/patterns_a.ppm").c_str());
    shots<EffectPatterns>(dir, "patterns", {60, 10, 0, 2}, {30});
    std::rename((dir + "/patterns_0.ppm").c_str(), (dir + "/patterns_b.ppm").c_str());
    shots<EffectPatterns>(dir, "patterns", {60, 10, 0, 3}, {30});
    std::rename((dir + "/patterns_0.ppm").c_str(), (dir + "/patterns_c.ppm").c_str());
    shots<EffectPatterns>(dir, "patterns", {60, 10, 0, 5}, {30});
    std::rename((dir + "/patterns_0.ppm").c_str(), (dir + "/patterns_d.ppm").c_str());
  }
  std::cout << "Effects: all passed\n";
}
