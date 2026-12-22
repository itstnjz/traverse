#!/bin/bash
# macOS only, needs sudo: sends real traffic through the iPhone's Xray library and configuration, to an Xray server on this computer.
set -euo pipefail
cd "$(dirname "$0")/../.."; W=$(mktemp -d)
S=$(find ios/App/LibXray.xcframework -maxdepth 1 -type d -name 'macos*'); A=$(find "$S" \( -name '*.a' -o -name LibXray \) -type f | head -1); echo "$A"
clang -o "$W/tunnel" test/tunnel/tunnel.c "$A" -framework Security -framework CoreFoundation -lresolv
case $(uname -m) in arm64) P=macos-arm64-v8a;; *) P=macos-64;; esac; bash scripts/xray.sh $P "$W/x" > /dev/null
W="$W" node --input-type=module -e '
import fs from "node:fs"; import { parseLink, buildConfig } from "./src/engine.js"; const W = process.env.W, id = "bbe44117-15ee-4d33-a6ff-31efc106ba0e", ports = [...Array(8)].map((_, i) => 18080 + i);
const sniffing = { enabled: true, destOverride: ["tls", "http"] };
fs.writeFileSync(W + "/server.json", JSON.stringify({ inbounds: ports.map((port) => ({ listen: "127.0.0.1", port, protocol: "vless", settings: { clients: [{ id }], decryption: "none" }, sniffing })), outbounds: [{ protocol: "freedom", settings: { domainStrategy: "UseIPv4" } }] }));
const c = buildConfig(ports.map((p) => parseLink(`vless://${id}@127.0.0.1:${p}?encryption=none&security=none&type=tcp#US`)), { platform: "ios", ports: [0, 23456], ads: true, bypass: true });
c.env = { "xray.tun.fd": "TUNFD" }; fs.writeFileSync(W + "/request.json", JSON.stringify({ apiVersion: 3, method: "runXray", payload: { xrayJson: JSON.stringify(c) } }));'
"$W/x/xray" run -c "$W/server.json" > "$W/server.log" 2>&1 & SERVER=$!
# The iPhone build of the library limits Go to 30 MB by itself; here the same limits come from outside.
sudo env GOGC=10 GOMEMLIMIT=30MiB "$W/tunnel" "$W/request.json" > "$W/log" 2>&1 & sleep 4
trap 'cat "$W/log"; sudo pkill -f "$W/tunnel" || true; kill $SERVER || true' EXIT
T=$(sed -n 's/^tunnel //p' "$W/log"); [ -n "$T" ]; PID=$(pgrep -f "^$W/tunnel")
sudo ifconfig "$T" 172.19.0.1 172.19.0.2 mtu 1500 up; sudo route -q add -net 198.18.0.0/15 -interface "$T" > /dev/null
get() { curl -4 -sS -m 60 -o /dev/null -w '%{http_code} %{size_download} bytes, %{speed_download} B/s\n' --resolve speed.cloudflare.com:443:198.18.0.1 "https://speed.cloudflare.com/__down?bytes=$1"; }
echo "name lookup through the tunnel:"; dig +time=5 +tries=2 +short @198.18.0.2 example.com A | tee "$W/dns"; grep -qE '^[0-9.]+$' "$W/dns"
echo "one download:"; get 25000000 | tee "$W/one"; grep -q '^200 25000000' "$W/one"
echo "twelve at once:"; J=(); for n in $(seq 12); do get 10000000 > "$W/many.$n" & J+=($!); done; for j in "${J[@]}"; do wait "$j"; done; cat "$W"/many.* | sort | uniq -c | head -12; [ "$(cat "$W"/many.* | grep -c '^200 10000000')" = 12 ]
sleep 16; curl -sS -m 5 http://127.0.0.1:23456/debug/vars | grep -o '"alive":[a-z]*' | sort | uniq -c
sudo kill -USR1 "$PID"; sleep 4; echo "after starting afresh:"; get 5000000 | tee "$W/two"; grep -q '^200 5000000' "$W/two"
sudo kill -TERM "$PID"; sleep 2; echo passed
