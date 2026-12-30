#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
bin=$(mktemp "${TMPDIR:-/tmp}/firelamp-mini.XXXXXXXX")
trap 'rm -f "$bin"' EXIT
"${CXX:-g++}" -std=c++17 -Wall -Wextra -Werror -pedantic -fsanitize=address,undefined \
    -fno-sanitize-recover=all -fno-omit-frame-pointer -no-pie -Isrc tests/logic.cpp -o "$bin"
"$bin"
