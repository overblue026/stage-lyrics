#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
sdk="${ANDROID_HOME:-$HOME/Android/Sdk}"
bt="${BUILD_TOOLS:-$sdk/build-tools/35.0.0}"
api="${ANDROID_JAR:-$sdk/platforms/android-35/android.jar}"
kt="${KOTLIN_LIB:-${KOTLIN_HOME:-$HOME/.sdkman/candidates/kotlin/current}/lib}"
out=native-out/android
dist="${STAGE_DIST:-dist}"
release="${STAGE_RELEASE:-release}"
mkdir -p "$out" "$release"
apk="$release/Stage-Lyrics-Android.apk"
test -f "$dist/index.html"
STAGE_DIST="$dist" node scripts/notices.mjs
test -e "$api" && test -e "$kt/kotlin-stdlib.jar" || { echo "Set ANDROID_HOME and KOTLIN_HOME"; exit 1; }
"$bt/aapt2" compile --dir android/res -o "$out/res.zip"
"$bt/aapt2" link -I "$api" --manifest android/AndroidManifest.xml --min-sdk-version 29 --target-sdk-version 35 -A "$dist" -o "$out/base.apk" "$out/res.zip"
"$bt/aapt2" dump resources "$out/base.apk" | grep -q 'style/Stage'
# Generate the resource class for kotlinc without requiring the Android Gradle plugin.
style=$("$bt/aapt2" dump resources "$out/base.apk" | awk '/style\/Stage/ {print $2; exit}')
printf 'package io.github.overblue026.stagelyrics\nobject R {object style { const val Stage = %s }}\n' "$style" > "$out/R.kt"
if [[ "${REPACK:-0}" != 1 ]]; then
 java -Xmx1g -cp "$kt/*" org.jetbrains.kotlin.cli.jvm.K2JVMCompiler -no-stdlib -no-reflect -jvm-target 1.8 -classpath "$api:$kt/kotlin-stdlib.jar" -d "$out/classes.jar" android/src/*.kt "$out/R.kt"
 java -Xmx1g -cp "$bt/lib/d8.jar" com.android.tools.r8.D8 --min-api 29 --lib "$api" --output "$out" "$out/classes.jar" "$kt/kotlin-stdlib.jar"
fi
zip -qj "$out/base.apk" "$out/classes.dex"
"$bt/zipalign" -f 4 "$out/base.apk" "$out/aligned.apk"
keys="${STAGE_KEY_DIR:-$HOME/.stage-lyrics}"
umask 077
mkdir -p "$keys"
if [[ ! -e "$keys/stage.p12" ]]; then
 openssl rand -hex 28 > "$keys/pass"
 keytool -genkeypair -alias stage -keystore "$keys/stage.p12" -storetype PKCS12 -keyalg RSA -keysize 3072 -validity 10000 -dname "CN=Stage Lyrics" -storepass:file "$keys/pass"
fi
"$bt/apksigner" sign --ks "$keys/stage.p12" --ks-pass "file:$keys/pass" --v4-signing-enabled false --out "$apk" "$out/aligned.apk"
chmod 644 "$apk"
"$bt/apksigner" verify --verbose "$apk"
"$bt/aapt" dump badging "$apk" | head -10 || true
