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

#include "effects_extra.h"
#include "../firmware/mini8266/src/balance.hpp"
#include <algorithm>
#include <array>
#include <cmath>

#define GRID_MIN_CELLS    16      // cells on a shorter side of a large panel
#define GRID_MAX_CELLS    64      // field size limit, game state is allocated per cell
#define MAX_FRAME_TIME    100     // ms, limits simulation step after a pause

// time since previous frame, ms
static uint32_t frame_time(uint32_t &ts){
  uint32_t now = millis();
  uint32_t dt = ts ? std::min<uint32_t>(now - ts, MAX_FRAME_TIME) : 0;
  ts = now;
  return dt;
}

// angle for sin8() from a float value, it wraps around
static uint8_t phase(float v){
  return static_cast<int32_t>(v);
}

static float mapf(int32_t v, int32_t vmin, int32_t vmax, float from, float to){
  return from + (std::clamp(v, vmin, vmax) - vmin) * (to - from) / (vmax - vmin);
}

// ---- EffectGridBase ----

EffectGridBase::EffectGridBase(LedFB<CRGB> *framebuffer) : EffectCalc(framebuffer) {
  _cell = std::max<uint16_t>(1, std::min(fb->w(), fb->h()) / GRID_MIN_CELLS);
  _w = std::min<uint16_t>(fb->w() / _cell, GRID_MAX_CELLS);
  _h = std::min<uint16_t>(fb->h() / _cell, GRID_MAX_CELLS);
  _ox = (fb->w() - _w * _cell) / 2;
  _oy = (fb->h() - _h * _cell) / 2;
}

uint32_t EffectGridBase::tickInterval(uint32_t slowest, uint32_t fastest) const {
  return mapf(speed, 1, 255, slowest, fastest);
}

bool EffectGridBase::tick(uint32_t interval){
  uint32_t now = millis();
  if (now - _last_tick < interval) return false;
  _last_tick = now;
  return true;
}

void EffectGridBase::plot(int x, int y, CRGB c){
  for (int dy = 0; dy != _cell; ++dy)
    for (int dx = 0; dx != _cell; ++dx)
      fb->at(_ox + x * _cell + dx, _oy + y * _cell + dy) = c;
}

// ---- EffectTetris ----

#define TETRIS_MAX_WELL   20
#define TETRIS_SPAWN_Y    -2

// each rotation is a 4x4 bitmap, the highest bit is a top left corner
static constexpr uint16_t tetris_shapes[7][4] = {
  { 0x0F00, 0x2222, 0x00F0, 0x4444 },   // I
  { 0x44C0, 0x8E00, 0x6440, 0x0E20 },   // J
  { 0x4460, 0x0E80, 0xC440, 0x2E00 },   // L
  { 0xCC00, 0xCC00, 0xCC00, 0xCC00 },   // O
  { 0x06C0, 0x8C40, 0x6C00, 0x4620 },   // S
  { 0x0E40, 0x4C40, 0x4E00, 0x4640 },   // T
  { 0x0C60, 0x4C80, 0xC600, 0x2640 }    // Z
};

// call a function for each block of a piece
template <typename F>
static void for_blocks(uint8_t type, int rot, F f){
  const uint16_t shape = tetris_shapes[type][rot];
  for (int i = 0; i != 16; ++i)
    if (shape & (0x8000 >> i))
      f(i % 4, i / 4);
}

EffectTetris::EffectTetris(LedFB<CRGB> *framebuffer) : EffectGridBase(framebuffer) {
  _well = std::min<uint16_t>(_w, TETRIS_MAX_WELL);
  _board.assign(_well * _h, 0);
  _full.assign(_h, false);
  spawn();
}

bool EffectTetris::fits(uint8_t type, int rot, int x, int y) const {
  bool ok = true;
  for_blocks(type, rot, [&](int bx, int by){
    int cx = x + bx, cy = y + by;
    if (cx < 0 || cx >= _well || cy >= _h || (cy >= 0 && _board[cy * _well + cx]))
      ok = false;
  });
  return ok;
}

