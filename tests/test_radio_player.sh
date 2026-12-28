#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
work=$(mktemp -d "${TMPDIR:-/tmp}/firelamp-radio-player.XXXXXXXX")
trap 'rm -f "$work/test"; rmdir "$work"' EXIT
# Drop the unused network entry point. Only the ESP32 declarations and our
# decoder stubs are linked, no Xtensa archive, real streams, or device I/O.
"${CXX:-g++}" -std=c++17 -O1 -g -ffunction-sections -fdata-sections -Wl,--gc-sections \
    -Wall -Wextra -Werror -fsanitize=address,undefined -fno-sanitize-recover=all -fno-omit-frame-pointer -no-pie \
    -DFIRELAMP_PRO -DLAMP_FEATURE_RADIO -Itests/radio_player_mocks -Ivendor/esp_audio_codec \
    tests/radio_player_test.cpp -o "$work/test"
"$work/test"
