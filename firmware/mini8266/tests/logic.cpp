#include "mini_logic.hpp"
#include <cassert>
#include <cstdio>
#include <initializer_list>
#include <limits>

using mini::Field;

int main() {
    MiniState state;
    assert(!state.power && state.count == 16 && state.percent() == 5 && !state.sleep(0));
    assert(!std::strcmp(state.label(), "fire2012"));
    const uint32_t start = std::numeric_limits<uint32_t>::max() - 4;
    auto cmd = [&](std::initializer_list<Field> fields) {
        return mini::apply(state, fields.begin(), fields.size(), start);
    };
    assert(!cmd({{"sleep","1"}}));
    assert(cmd({{"sleep","30"},{"on","1"},{"brtpct","50"},{"effect","ocean"}}));
    assert(state.power && state.brightness == 128 && state.percent() == 50 && state.effect == 3);
    assert(state.sleep(start) == 30);
    assert(state.sleep(start + 60000) == 29);
    assert(state.sleep(start + 30 * 60000 - 1) == 1);
    state.expire(start + 30 * 60000);
    assert(!state.power && !state.sleep(start + 30 * 60000));
    assert(cmd({{"on",""},{"sleep","180"}}));
    assert(cmd({{"sleep","0"}}));
    assert(!state.sleep(start) && state.power);
    assert(!cmd({{"power","0"}}));
    assert(!cmd({{"toggle","true"}}));
    assert(!cmd({{"on","1"},{"off","1"}}));
    assert(!cmd({{"brtpct","15"},{"bright","25"}}));
    assert(!cmd({{"sleep","181"}}));
    assert(!cmd({{"brtpct","101"}}));
    assert(!cmd({{"brtpct","-1"}}));
    assert(!cmd({{"brtpct","100.0"}}));
    assert(!cmd({{"bright","4294967300"}}));
    assert(!cmd({{"off",""},{"effect","6"}}));
    assert(!cmd({{"effect","warm"},{"sleep","-2"}}));
    assert(!cmd({{"off",""},{"sleep","30"}}));
    assert(!cmd({{"effect","ocean"},{"next","1"}}));
    assert(state.power && state.brightness == 128 && state.effect == 3 && !state.sleep(start));
    assert(cmd({{"effect","4"}}) && !std::strcmp(state.label(), "aurora"));
    assert(cmd({{"next","1"}}) && state.effect == 5 && !std::strcmp(state.label(), "balance"));
    assert(cmd({{"effect","5"}}) && state.effect == 5);
    assert(cmd({{"effect","balance"}}) && state.effect == 5);
    // The highlight moves to the right, then back. Its colours change without a sensor.
    auto middle = mini::color(state.effect, 8, 17, 0);
    auto end = mini::color(state.effect, 0, 17, 0);
    assert(middle.g > 220 && middle.r < 20 && end.r > 220 && end.g < 35);
    auto right = mini::color(state.effect, 13, 17, 2048);
    auto left = mini::color(state.effect, 3, 17, 2048);
    assert(right.g > left.g && right.r < left.r);
    middle = mini::color(state.effect, 8, 17, 8192);
    end = mini::color(state.effect, 0, 17, 8192);
    assert(middle.r > 220 && middle.g < 20 && end.b > 220 && end.r < 55);
    assert(cmd({{"effect","0"}}));
    assert(cmd({{"prev","1"}}) && state.effect == EFFECT_COUNT - 1);
    assert(cmd({{"next",""}}) && state.effect == 0);
    assert(cmd({{"brtpct","0"}}) && !state.power && state.brightness == 128);
    assert(cmd({{"toggle",""}}) && state.power);

    for (unsigned i = 0; i < EFFECT_COUNT; ++i) {
        assert(state.setEffect(EFFECTS[i]) && !std::strcmp(state.label(), EFFECTS[i]));
        for (uint32_t ms : {0U, 40U, 255U * 40, 256U * 40, UINT32_MAX}) {
            for (unsigned count : {1U, 16U, MAX_PIXELS})
                for (unsigned j = 0; j < count; ++j) {
                    auto p = mini::color(i, j, count, ms);
                    assert(p.r || p.g || p.b);
                }
        }
    }
    for (unsigned count = 1; count <= MAX_PIXELS; ++count) {
        state.count = count;
        for (unsigned b = 1; b <= 255; ++b) {
            state.brightness = b;
            const unsigned drive = mini::drive(state);
            assert(drive <= b && drive > 0);
            assert(count * (60 * drive + 255) <= CURRENT_LIMIT_MA * 255);
        }
    }
    state.setPower(false);
    assert(mini::drive(state) == 0);

    for (auto* good : {"192.168.1.50", "10.0.0.3", "broker.lan", "my-hub", "FireLamp02.local"})
        assert(mini::validHost(good));
    for (auto* bad : {"", ".host", "host.", "-a", "a-", "a.-foo", "foo..bar", "http://bad",
                      "test/path", "a:1883", "2.3.4", "256.1.2.3", "10.0.00.1", " a", "bad\n"})
        assert(!mini::validHost(bad));
    for (auto* good : {"firelamp/main/", "firelamp/balcony/", "room-1/"})
        assert(mini::validPrefix(good));
    for (auto* bad : {"", "/", "/lamp/", "lamp", "a//b/", "a/#/", "+/", "the_lamp/", "a b/"})
        assert(!mini::validPrefix(bad));
    puts("Mini light commands, timer rollover, effect table, LED budget, hosts and topics passed");
}