// rate a stack that would be left after dropping a piece, the higher the better
float EffectTetris::rate(uint8_t type, int rot, int x) const {
  int y = TETRIS_SPAWN_Y;
  while (fits(type, rot, x, y + 1)) ++y;

  std::vector<uint8_t> b(_board);
  bool overflow = false;
  for_blocks(type, rot, [&](int bx, int by){
    if (y + by < 0) overflow = true;
    else b[(y + by) * _well + x + bx] = 1;
  });
  if (overflow) return -1e6f;

  // complete rows disappear, so they are not counted as a stack
  int lines = 0, holes = 0, total = 0, bumps = 0, prev = -1;
  std::vector<bool> complete(_h);
  for (int r = 0; r != _h; ++r){
    complete[r] = true;
    for (int c = 0; c != _well; ++c)
      if (!b[r * _well + c]){ complete[r] = false; break; }
    lines += complete[r];
  }
  for (int c = 0; c != _well; ++c){
    int height = 0;
    for (int r = _h - 1, level = 1; r >= 0; --r){
      if (complete[r]) continue;
      if (b[r * _well + c]) height = level;
      ++level;
    }
    int filled = 0;
    for (int r = 0; r != _h; ++r)
      if (!complete[r] && b[r * _well + c]) ++filled;
    holes += height - filled;
    total += height;
    if (prev >= 0) bumps += std::abs(height - prev);
    prev = height;
  }
  return 0.76f * lines - 0.51f * total - 1.5f * holes - 0.18f * bumps;
}

void EffectTetris::spawn(){
  _type = random8(7);
  _rot = 0;
  _x = (_well - 4) / 2;
  _y = TETRIS_SPAWN_Y;
  _fall_skip = false;

  if (!fits(_type, _rot, _x, _y)){
    _state = state_t::wipe;
    _anim = 0;
    return;
  }
  _state = state_t::fall;

  // bot's move
  float best = -1e9f;
  _tx = _x;
  _trot = 0;
  for (int r = 0; r != 4; ++r){
    for (int x = -2; x < _well; ++x){
      if (!fits(_type, r, x, TETRIS_SPAWN_Y)) continue;
      float v = rate(_type, r, x);
      if (v > best){
        best = v;
        _tx = x;
        _trot = r;
      }
    }
  }
  // a bot that makes mistakes can lose, otherwise a game would never end
  if (random8(100) < std::clamp<int32_t>(scale, 0, 100)){
    _trot = random8(4);
    _tx = _x + random8(_well) - _well / 2;
  }
}

void EffectTetris::lock(){
  bool overflow = false;
  for_blocks(_type, _rot, [&](int bx, int by){
    if (_y + by < 0) overflow = true;
    else cell(_x + bx, _y + by) = _type * 36 + 1;
  });
  if (overflow){
    _state = state_t::wipe;
    _anim = 0;
    return;
  }

  bool any = false;
  for (int r = 0; r != _h; ++r){
    bool full = true;
    for (int c = 0; c != _well; ++c)
      if (!cell(c, r)){ full = false; break; }
    _full[r] = full;
    any |= full;
  }
  if (any){
    _state = state_t::clearing;
    _anim = 0;
  } else
    spawn();
}

void EffectTetris::step(){
  switch (_state){
    case state_t::fall : {
      bool moving = false;
      if (_rot != _trot){
        moving = true;
        int r = (_rot + 1) % 4;
        if (fits(_type, r, _x, _y)) _rot = r;
        else _trot = _rot;
      }
      // sideways moves are faster then falling, otherwise a piece would not make it to a far column
      for (int i = 0; i != 2 && _x != _tx; ++i){
        moving = true;
        int nx = _x + (_tx > _x ? 1 : -1);
        if (fits(_type, _rot, nx, _y)) _x = nx;
        else _tx = _x;
      }
      if (moving && (_fall_skip = !_fall_skip)) return;
      if (fits(_type, _rot, _x, _y + 1)) ++_y;
      else lock();
      break;
    }
    case state_t::clearing :
      if (++_anim != 6) return;
      for (int r = 0; r != _h; ++r){
        if (!_full[r]) continue;
        std::copy_backward(_board.begin(), _board.begin() + r * _well, _board.begin() + (r + 1) * _well);
        std::fill(_board.begin(), _board.begin() + _well, 0);
        _full[r] = false;
      }
      spawn();
      break;
    case state_t::wipe :
      if (_anim == _h){
        std::fill(_board.begin(), _board.end(), 0);
        spawn();
        return;
      }
      std::fill_n(_board.begin() + _anim * _well, _well, 0);
      ++_anim;
      break;
  }
}

