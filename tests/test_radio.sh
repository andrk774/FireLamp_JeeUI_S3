#!/bin/sh
# Offline only. FFmpeg generates silent fixtures in a private temporary directory.
set -eu
cd "$(dirname "$0")/.."
cxx=${CXX:-g++}
json=${ARDUINOJSON_INCLUDE:-.pio/libdeps/esp32S3_16MiB/ArduinoJson/src}
for tool in "$cxx" ffmpeg ffprobe; do
    command -v "$tool" >/dev/null || { echo "Missing $tool" >&2; exit 1; }
done
test -f "$json/ArduinoJson.h" || { echo "Set ARDUINOJSON_INCLUDE to ArduinoJson 7 src" >&2; exit 1; }
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
trap 'exit 1' HUP INT TERM
export ASAN_OPTIONS=detect_leaks=1:halt_on_error=1
export UBSAN_OPTIONS=halt_on_error=1:print_stacktrace=1

compile() {
    "$cxx" -std=c++17 -O1 -g -Wall -Wextra -Werror -fno-omit-frame-pointer -no-pie \
        -fsanitize=address,undefined -pthread -DFIRELAMP_PRO -DLAMP_FEATURE_RADIO -Isrc "$@"
}
compile -Itests/radio_net_mocks src/radio_net.cpp tests/radio_net_test.cpp -o "$tmp/network"
"$tmp/network"
python3 -B extra/compat_sources.py "$json" "$tmp/include"
compile -I"$tmp/include" -I"$json" tests/radio_logic_test.cpp -o "$tmp/logic"
# Share the MQTT bench's fake lamp and scheduler. Extend only its broker to
# deliver real onMessage metadata (retained flag and chunk positions).
sed -e '/^\/\/ PRODUCTION_MODULE/,$d' -e '/^#define FIRELAMP_PRO$/d' \
    -e 's/^struct Broker {/struct Broker : RadioBroker {/' \
    extra/tests/bench_mqtt.cpp.in > "$tmp/mqtt_fixture.hpp"
sed '/^#include "/d' src/mqtt_ha.cpp > "$tmp/mqtt_ha_host.hpp"
compile -Wno-unused-parameter -I"$tmp" -I"$tmp/include" -I"$json" \
    tests/mqtt_radio_test.cpp -o "$tmp/mqtt-radio"
"$tmp/mqtt-radio"

generate() {
    file=$1
    source=$2
    shift 2
    ffmpeg -nostdin -loglevel error -f lavfi -i "anullsrc=$source" -t 0.45 \
        -map_metadata -1 "$@" "$tmp/$file"
    ffprobe -v error -select_streams a:0 -show_entries packet=size \
        -of default=noprint_wrappers=1:nokey=1 "$tmp/$file" > "$tmp/$file.sizes"
}
for spec in 44100:128k:stereo 22050:64k:mono 11025:32k:mono; do
    rate=${spec%%:*}
    rest=${spec#*:}
    generate "$rate.mp3" "r=$rate:cl=${rest#*:}" -c:a libmp3lame -b:a "${rest%:*}" \
        -id3v2_version 0 -write_id3v1 0 -write_xing 0 -f mp3
done
generate 48000.aac r=48000:cl=stereo -c:a aac -b:a 96k -f adts
generate 32000.aac r=32000:cl=mono -c:a aac -b:a 48k -f adts
"$tmp/logic" "$tmp/44100.mp3" "$tmp/22050.mp3" "$tmp/11025.mp3" "$tmp/48000.aac" "$tmp/32000.aac"
