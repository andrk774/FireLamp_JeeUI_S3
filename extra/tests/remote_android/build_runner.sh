#!/usr/bin/env bash
# Build a test-only APK with the same disposable signer as the upgrade fixtures.
set -euo pipefail
umask 077
if [[ $# != 1 || $1 != /* || ! -d $1 ]]; then
  echo "Usage: bash build_runner.sh /absolute/fixture-directory" >&2
  exit 2
fi
src=$(cd "$(dirname "$0")" && pwd)
sign="$1/sign"
if [[ ! -s "$sign/remote.jks" || ! -s "$sign/pass" ]]; then
  echo "Build the Remote fixtures with a temporary signer first." >&2
  exit 1
fi
tools="${BUILD_TOOLS:-$ANDROID_HOME/build-tools/35.0.0}"
platform="${ANDROID_JAR:-$ANDROID_HOME/platforms/android-35/android.jar}"
out=$(mktemp -d "$1/runner.XXXXXX")
mkdir "$out/classes" "$out/dex"
"$tools/aapt2" link -I "$platform" --manifest "$src/AndroidManifest.xml" \
  --version-code 1 --version-name 1.0 -o "$out/runner.apk"
javac --release 11 -Xlint:deprecation -Werror -encoding UTF-8 -cp "$platform" -d "$out/classes" "$src/UpgradeRunner.java"
jar cf "$out/classes.jar" -C "$out/classes" .
"$tools/d8" --release --min-api 26 --lib "$platform" --output "$out/dex" "$out/classes.jar"
jar uf "$out/runner.apk" -C "$out/dex" classes.dex
"$tools/zipalign" -f 4 "$out/runner.apk" "$out/aligned.apk"
"$tools/apksigner" sign --ks "$sign/remote.jks" --ks-key-alias remote \
  --ks-pass "file:$sign/pass" --out "$1/runner.apk" "$out/aligned.apk"
"$tools/apksigner" verify "$1/runner.apk"