void EffectTetris::draw(){
  fb->clear();
  const int left = (_w - _well) / 2;
  // walls of a well on a wide panel
  if (_w > _well + 1){
    for (int y = 0; y != _h; ++y){
      plot(left - 1, y, CRGB(24, 24, 32));
      plot(left + _well, y, CRGB(24, 24, 32));
    }
  }
  for (int y = 0; y != _h; ++y){
    // rows being cleared are blinking
    if (_state == state_t::clearing && _full[y]){
      if (!(_anim & 1))
        for (int x = 0; x != _well; ++x) plot(left + x, y, CRGB(255, 255, 255));
      continue;
    }
    for (int x = 0; x != _well; ++x){
      uint8_t v = _board[y * _well + x];
      if (v) plot(left + x, y, ColorFromPalette(*curPalette, v - 1));
    }
  }
  if (_state == state_t::fall){
    CRGB c = ColorFromPalette(*curPalette, _type * 36);
    for_blocks(_type, _rot, [&](int bx, int by){
      if (_y + by >= 0) plot(left + _x + bx, _y + by, c);
    });
  }
}

bool EffectTetris::run(){
  if (tick(tickInterval(400, 30))) step();
  draw();
  return true;
}

// ---- EffectSnakeGame ----

#define SNAKE_FAR         0xffff
#define SNAKE_DIE_TICKS   8

EffectSnakeGame::EffectSnakeGame(LedFB<CRGB> *framebuffer) : EffectGridBase(framebuffer) {
  const size_t cells = _w * _h;
  _body.resize(cells);
  _occupied.resize(cells);
  _dist.resize(cells);
  _queue.resize(cells);
}

template <typename F>
void EffectSnakeGame::neighbours(uint16_t c, F f) const {
  const int x = c % _w, y = c / _w;
  if (x) f(c - 1);
  if (x != _w - 1) f(c + 1);
  if (y) f(c - _w);
  if (y != _h - 1) f(c + _w);
}

uint32_t EffectSnakeGame::flood(uint16_t from){
  std::fill(_dist.begin(), _dist.end(), SNAKE_FAR);
  size_t head = 0, tail = 0;
  _dist[from] = 0;
  _queue[tail++] = from;
  while (head != tail){
    const uint16_t c = _queue[head++];
    neighbours(c, [&](uint16_t n){
      if (!_occupied[n] && _dist[n] == SNAKE_FAR){
        _dist[n] = _dist[c] + 1;
        _queue[tail++] = n;
      }
    });
  }
  return tail;
}

void EffectSnakeGame::restart(){
  std::fill(_occupied.begin(), _occupied.end(), 0);
  const uint16_t start = std::clamp<int32_t>(scale, 1, _w / 2 + 1);
  const uint16_t y = _h / 2;
  _tail = 0;
  _len = 0;
  for (uint16_t i = 0; i != start; ++i){
    uint16_t c = y * _w + i;
    _body[_len++] = c;
    _occupied[c] = 1;
  }
  _dying = 0;
  _idle = 0;
  placeFood();
}

void EffectSnakeGame::placeFood(){
  const size_t cells = _occupied.size();
  size_t c = random16(cells);
  for (size_t i = 0; i != cells; ++i, c = (c + 1) % cells){
    if (!_occupied[c]){
      _food = c;
      return;
    }
  }
  // no room left, the board is complete
  _dying = SNAKE_DIE_TICKS;
}

void EffectSnakeGame::step(){
  const uint16_t tail_cell = _body[_tail];
  const uint16_t from = head();
  // tail goes away on this move unless the snake is eating
  _occupied[tail_cell] = 0;

  flood(_food);
  std::array<uint16_t, 4> dist;
  size_t count = 0;
  std::array<uint16_t, 4> options;
  neighbours(from, [&](uint16_t n){
    if (!_occupied[n]){
      options[count] = n;
      dist[count++] = _dist[n];
    }
  });

  // a move to the food must leave enough room to survive, otherwise go where there is more room
  int pick = -1, pick_room = -1, pick_dist = SNAKE_FAR;
  bool pick_safe = false;
  for (size_t i = 0; i != count; ++i){
    _occupied[options[i]] = 1;
    uint32_t room = 0;
    neighbours(options[i], [&](uint16_t n){
      if (!_occupied[n]) room = std::max(room, flood(n));
    });
    _occupied[options[i]] = 0;

    bool safe = dist[i] != SNAKE_FAR && (room >= _len || options[i] == _food);
    if (safe ? (!pick_safe || dist[i] < pick_dist) : (!pick_safe && static_cast<int>(room) > pick_room)){
      pick = i;
      pick_room = room;
      pick_dist = dist[i];
      pick_safe = safe;
    }
  }

  // a snake that can't reach the food would be running in circles forever
  if (pick < 0 || ++_idle > _occupied.size() * 2u){
    _occupied[tail_cell] = 1;
    _dying = SNAKE_DIE_TICKS;
    return;
  }

  const uint16_t next = options[pick];
  if (next == _food){
    _occupied[tail_cell] = 1;
    _idle = 0;
    ++_len;
  } else
    _tail = (_tail + 1) % _body.size();
  _body[(_tail + _len - 1) % _body.size()] = next;
  _occupied[next] = 1;
  if (next == _food) placeFood();
}

