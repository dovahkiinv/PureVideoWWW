#!/usr/bin/env bash
#
# Buduje APK bez Gradle i bez AGP — tylko narzędzia z Android SDK
# (aapt2, javac, d8, zipalign, apksigner) i JDK.
#
# Użycie (w katalogu android-app):
#   ANDROID_HOME=/ścieżka/do/sdk bash build.sh
#
# Wynik: build/purevideo-debug.apk (podpisany kluczem debug, gotowy do instalacji)
#
set -euo pipefail

cd "$(dirname "$0")"

SDK="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}"
if [ -z "$SDK" ] || [ ! -d "$SDK" ]; then
  echo "BŁĄD: brak ANDROID_HOME / ANDROID_SDK_ROOT" >&2
  exit 1
fi

BUILD_TOOLS_VERSION="$(ls "$SDK/build-tools" | sort -V | tail -1)"
PLATFORM_VERSION="$(ls "$SDK/platforms" | sort -V | tail -1)"
BT="$SDK/build-tools/$BUILD_TOOLS_VERSION"
ANDROID_JAR="$SDK/platforms/$PLATFORM_VERSION/android.jar"

echo "SDK:            $SDK"
echo "build-tools:    $BUILD_TOOLS_VERSION"
echo "platform:       $PLATFORM_VERSION"
echo "android.jar:    $ANDROID_JAR"

for tool in aapt2 d8 zipalign apksigner; do
  [ -x "$BT/$tool" ] || { echo "BŁĄD: brak $BT/$tool" >&2; exit 1; }
done

MIN_SDK=21
TARGET_SDK=34
VERSION_CODE=1
VERSION_NAME="1.0"

OUT="build"
rm -rf "$OUT"
mkdir -p "$OUT/gen" "$OUT/classes" "$OUT/dex"

echo
echo "==> 1/6 aapt2 compile (zasoby)"
"$BT/aapt2" compile --dir res -o "$OUT/res.zip"

echo "==> 2/6 aapt2 link (manifest + zasoby → APK szkielet)"
"$BT/aapt2" link \
  -o "$OUT/app-unsigned.apk" \
  -I "$ANDROID_JAR" \
  --manifest AndroidManifest.xml \
  -R "$OUT/res.zip" \
  --java "$OUT/gen" \
  --min-sdk-version "$MIN_SDK" \
  --target-sdk-version "$TARGET_SDK" \
  --version-code "$VERSION_CODE" \
  --version-name "$VERSION_NAME" \
  --auto-add-overlay

echo "==> 3/6 javac (kod źródłowy)"
# shellcheck disable=SC2046
# target 8 + bootclasspath android.jar — JDK 17 nie pozwala na -bootclasspath przy target >= 9
javac -source 8 -target 8 -bootclasspath "$ANDROID_JAR" -encoding UTF-8 -Xlint:-options \
  -d "$OUT/classes" $(find src "$OUT/gen" -name '*.java')

echo "==> 4/6 d8 (classes.dex)"
# shellcheck disable=SC2046
"$BT/d8" --lib "$ANDROID_JAR" --min-api "$MIN_SDK" --output "$OUT/dex" \
  $(find "$OUT/classes" -name '*.class')

(cd "$OUT/dex" && zip -q -u "../app-unsigned.apk" classes.dex)

echo "==> 5/6 zipalign"
"$BT/zipalign" -f -p 4 "$OUT/app-unsigned.apk" "$OUT/app-aligned.apk"

echo "==> 6/6 apksigner (klucz debug)"
if [ ! -f debug.keystore ]; then
  keytool -genkeypair -v \
    -keystore debug.keystore \
    -storepass android -keypass android \
    -alias androiddebugkey \
    -keyalg RSA -keysize 2048 -validity 10000 \
    -dname "CN=PureVideo Debug,O=PureVideo,C=PL" >/dev/null 2>&1
fi

"$BT/apksigner" sign \
  --ks debug.keystore --ks-pass pass:android --key-pass pass:android \
  --out "$OUT/purevideo-debug.apk" "$OUT/app-aligned.apk"

"$BT/apksigner" verify --print-certs "$OUT/purevideo-debug.apk" | head -4

SIZE=$(wc -c < "$OUT/purevideo-debug.apk")
echo
echo "GOTOWE: $OUT/purevideo-debug.apk ($((SIZE / 1024)) KB)"
