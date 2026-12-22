#!/bin/bash
# Builds the iPhone app for real devices on a Mac: bash scripts/iphone.sh BUILD_NUMBER -> out/Traverse.xcarchive
# It needs no Apple account. Sending the result to TestFlight does: see .github/workflows/testflight.yml
set -euo pipefail
cd "$(dirname "$0")/.."
VERSION=v26.11.9 SUM=7c58346709f1856782a48d8f9926fb815c8ad1bbaf9e5d9dec4ee0cd1f41ed6f
if [ ! -d ios/App/LibXray.xcframework ]; then
  T=$(mktemp -d)
  curl -fsSL --retry 3 -o "$T/x.zip" "https://github.com/XTLS/libXray/releases/download/$VERSION/libxray-apple-cgo.zip"
  echo "$SUM  $T/x.zip" | shasum -a 256 -c
  unzip -q "$T/x.zip" -d "$T/x"
  F=$(find "$T/x" -maxdepth 4 -type d -name LibXray.xcframework | head -1); [ -n "$F" ]
  cp -R "$F" ios/App/
fi
ls ios/App/LibXray.xcframework
# Capacitor 9 has no published Swift package yet, so the iPhone project uses the newest 8.
npm i --no-save @capacitor/core@8.7.1 @capacitor/ios@8.7.1 @capacitor/cli@8.7.1
node scripts/build.mjs && node scripts/cap.mjs && npx cap sync ios
A=out/Traverse.xcarchive; rm -rf "$A"; mkdir -p out
xcodebuild -version; xcrun --sdk iphoneos --show-sdk-version
xcodebuild archive -project ios/App/App.xcodeproj -scheme App -configuration Release -destination 'generic/platform=iOS' -archivePath "$A" \
  MARKETING_VERSION="$(node -p 'require("./package.json").version')" CURRENT_PROJECT_VERSION="${1:-1}" CODE_SIGNING_ALLOWED=NO > out/build.log 2>&1 || { grep -E "error:|Undefined|ld:" out/build.log | sort -u | head -40; tail -20 out/build.log; exit 1; }
grep -E "warning:.*\.swift|\.swift.*warning:" out/build.log | sort -u | head -20 || true
APP="$A/Products/Applications/App.app"; X="$APP/PlugIns/Tunnel.appex"; test -d "$X"
# A plain signature that carries the VPN permission. The real signature replaces it when the app is exported for Apple.
for p in "$X" "$APP"; do codesign -f -s - --entitlements ios/App/Shared/Traverse.entitlements "$p"; codesign -d --entitlements - "$p" 2>/dev/null | grep -q packet-tunnel-provider; done
codesign --verify --deep --strict "$APP"
lipo -archs "$X/Tunnel"; du -sh "$APP" "$X"; plutil -p "$X/Info.plist" | grep -E "Version|Principal|PointIdent"