bool EffectSnakeGame::run(){
  // start length comes from controls, those are not set yet in constructor
  if (!_len) restart();
  if (tick(tickInterval(300, 25))){
    if (_dying){
      if (!--_dying) restart();
    } else
      step();
  }

  fb->clear();
  if (!_dying || (_dying & 1)){
    for (uint16_t i = 0; i != _len; ++i){
      uint16_t c = _body[(_tail + i) % _body.size()];
      // brightness grows towards the head
      uint8_t bri = 90 + 165 * (i + 1) / _len;
      plot(c % _w, c / _w, _dying ? CRGB(bri, 0, 0) : ColorFromPalette(*curPalette, i * 255 / _len, bri));
    }
    uint16_t h = head();
    if (!_dying) plot(h % _w, h / _w, CRGB(255, 255, 255));
  }
  if (!_dying){
    // food is pulsing
    uint8_t v = 128 + sin8(millis() >> 2) / 2;
    plot(_food % _w, _food / _w, CRGB(v, 0, 0));
  }
  return true;
}

// ---- EffectArkanoid ----

#define ARK_MISS_TICKS    30

EffectArkanoid::EffectArkanoid(LedFB<CRGB> *framebuffer) : EffectGridBase(framebuffer) {
  _brick_w = _w >= 8 ? 2 : 1;
  _cols = _w / _brick_w;
  _top = _h >= 8 ? 1 : 0;
  _rows = std::clamp<uint16_t>(_h / 3, 1, 8);
  _pw = std::min<uint16_t>(_w, std::max<uint16_t>(3, _w / 4));
  _bricks.resize(_cols * _rows);
  newLevel();
}

void EffectArkanoid::newLevel(){
  ++_level;
  // upper rows take two hits on higher levels
  for (uint16_t r = 0; r != _rows; ++r)
    for (uint16_t c = 0; c != _cols; ++c)
      _bricks[r * _cols + c] = (_level > 1 && r < _rows / 3) ? 2 : 1;
  serve();
}

void EffectArkanoid::serve(){
  _px = (_w - _pw) / 2.0f;
  _bx = _w / 2.0f;
  _by = std::max(0.0f, _h - 2.0f);
  float angle = mapf(random8(), 0, 255, -0.6f, 0.6f);
  _vx = sinf(angle);
  _vy = -cosf(angle);
  _aim = 0;
}

float EffectArkanoid::velocity() const {
  return mapf(speed, 1, 255, 3.0f, 40.0f);
}

bool EffectArkanoid::hitBrick(float x, float y){
  if (y < _top) return false;
  int col = static_cast<int>(x) / _brick_w, row = static_cast<int>(y) - _top;
  if (col < 0 || col >= _cols || row < 0 || row >= _rows) return false;
  uint8_t &b = _bricks[row * _cols + col];
  if (!b) return false;
  --b;
  return true;
}

void EffectArkanoid::bounceOffPaddle(){
  // the farther from paddle's center, the sharper is the angle, a shot must not go straight up to avoid repeating itself
  float offset = std::clamp((_bx - (_px + _pw / 2.0f)) / (_pw / 2.0f), -1.0f, 1.0f);
  float angle = offset * 1.0f;
  if (fabsf(angle) < 0.2f) angle = random8(2) ? 0.2f : -0.2f;
  _vx = sinf(angle);
  _vy = -cosf(angle);
  _by = std::max(0.0f, _h - 1.01f);
  // pick next hit point, sometimes it is too far off and the ball would be missed
  _aim = mapf(random8(), 0, 255, -0.8f, 0.8f);
  if (random8(100) < std::clamp<int32_t>(scale, 0, 100))
    _aim = random8(2) ? 2.5f : -2.5f;
}

