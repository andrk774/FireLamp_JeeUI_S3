#!/usr/bin/env bash
# Executable quick start from doc/VALIDATION.md.
set -euo pipefail
cd "$(dirname "$0")/../.."
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
export HOME="$work" PYTHONNOUSERSITE=1
unset PYTHONPATH PYTHONHOME
python3 -I -m venv --without-pip "$work/venv"
export PATH="$work/venv/bin:/usr/bin:/bin"
python -B extra/balcony.py voltage --values 5 4.7 --dmm 0.31
python -B extra/balcony.py clock doc/balcony/window.json --minute 7 --duration 1
python -B extra/studio.py --help
python -B extra/tests/balcony_test.py
