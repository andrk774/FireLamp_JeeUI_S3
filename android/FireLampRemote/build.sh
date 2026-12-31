#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
: "${ANDROID_HOME:?Set ANDROID_HOME to an Android SDK with API 35}"
A="${BUILD_TOOLS:-$ANDROID_HOME/build-tools/35.0.0}"
J="${ANDROID_JAR:-$ANDROID_HOME/platforms/android-35/android.jar}"
src="$PWD/app/src/main"
mkdir -p build
out=$(mktemp -d "$PWD/build/tmp.XXXXXX")
mkdir -p "$out/classes" "$out/dex"
"$A/aapt2" compile --dir "$src/res" -o "$out/res.zip"
python3 tools/city_slices.py "$out/assets"
"$A/aapt2" link -0 dat -I "$J" --manifest "$src/AndroidManifest.xml" --version-name 1.10 --version-code 12 -o "$out/app.apk" "$out/res.zip" -A "$out/assets"
javac --release 11 -Xlint:deprecation -Werror -encoding UTF-8 -cp "$J" -d "$out/classes" "$src"/java/ru/firelamp/remote/*.java
jar cf "$out/classes.jar" -C "$out/classes" .
"$A/d8" --release --min-api 26 --lib "$J" --output "$out/dex" "$out/classes.jar"
jar uf "$out/app.apk" -C "$out/dex" classes.dex
"$A/zipalign" -f 4 "$out/app.apk" "$out/aligned.apk"
umask 077
sign="${SIGN_DIR:-$HOME/.firelamp-signing}"
mkdir -p "$sign"
if [[ ! -e "$sign/remote.jks" ]]; then
  if [[ -e "$sign/pass" ]]; then echo "Missing key in $sign" >&2; exit 1; fi
  openssl rand -hex 28 >"$sign/pass"
  keytool -genkeypair -alias remote -keystore "$sign/remote.jks" -storepass:file "$sign/pass" -keypass:file "$sign/pass" -keyalg RSA -keysize 3072 -validity 10000 -dname 'CN=FireLamp Remote'
fi
apk="$PWD/build/FireLamp-Remote.apk"
"$A/apksigner" sign --ks "$sign/remote.jks" --ks-key-alias remote --ks-pass "file:$sign/pass" --out "$apk" "$out/aligned.apk"
"$A/apksigner" verify --verbose "$apk"
"$A/aapt" dump badging "$apk" |grep -E '^package:|^sdkVersion:|^targetSdkVersion:|^application-label:|^launchable'
echo "$apk"