void EffectArkanoid::move(float dist){
  // horizontal
  float nx = _bx + _vx * dist;
  if (nx < 0 || nx >= _w){
    _vx = -_vx;
    nx = std::clamp(nx, 0.0f, _w - 0.01f);
  } else if (hitBrick(nx, _by)){
    _vx = -_vx;
    nx = _bx;
  }
  _bx = nx;

  // vertical
  float ny = _by + _vy * dist;
  if (ny < 0){
    _vy = -_vy;
    ny = 0;
  } else if (hitBrick(_bx, ny)){
    _vy = -_vy;
    ny = _by;
  } else if (_vy > 0 && ny >= _h - 1){
    if (_bx >= _px - 0.5f && _bx < _px + _pw + 0.5f){
      bounceOffPaddle();
      return;
    }
    if (ny >= _h){
      _missed = ARK_MISS_TICKS;
      return;
    }
  }
  _by = ny;
}

bool EffectArkanoid::run(){
  const float dt = frame_time(_ts) / 1000.0f;
  if (_missed){
    if (!--_missed) serve();
  } else {
    const float v = velocity();
    // moves are small enough to not jump over a brick
    float left = v * dt;
    while (left > 0 && !_missed){
      float d = std::min(left, 0.5f);
      move(d);
      left -= d;
    }

    // paddle follows the ball
    float target = _bx - _pw / 2.0f - _aim * _pw / 2.0f;
    float limit = v * 1.2f * dt;
    _px += std::clamp(target - _px, -limit, limit);
    _px = std::clamp<float>(_px, 0, _w - _pw);

    if (std::all_of(_bricks.cbegin(), _bricks.cend(), [](uint8_t b){ return !b; }))
      newLevel();
  }

  fb->clear();
  for (uint16_t r = 0; r != _rows; ++r){
    for (uint16_t c = 0; c != _cols; ++c){
      uint8_t b = _bricks[r * _cols + c];
      if (!b) continue;
      CRGB color = ColorFromPalette(*curPalette, _level * 40 + r * 255 / _rows, b > 1 ? 255 : 170);
      for (uint16_t i = 0; i != _brick_w; ++i)
        // a gap between bricks makes them distinguishable
        plot(c * _brick_w + i, r + _top, (i == _brick_w - 1 && _brick_w > 1) ? color.nscale8(100) : color);
    }
  }
  const CRGB paddle = _missed ? CRGB(255, 0, 0) : CRGB(200, 200, 255);
  for (uint16_t i = 0; i != _pw; ++i)
    plot(std::min<int>(_px + 0.5f + i, _w - 1), _h - 1, paddle);
  if (!_missed)
    plot(std::min<int>(_bx, _w - 1), std::clamp<int>(_by, 0, _h - 1), CRGB(255, 255, 255));
  return true;
}

// ---- EffectTraffic ----

void EffectTraffic::setControl(size_t idx, int32_t value){
  switch (idx){
    case 3:
      _vertical = value;
      _rebuild = true;
      break;
    default:
      EffectCalc::setControl(idx, value);
      if (idx == 1) _rebuild = true;
  }
}

void EffectTraffic::build(){
  _rebuild = false;
  const uint16_t across = _vertical ? _w : _h, along = _vertical ? _h : _w;
  _spacing = across >= 8 ? 2 : 1;
  _density = std::clamp<int32_t>(scale, 5, 100);
  _lanes.clear();
  _lanes.resize((across + _spacing - 1) / _spacing);
  for (size_t l = 0; l != _lanes.size(); ++l){
    Lane &lane = _lanes[l];
    float v = mapf(random8(), 0, 255, 0.5f, 1.3f);
    // neighbour lanes go in opposite directions
    lane.velocity = (l & 1) ? -v : v;
    float pos = -static_cast<float>(random8(along / 2 + 1));
    while (pos < along){
      Car car{pos, static_cast<uint8_t>(2 + random8(4)), random8()};
      lane.cars.push_back(car);
      pos += car.len + car.len * (100 - _density) / _density + 1 + random8(3);
    }
  }
}

