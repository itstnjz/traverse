#!/bin/bash
# After scripts/iphone.sh, on a Mac: builds out/Traverse-iPhone-free.ipa, which people sign with their own free Apple ID (app/FREE-IPHONE.md).
set -euo pipefail
cd "$(dirname "$0")/.."; V=$(node -p 'require("./package.json").version')
xcodebuild build -project ios/App/App.xcodeproj -target Free -configuration Release -sdk iphoneos SYMROOT="$PWD/out/free" OBJROOT="$PWD/out/free-obj" \
  MARKETING_VERSION="$V" CODE_SIGNING_ALLOWED=NO > out/free.log 2>&1 || { grep -E "error:|Undefined|ld:" out/free.log | sort -u | head -40; tail -20 out/free.log; exit 1; }
A=out/free/Release-iphoneos/Free.app; test ! -d "$A/PlugIns"
rm -rf out/Payload; mkdir out/Payload; cp -R "$A" out/Payload/Traverse.app
(cd out && rm -f Traverse-iPhone-free.ipa && zip -qry Traverse-iPhone-free.ipa Payload); ls -la out/*.ipa; plutil -p "$A/Info.plist" | grep -E "BundleIdentifier|ShortVersion|DisplayName"
