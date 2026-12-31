#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ -z "${FIRELAMP_WEB:-}" && -f ../../data/radio.html ]]; then
  export FIRELAMP_WEB="$PWD/../../data"
fi
mkdir -p build/tests
javac --release 11 -encoding UTF-8 -d build/tests app/src/main/java/ru/firelamp/remote/{TagWriteGuard,LocalHttp,TilePower,StudioPayload,TvOptics,TvStream,GarlandRenderer,GarlandStream,PublicHttp,CatalogApi,RadioFeed}.java tests/*.java
for test in TagWriteGuardTest LocalHttpTest TilePowerTest StudioPayloadTest TvOpticsTest TvStreamTest GarlandRendererTest GarlandStreamTest RadioFeedTest CatalogApiTest; do
  java -cp build/tests ru.firelamp.remote.$test
done
node tests/device.cjs
node tests/mini_device.cjs
node tests/mini_ui.cjs
node tests/city_slices.cjs
python3 tools/demo.py
if [ -d ../../doc/wiring ]; then python3 tools/wiring.py --check; fi
node tests/ui.cjs
node tests/mobile.cjs
node tests/discovery.cjs
python3 -B tests/discovery_test.py
python3 -B tests/wifi_test.py
node tests/welcome.cjs
node tests/personas.cjs
if [ -f ../../extra/family/panel.js ]; then python3 -B tools/household.py --check; fi
node tests/transfer.cjs
node tests/setup.cjs
node tests/advanced_setup.cjs
node tests/remote_controls.cjs
node tests/remote_photo.cjs
node tests/groups.cjs
node tests/radio_sound.cjs
python3 -B tests/radio_vote_test.py
node tests/radio.cjs
node tests/radio_catalog.cjs