bool EffectTraffic::run(){
  if (_rebuild) build();
  const float dt = frame_time(_ts) / 1000.0f;
  const float v = mapf(speed, 1, 255, 1.0f, 30.0f);
  const int along = _vertical ? _h : _w;

  fb->clear();
  for (size_t l = 0; l != _lanes.size(); ++l){
    Lane &lane = _lanes[l];
    float span = 0;
    for (const auto &c : lane.cars) span = std::max(span, c.pos + c.len);
    float first = span;
    for (const auto &c : lane.cars) first = std::min(first, c.pos);

    for (auto &c : lane.cars){
      c.pos += lane.velocity * v * dt;
      // a car that left the road comes back after the last one in a lane
      if (lane.velocity > 0 && c.pos >= along){
        c.len = 2 + random8(4);
        c.color = random8();
        c.pos = std::min(first, 0.0f) - c.len - c.len * (100 - _density) / _density - 1 - random8(3);
        first = c.pos;
      } else if (lane.velocity < 0 && c.pos + c.len <= 0){
        c.len = 2 + random8(4);
        c.color = random8();
        c.pos = std::max<float>(span, along) + c.len * (100 - _density) / _density + 1 + random8(3);
        span = c.pos + c.len;
      }

      const int start = lroundf(c.pos);
      for (int i = 0; i != c.len; ++i){
        int p = start + i;
        if (p < 0 || p >= along) continue;
        // car's front is the brightest
        int from_front = lane.velocity > 0 ? c.len - 1 - i : i;
        CRGB color = ColorFromPalette(*curPalette, c.color, 255 - from_front * 180 / c.len);
        if (_vertical) plot(l * _spacing, p, color);
        else plot(p, l * _spacing, color);
      }
    }
  }
  return true;
}

// ---- EffectCurtain ----

void EffectCurtain::setControl(size_t idx, int32_t value){
  if (idx == 3)
    _drop_rate = value;
  else
    EffectCalc::setControl(idx, value);
}

bool EffectCurtain::run(){
  const float dt = frame_time(_ts) / 1000.0f;
  // phases are wrapped to not lose float precision over time
  const float step = dt * mapf(speed, 1, 255, 2.0f, 120.0f);
  _t = fmodf(_t + step, 256.0f);
  _t2 = fmodf(_t2 + step * 0.7f, 256.0f);
  const uint8_t t = _t;
  const uint16_t w = fb->w(), h = fb->h();
  // full sine wave per fold
  const float fold_width = 256.0f * mapf(scale, 1, 100, 1.0f, 6.0f) / w;

  for (uint16_t x = 0; x != w; ++x){
    // two waves going in opposite directions look like moving cloth
    uint8_t wave = (sin8(phase(x * fold_width + _t)) + sin8(phase(x * fold_width * 0.6f - _t2 + 80))) / 2;
    uint8_t fold = 40 + wave * 215 / 255;
    CRGB color = ColorFromPalette(*curPalette, x * 96 / w + (t >> 2));
    for (uint16_t y = 0; y != h; ++y){
      // each light is a bit different and it shimmers
      uint8_t shimmer = 200 + sin8(x * 37 + y * 23 + t * 3) * 55 / 255;
      CRGB c = color;
      fb->at(x, y) = c.nscale8((fold * shimmer) >> 8);
    }

    // drops of light running down a strand
    float &d = _drops[x];
    if (d < 0){
      if (random16(4000) < static_cast<uint32_t>(_drop_rate)) d = 0;
      continue;
    }
    d += dt * mapf(speed, 1, 255, 3.0f, 30.0f);
    const int head = d;
    if (head - 4 >= h){
      d = -1;
      continue;
    }
    for (int i = 0; i != 5; ++i){
      int y = head - i;
      if (y >= 0 && y < h) fb->at(x, y) += CRGB(255 >> i, 255 >> i, 255 >> i);
    }
  }
  return true;
}

// ---- EffectDawn ----

#define DAWN_HOLD_TIME    60000   // ms, how long the day lasts in repeating mode
#define DAWN_DUSK_TIME    20000   // ms, night comes much faster than a day

// sky colors from night to day
static constexpr struct { uint8_t level, r, g, b; } dawn_sky[] = {
  {   0,   0,   0,   0 },
  {  40,  12,   0,  30 },
  {  90, 100,  10,  20 },
  { 140, 210,  50,   5 },
  { 190, 255, 120,  15 },
  { 230, 255, 190,  70 },
  { 255, 255, 235, 180 }
};

