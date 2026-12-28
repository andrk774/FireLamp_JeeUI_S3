#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ -z "${FIRELAMP_WEB:-}" && -f ../../data/radio.html ]]; then
  export FIRELAMP_WEB="$PWD/../../data"
fi
mkdir -p build/tests
javac --release 8 -encoding UTF-8 -d build/tests app/src/main/java/ru/firelamp/remote/{LocalHttp,TvStream,GarlandRenderer,GarlandStream,PublicHttp,CatalogApi,RadioFeed}.java tests/*.java
for test in LocalHttpTest TvStreamTest GarlandRendererTest GarlandStreamTest RadioFeedTest CatalogApiTest; do
  java -cp build/tests ru.firelamp.remote.$test
done
node tests/device.cjs
python3 tools/demo.py
node tests/ui.cjs
node tests/radio.cjs
node tests/radio_catalog.cjs
