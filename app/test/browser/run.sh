#!/bin/bash
# macOS only: opens the free iPhone app's browser in a simulator and checks that pages go through a Traverse server on this computer.
set -euo pipefail
cd "$(dirname "$0")/../.."; W=$(mktemp -d); mkdir -p out/shots
xcodebuild build -project ios/App/App.xcodeproj -target Free -configuration Debug -sdk iphonesimulator SYMROOT="$PWD/out/sim" OBJROOT="$PWD/out/sim-obj" ARCHS=$(uname -m) CODE_SIGNING_ALLOWED=NO > out/sim.log 2>&1 || { grep -E "error:|Undefined|ld:" out/sim.log | sort -u | head -40; tail -20 out/sim.log; exit 1; }
case $(uname -m) in arm64) P=macos-arm64-v8a;; *) P=macos-64;; esac; bash scripts/xray.sh $P "$W/x" > /dev/null
W="$W" node --input-type=module -e '
import fs from "node:fs"; import { parseLink, buildConfig } from "./src/engine.js"; const W = process.env.W, id = "bbe44117-15ee-4d33-a6ff-31efc106ba0e";
fs.writeFileSync(W + "/server.json", JSON.stringify({ log: { access: W + "/access", loglevel: "warning" }, inbounds: [{ listen: "127.0.0.1", port: 18080, protocol: "vless", settings: { clients: [{ id }], decryption: "none" } }], outbounds: [{ protocol: "freedom" }] }));
fs.writeFileSync(W + "/config", JSON.stringify(buildConfig([parseLink(`vless://${id}@127.0.0.1:18080?encryption=none&security=none&type=tcp#US`)], { platform: "ios", free: true, ports: [45454, 23456] })).replace("45454", "LOCALPORT"));'
touch "$W/access"; "$W/x/xray" run -c "$W/server.json" > "$W/server.log" 2>&1 & S=$!
D=$(xcrun simctl list devices available -j | node -e 'const d=JSON.parse(require("fs").readFileSync(0)).devices,l=Object.keys(d).filter(k=>/iOS/.test(k)).sort().reverse().flatMap(k=>d[k]).filter(x=>/^iPhone/.test(x.name));console.log(l[0].udid)')
trap 'kill $S 2>/dev/null || true; xcrun simctl shutdown $D || true' EXIT
xcrun simctl boot "$D"; xcrun simctl bootstatus "$D" > /dev/null; xcrun simctl install "$D" out/sim/Debug-iphonesimulator/Free.app
B=ac.accountor.traverse.free
xcrun simctl launch "$D" $B; sleep 25; xcrun simctl io "$D" screenshot out/shots/1-app.png; xcrun simctl terminate "$D" $B
open_page() { SIMCTL_CHILD_TRAVERSE_CONFIG="$(cat "$W/config")" SIMCTL_CHILD_TRAVERSE_URL="$1" xcrun simctl launch --terminate-running-process "$D" $B; sleep "$2"; xcrun simctl io "$D" screenshot "out/shots/$3.png"; }
open_page about:blank 12 2-blank
open_page https://example.com 25 3-page; grep "example.com" "$W/access" | head -3; grep -q "example.com:443" "$W/access"
kill $S; sleep 1; open_page https://example.org 25 4-server-off
echo passed