static CRGB dawn_color(uint8_t level){
  size_t i = 1;
  while (level > dawn_sky[i].level) ++i;
  const auto &a = dawn_sky[i - 1], &b = dawn_sky[i];
  const uint32_t range = b.level - a.level, pos = level - a.level;
  return CRGB((a.r * (range - pos) + b.r * pos) / range,
              (a.g * (range - pos) + b.g * pos) / range,
              (a.b * (range - pos) + b.b * pos) / range);
}

void EffectDawn::setControl(size_t idx, int32_t value){
  switch (idx){
    case 2:
      _center = value;
      _rebuild = true;
      break;
    case 3:
      _repeat = value;
      break;
    default:
      EffectCalc::setControl(idx, value);
  }
}

void EffectDawn::build(){
  _rebuild = false;
  const uint16_t w = fb->w(), h = fb->h();
  _dist.resize(w * h);
  const float cx = (w - 1) / 2.0f, cy = _center ? (h - 1) / 2.0f : h - 1.0f;
  const float reach = hypotf(cx, std::max(cy, h - 1 - cy));
  for (uint16_t y = 0; y != h; ++y)
    for (uint16_t x = 0; x != w; ++x)
      // For a single LED the source and the farthest pixel coincide.
      _dist[y * w + x] = reach > 0.0f ? hypotf(x - cx, y - cy) * 255 / reach : 0;
}

bool EffectDawn::run(){
  if (_rebuild) build();
  const uint32_t dt = frame_time(_ts);
  switch (_state){
    case state_t::rise :
      _progress += dt / (60000.0f * std::max<int32_t>(speed, 1));
      if (_progress >= 1.0f){
        _progress = 1.0f;
        _state = state_t::hold;
        _hold = 0;
      }
      break;
    case state_t::hold :
      _hold += dt;
      if (_repeat && _hold > DAWN_HOLD_TIME) _state = state_t::dusk;
      break;
    case state_t::dusk :
      _progress -= static_cast<float>(dt) / DAWN_DUSK_TIME;
      if (_progress <= 0){
        _progress = 0;
        _state = state_t::rise;
      }
      break;
  }

  // the light spreads from the sun, sun size is a difference between center and far corner of a panel
  const float span = mapf(scale, 1, 100, 500.0f, 80.0f);
  const float front = _progress * (255.0f + span);
  const uint16_t w = fb->w(), h = fb->h();
  for (uint16_t y = 0; y != h; ++y){
    for (uint16_t x = 0; x != w; ++x){
      float level = front - _dist[y * w + x] * span / 255.0f;
      fb->at(x, y) = dawn_color(std::clamp(level, 0.0f, 255.0f));
    }
  }
  return true;
}

// ---- EffectPatchwork ----

void EffectPatchwork::build(uint16_t size){
  _size = size;
  _cols = fb->w() / size + 1;
  _rows = fb->h() / size + 1;
  _patches.resize(_cols * _rows);
  for (auto &p : _patches){
    p.from = random8();
    p.to = p.from;
    p.mix = 255;
  }
}

bool EffectPatchwork::run(){
  const uint16_t max_size = std::max<uint16_t>(3, std::min(fb->w(), fb->h()) / 2);
  const uint16_t size = mapf(scale, 1, 100, 2.0f, max_size);
  if (size != _size) build(size);

  const uint32_t dt = frame_time(_ts);
  // smooth change takes about a second on average speed
  const uint32_t mix_step = dt * mapf(speed, 1, 255, 1.0f, 12.0f) / 16;
  const uint32_t now = millis();
  if (now - _last_change > static_cast<uint32_t>(mapf(speed, 1, 255, 1000.0f, 40.0f))){
    _last_change = now;
    Patch &p = _patches[random16(_patches.size())];
    if (p.mix == 255){
      p.from = p.to;
      p.to = random8();
      p.mix = 0;
    }
  }
  for (auto &p : _patches)
    p.mix = std::min<uint32_t>(p.mix + std::max<uint32_t>(mix_step, 1), 255);

  const uint16_t w = fb->w(), h = fb->h();
  for (uint16_t y = 0; y != h; ++y){
    for (uint16_t x = 0; x != w; ++x){
      const Patch &p = _patches[(y / _size) * _cols + x / _size];
      CRGB c = blend(ColorFromPalette(*curPalette, p.from), ColorFromPalette(*curPalette, p.to), p.mix);
      // dark seams between large patches
      if (_size > 2 && (x % _size == _size - 1 || y % _size == _size - 1))
        c.nscale8(60);
      fb->at(x, y) = c;
    }
  }
  return true;
}

