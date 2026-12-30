#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p build/preview
javac -encoding UTF-8 --release 11 -d build/preview app/src/main/java/ru/firelamp/remote/{TvOptics,TvStream,GarlandRenderer}.java tools/Preview.java
java -Djava.awt.headless=true -cp build/preview ru.firelamp.remote.Preview | ffmpeg -v error -y -f rawvideo -pix_fmt bgr24 -video_size 960x540 -framerate 12 -i - -an -pix_fmt yuv420p -c:v libx264 -crf 17 -movflags +faststart build/FireLamp-Lights.mp4
