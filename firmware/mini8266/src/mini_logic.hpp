#pragma once
#include <cstddef>
#include <cstdint>
#include <cstring>
#include "balance.hpp"

constexpr const char* EFFECTS[] = {"fire2012", "warm", "rainbow", "ocean", "aurora", "balance"};
constexpr unsigned EFFECT_COUNT = sizeof(EFFECTS) / sizeof(EFFECTS[0]);
constexpr unsigned MAX_PIXELS = 120;
constexpr unsigned CURRENT_LIMIT_MA = 800;

struct MiniState {
    bool power = false;
    uint8_t brightness = 13;  // 5% on first power-on
    uint8_t effect = 0;
    uint8_t count = 16;
    uint32_t timerStart = 0, timerDuration = 0;

    const char* label() const { return EFFECTS[effect]; }
    bool setEffect(const char* name) {
        for (unsigned i = 0; i < EFFECT_COUNT; ++i) {
            if (name && !std::strcmp(name, EFFECTS[i])) {
                effect = i;
                return true;
            }
        }
        return false;
    }
    void setPower(bool on) {
        power = on;
        if (!on) timerDuration = 0;
    }
    bool setSleep(unsigned minutes, uint32_t now) {
        if (minutes > 180 || (minutes && !power)) return false;
        timerStart = now;
        timerDuration = minutes * 60000U;
        return true;
    }
    unsigned sleep(uint32_t now) const {
        const uint32_t elapsed = now - timerStart;
        return elapsed >= timerDuration ? 0U : (timerDuration - elapsed + 59999U) / 60000U;
    }
    void expire(uint32_t now) {
        if (timerDuration && !sleep(now)) setPower(false);
    }
    unsigned percent() const {
        return brightness == 1 ? 1U : (brightness * 100U + 127U) / 255U;
    }
};

namespace mini {
inline bool decimal(const char* text, unsigned max, unsigned& result) {
    if (!text || !*text) return false;
    unsigned n = 0;
    for (; *text; ++text) {
        if (*text < '0' || *text > '9') return false;
        const unsigned digit = *text - '0';
        if (digit > max || n > (max - digit) / 10U) return false;
        n = n * 10U + digit;
    }
    result = n;
    return true;
}

inline bool alnum(char c) {
    return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9');
}

inline bool validHost(const char* host) {
    if (!*host || std::strlen(host) > 63) return false;
    bool numeric = true;
    const char* part = host;
    unsigned dots = 0;
    for (const char* p = host; *p; ++p) {
        if (*p == '.') {
            if (p == part || p[-1] == '-') return false;
            ++dots;
            part = p + 1;
        } else {
            if (!alnum(*p) && (*p != '-' || p == part)) return false;
            if (*p < '0' || *p > '9') numeric = false;
        }
    }
    if (!*part || host[std::strlen(host) - 1] == '-') return false;
    if (!numeric) return true;
    if (dots != 3) return false;
    unsigned octet = 0;
    for (const char* p = host; *p; ++p) {
        if (*p == '.') { octet = 0; continue; }
        if (octet == 0 && *p == '0' && p[1] && p[1] != '.') return false;
        octet = octet * 10 + (*p - '0');
        if (octet > 255) return false;
    }
    return true;
}

inline bool validPrefix(const char* prefix) {
    const size_t len = std::strlen(prefix);
    if (!len || len > 48 || prefix[0] == '/' || prefix[len - 1] != '/') return false;
    for (const char* p = prefix; *p; ++p) {
        if (*p == '/' && p[1] != '/') continue;
        if (!alnum(*p) && *p != '-') return false;
    }
    return true;
}

struct Field { const char* key; const char* value; };

// Validate the complete command before changing power, effect, brightness or timer.
// Commands with conflicting aliases fail independently of the order of fields.
inline bool apply(MiniState& state, const Field* fields, size_t count, uint32_t now) {
    if (!count || count > 4) return false;
    MiniState draft = state;
    bool power = false, brightness = false, effect = false, timer = false;
    unsigned minutes = 0;
    for (size_t i = 0; i < count; ++i) {
        const char* value = fields[i].value;
        auto key = [&](const char* k) { return !std::strcmp(k, fields[i].key); };
        auto is = [&](const char* v) { return !std::strcmp(v, value); };
        unsigned n;
        if (key("on") || key("off") || key("toggle")) {
            if (power) return false;
            power = true;
            if (key("toggle")) {
                if (!is("") && !is("1")) return false;
                draft.setPower(!state.power);
            } else if (is("") || is("1") || is("true")) draft.setPower(key("on"));
            else if (key("on") && (is("0") || is("false"))) draft.setPower(false);
            else return false;
        } else if (key("brtpct") || key("bright")) {
            if (brightness || !decimal(value, key("brtpct") ? 100 : 255, n)) return false;
            brightness = true;
            if (n == 0) {
                if (power) return false;
                power = true;
                draft.setPower(false);
            } else draft.brightness = key("brtpct") ? (n * 255 + 50) / 100 : n;
        } else if (key("effect") || key("next") || key("prev")) {
            if (effect) return false;
            effect = true;
            if (key("effect")) {
                if (decimal(value, EFFECT_COUNT - 1, n)) draft.effect = n;
                else if (!draft.setEffect(value)) return false;
            } else {
                if (!is("") && !is("1")) return false;
                draft.effect = (draft.effect + (key("next") ? 1 : EFFECT_COUNT - 1)) % EFFECT_COUNT;
            }
        } else if (key("sleep")) {
            if (timer || !decimal(value, 180, minutes)) return false;
            timer = true;
        } else return false;
    }
    if (timer && !draft.setSleep(minutes, now)) return false;
    state = draft;
    return true;
}

struct Pixel { uint8_t r, g, b; };
inline uint8_t wave(uint8_t phase) {
    return phase < 128 ? phase * 2 : (255 - phase) * 2;
}

// No heap, floating point or random state in the render loop.
inline Pixel color(unsigned effect, unsigned pos, unsigned count, uint32_t now) {
    if (!count) return {};
    if (effect == 5) {
        const uint32_t rgb = firelamp_balance::color(pos, count, now);
        return {uint8_t(rgb >> 16), uint8_t(rgb >> 8), uint8_t(rgb)};
    }
    const uint32_t frame = now / 40;
    const uint8_t x = pos * 255U / count;
    const uint8_t a = wave(x + frame);
    const uint8_t b = wave(3 * x - frame * 2);
    switch (effect) {
        case 0: {
            const unsigned flame = (wave(4 * x + frame * 5) + b) / 2;
            return {uint8_t(180 + flame / 4), uint8_t(12 + flame * flame / 510), uint8_t(flame / 22)};
        }
        case 1: return {255, 141, 54};
        case 2: return {a, wave(x + frame + 85), wave(x + frame + 170)};
        case 3: return {0, uint8_t(24 + b / 3), uint8_t(108 + a / 2)};
        default: return {uint8_t(b / 3), uint8_t(a / 2 + b / 3), uint8_t(40 + b / 2)};
    }
}

// Conservative worst case for white, 60 mA at 255 plus 1 mA idle per LED.
// This estimate does not replace an adequate supply and a fuse.
inline uint8_t drive(const MiniState& state) {
    if (!state.power || !state.count || state.count > MAX_PIXELS) return 0;
    const unsigned max = (CURRENT_LIMIT_MA - state.count) * 255 / (60 * state.count);
    return state.brightness < max ? state.brightness : max;
}
}  // namespace mini
