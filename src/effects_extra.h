/*
    This file is part of FireLamp_JeeUI.

    FireLamp_JeeUI is free software: you can redistribute it and/or modify
    it under the terms of the GNU General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    FireLamp_JeeUI is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU General Public License for more details.

    You should have received a copy of the GNU General Public License
    along with FireLamp_JeeUI.  If not, see <https://www.gnu.org/licenses/>.
*/

#pragma once
#include "effectworker.h"
#include <vector>

/**
 * @brief a base for effects that are drawn on a grid of cells
 * large panels get a coarser grid, cell size is picked so that the field stays about 16 cells on a shorter side
 */
class EffectGridBase : public EffectCalc {
protected:
  uint16_t _cell, _w, _h;     // cell size in pixels, field size in cells
  uint16_t _ox, _oy;          // field offset on canvas, it is centered if canvas is not a multiple of a cell
  uint32_t _last_tick{0};

  // tick interval from speed control, ms
  uint32_t tickInterval(uint32_t slowest, uint32_t fastest) const;
  // returns true when next tick of game logic is due
  bool tick(uint32_t interval);
  void plot(int x, int y, CRGB c);

public:
  EffectGridBase(LedFB<CRGB> *framebuffer);
  void load() override { palettesload(); }
};

/**
 * @brief Tetris that plays itself, the bot picks a placement for each piece by rating resulting stack
 * controls: speed, 1 - chance of a random move, %, 2 - palette
 */
class EffectTetris : public EffectGridBase {
  enum class state_t { fall, clearing, wipe };

  state_t _state{state_t::fall};
  uint16_t _well;                     // well width in cells
  std::vector<uint8_t> _board;        // color index + 1, 0 - empty cell
  std::vector<bool> _full;            // rows being cleared
  uint8_t _type{0};
  int _x{0}, _y{0}, _rot{0}, _tx{0}, _trot{0};
  uint8_t _anim{0};
  bool _fall_skip{false};

  uint8_t& cell(int x, int y){ return _board[y * _well + x]; }
  bool fits(uint8_t type, int rot, int x, int y) const;
  float rate(uint8_t type, int rot, int x) const;
  void spawn();
  void lock();
  void step();
  void draw();

public:
  EffectTetris(LedFB<CRGB> *framebuffer);
  bool run() override;
};

/**
 * @brief Snake that plays itself, it goes for the food only if there is enough room left after that
 * controls: speed, 1 - start length, 2 - palette
 */
class EffectSnakeGame : public EffectGridBase {
  std::vector<uint16_t> _body;        // ring buffer of body cells
  std::vector<uint8_t> _occupied;
  std::vector<uint16_t> _dist, _queue;
  uint16_t _tail{0}, _len{0}, _food{0};
  uint32_t _idle{0};                  // moves since last meal
  uint8_t _dying{0};

  uint16_t head() const { return _body[(_tail + _len - 1) % _body.size()]; }
  // call a function for each of cell's neighbours
  template <typename F> void neighbours(uint16_t c, F f) const;
  // fill _dist with distances from a cell through free cells, returns number of reached cells
  uint32_t flood(uint16_t from);
  void restart();
  void placeFood();
  void step();

public:
  EffectSnakeGame(LedFB<CRGB> *framebuffer);
  bool run() override;
};

/**
 * @brief Arkanoid that plays itself
 * controls: speed, 1 - chance to miss a ball, %, 2 - palette
 */
class EffectArkanoid : public EffectGridBase {
  std::vector<uint8_t> _bricks;       // brick hit points, 0 - no brick
  uint16_t _brick_w, _cols, _rows, _top;
  float _px, _bx, _by, _vx, _vy;      // paddle position, ball position, ball direction
  float _aim{0};                      // what part of a paddle should meet the ball
  uint16_t _pw;                       // paddle width
  uint32_t _ts{0};
  uint8_t _level{0}, _missed{0};