// ---- EffectPatterns ----

#define PATTERN_CHANGE_TIME   20000   // ms
#define PATTERN_SIZE          8

// 8x8 tiles, the highest bit of a byte is on the left
static constexpr uint8_t pattern_tiles[][PATTERN_SIZE] = {
  { 0x00, 0x6C, 0xFE, 0xFE, 0x7C, 0x38, 0x10, 0x00 },   // heart
  { 0x18, 0x1C, 0x16, 0x12, 0x10, 0x70, 0xF0, 0x60 },   // note
  { 0x10, 0x54, 0x38, 0xFE, 0x38, 0x54, 0x10, 0x00 },   // snowflake
  { 0x81, 0x42, 0x24, 0x18, 0x00, 0x00, 0x00, 0x00 },   // zigzag
  { 0x10, 0x38, 0xFE, 0x7C, 0x38, 0x6C, 0x44, 0x00 },   // star
  { 0x10, 0x38, 0x7C, 0xFE, 0x7C, 0x38, 0x10, 0x00 },   // diamond
  { 0xF0, 0xF0, 0xF0, 0xF0, 0x0F, 0x0F, 0x0F, 0x0F },   // squares
  { 0x0C, 0x12, 0x21, 0xC0, 0x00, 0x00, 0x00, 0x00 },   // wave
  { 0x18, 0x18, 0x18, 0xFF, 0xFF, 0x18, 0x18, 0x18 }    // plaid
};
static constexpr uint8_t pattern_count = sizeof(pattern_tiles) / sizeof(pattern_tiles[0]);

void EffectPatterns::setControl(size_t idx, int32_t value){
  if (idx == 3){
    _choice = value;
    if (value > 0) _pattern = (value - 1) % pattern_count;
  } else
    EffectCalc::setControl(idx, value);
}

bool EffectPatterns::run(){
  const uint32_t dt = frame_time(_ts);
  const uint32_t now = millis();
  // scroll is wrapped on a whole number of tiles to not lose float precision over time
  _scroll = fmodf(_scroll + dt * mapf(speed, 1, 255, 0.5f, 25.0f) / 1000.0f, PATTERN_SIZE * 256.0f);
  if (!_choice && now - _changed > PATTERN_CHANGE_TIME){
    _changed = now;
    _pattern = (_pattern + 1) % pattern_count;
  }

  const uint8_t t = now >> 5;
  const uint8_t bg_level = std::clamp<int32_t>(scale, 0, 100) * 128 / 100;
  const int offset = _scroll;
  // whole picture is slowly swaying
  const int sway = sin8(phase(_scroll * 4)) * PATTERN_SIZE / 256;
  const uint8_t* tile = pattern_tiles[_pattern];

  for (int y = 0; y != _h; ++y){
    for (int x = 0; x != _w; ++x){
      const int sx = x + sway;
      const int sy = y - offset;
      const int row = ((sy % PATTERN_SIZE) + PATTERN_SIZE) % PATTERN_SIZE;
      const int col = sx % PATTERN_SIZE;
      // each tile has it's own color
      const int tile_x = sx / PATTERN_SIZE, tile_y = (sy - row) / PATTERN_SIZE;
      const uint8_t color_idx = tile_x * 37 + tile_y * 53 + t;
      if (tile[row] & (0x80 >> col))
        plot(x, y, ColorFromPalette(*curPalette, color_idx));
      else
        plot(x, y, bg_level ? ColorFromPalette(*curPalette, color_idx + 128, bg_level) : CRGB(0, 0, 0));
    }
  }
  return true;
}

bool EffectBalance::run(){
  // Keep fractional milliseconds and preserve the current position on speed changes.
  _phase += frame_time(_ts) * std::clamp<int32_t>(speed, 1, 255);
  const firelamp_balance::Frame frame(_phase >> 7);
  const uint16_t w = fb->w(), h = fb->h();
  const bool horizontal = w >= h;
  const uint16_t length = horizontal ? w : h;
  const uint16_t breadth = horizontal ? h : w;
  for (uint16_t i = 0; i < length; ++i) {
    const uint32_t rgb = frame.pixel(i, length);
    const CRGB c(uint8_t(rgb >> 16), uint8_t(rgb >> 8), uint8_t(rgb));
    for (uint16_t j = 0; j < breadth; ++j)
      fb->at(horizontal ? i : j, horizontal ? j : i) = c;
  }
  return true;
}
