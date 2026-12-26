#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
export STAGE_DIST="${STAGE_DIST:-dist}"
release="${STAGE_RELEASE:-release}"
mkdir -p native-out "$release"
release=$(cd "$release" && pwd)
out=$(mktemp -d "$PWD/native-out/ios.XXXXXXXX")
trap 'rm -rf "$out"' EXIT
bundle="$out/Payload/StageLyrics.app"
mkdir -p "$bundle"
name=Stage-Lyrics-iOS-Unsigned.ipa
extra=()
if [[ "$(uname -s)" == Darwin ]]; then
  SDKROOT="$(xcrun --sdk iphoneos --show-sdk-path)"
  cc="$(xcrun --sdk iphoneos --find clang)"
else
  : "${SDKROOT:?Supply an iPhoneOS device SDK}"
  : "${LLVM_BIN:?Supply the LLVM toolchain bin directory}"
  cc="$LLVM_BIN/clang"
  export PATH="$LLVM_BIN:$PATH"
  extra+=("-fuse-ld=lld")
fi
test -f "$STAGE_DIST/index.html"
node scripts/notices.mjs
cp "$STAGE_DIST/index.html" "$STAGE_DIST/NOTICE.txt" ios/Info.plist "$bundle/"
node ios/icons.mjs "$bundle"
printf 'APPL????' > "$bundle/PkgInfo"
"$cc" -target arm64-apple-ios16.5 -isysroot "$SDKROOT" \
  -fobjc-arc -fblocks -O2 -Wall -Werror=incompatible-pointer-types \
  -Wl,-dead_strip -Wl,-no_adhoc_codesign ${extra[@]+"${extra[@]}"} \
  -framework PhotosUI -framework Photos -framework Foundation -framework UIKit -framework WebKit -framework AVFoundation \
  -framework CoreGraphics -framework CoreVideo -framework CoreMedia -framework CoreFoundation \
  -framework UniformTypeIdentifiers -framework AudioToolbox ios/*.m -o "$bundle/StageLyrics"
chmod 755 "$bundle" "$bundle/StageLyrics"
chmod 644 "$bundle/"*.png "$bundle/"*.plist "$bundle/"*.html "$bundle/"*.txt "$bundle/PkgInfo"
(cd "$out" && COPYFILE_DISABLE=1 zip -q -X -r "$name" Payload/StageLyrics.app)
python3 ios/verify.py "$out/$name" | tee "$out/results"
mv "$out/$name" "$release/$name"
tail -1 "$out/results" > "$release/$name.sha256"