  void newLevel();
  void serve();
  float velocity() const;
  bool hitBrick(float x, float y);
  void bounceOffPaddle();
  void move(float dist);

public:
  EffectArkanoid(LedFB<CRGB> *framebuffer);
  bool run() override;
};

/**
 * @brief lanes of colored cars moving in opposite directions
 * controls: speed, 1 - density, %, 2 - palette, 3 - vertical lanes
 */
class EffectTraffic : public EffectGridBase {
  struct Car { float pos; uint8_t len; uint8_t color; };
  struct Lane { std::vector<Car> cars; float velocity; };

  std::vector<Lane> _lanes;
  uint16_t _spacing{1};
  bool _vertical{false}, _rebuild{true};
  int32_t _density{0};
  uint32_t _ts{0};

  void build();
  void setControl(size_t idx, int32_t value) override;

public:
  EffectTraffic(LedFB<CRGB> *framebuffer) : EffectGridBase(framebuffer) {}
  bool run() override;
};

/**
 * @brief a garland curtain on a window: strands of lights with slowly moving folds and running drops of light
 * controls: speed, 1 - number of folds, 2 - palette, 3 - drops frequency, %
 */
class EffectCurtain : public EffectCalc {
  std::vector<float> _drops;          // position of a drop for each strand, negative - no drop
  float _t{0}, _t2{0};                // phases of cloth waves
  uint32_t _ts{0};
  int32_t _drop_rate{30};

  void setControl(size_t idx, int32_t value) override;

public:
  EffectCurtain(LedFB<CRGB> *framebuffer) : EffectCalc(framebuffer), _drops(fb->w(), -1.0f) {}
  void load() override { palettesload(); }
  bool run() override;
};

/**
 * @brief sunrise, the whole panel slowly goes from a night to a warm white light
 * controls: speed - duration in minutes, 1 - sun size, 2 - sun at the center of a panel, 3 - repeat
 */
class EffectDawn : public EffectCalc {
  enum class state_t { rise, hold, dusk };

  std::vector<uint8_t> _dist;         // distance from the sun for each pixel, 0-255
  state_t _state{state_t::rise};
  float _progress{0};                 // 0 - night, 1 - day
  uint32_t _ts{0}, _hold{0};
  bool _center{false}, _repeat{true}, _rebuild{true};

  void build();
  void setControl(size_t idx, int32_t value) override;

public:
  EffectDawn(LedFB<CRGB> *framebuffer) : EffectCalc(framebuffer) {}
  bool run() override;
};

/**
 * @brief patchwork quilt: square patches that smoothly change color one by one
 * controls: speed, 1 - patch size, 2 - palette
 */
class EffectPatchwork : public EffectCalc {
  struct Patch { uint8_t from, to, mix; };

  std::vector<Patch> _patches;
  uint16_t _size{0}, _cols{0}, _rows{0};
  uint32_t _ts{0}, _last_change{0};

  void build(uint16_t size);

public:
  EffectPatchwork(LedFB<CRGB> *framebuffer) : EffectCalc(framebuffer) {}
  void load() override { palettesload(); }
  bool run() override;
};

/**
 * @brief scrolling wallpaper from small repeated pictures: hearts, notes, snowflakes, etc...
 * controls: speed, 1 - background brightness, 2 - palette, 3 - picture, 0 - change them automatically
 */
class EffectPatterns : public EffectGridBase {
  int32_t _choice{0};
  uint8_t _pattern{0}, _shift{0};
  float _scroll{0};
  uint32_t _ts{0}, _changed{0};

  void setControl(size_t idx, int32_t value) override;

public:
  EffectPatterns(LedFB<CRGB> *framebuffer) : EffectGridBase(framebuffer) {}
  bool run() override;
};

// A strip, a portrait panel and a landscape panel use the same animation.
class EffectBalance : public EffectCalc {
  uint32_t _ts{0}, _phase{0};

public:
  explicit EffectBalance(LedFB<CRGB> *framebuffer) : EffectCalc(framebuffer) { speed = 128; }
  bool run() override;
};
