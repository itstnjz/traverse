#!/usr/bin/env bash
# scripts/helper.sh GOOS GOARCH FOLDER: builds the background helper. Its version changes only when it or Xray changes,
# so an app update asks for permission again only when it must.
set -euo pipefail
cd "$(dirname "$0")/../helper"
v="${XRAY:?}-$(cat *.go go.mod ../side/main.go | tr -d '\r' | (sha256sum 2>/dev/null || shasum -a 256) | cut -c1-12)"
e=""; [ "$1" = windows ] && e=.exe
CGO_ENABLED=0 GOOS=$1 GOARCH=$2 go build -trimpath -ldflags "-s -w -X main.version=$v" -o "../$3/acclinevpn-helper$e" .
ls -la "../$3/acclinevpn-helper$e"; echo "$v"
# The small program for TUIC, AnyTLS and Mieru. One that is there already is kept: it can come from another computer.
[ -f "../$3/acclinevpn-side$e" ] || bash ../scripts/side.sh "$1" "$2" "../$3/acclinevpn-side$e"
# On Windows, the program that puts updates in place. It has a window and no console.
if [ "$1" = windows ]; then cd ../apply; CGO_ENABLED=0 GOOS=windows GOARCH=$2 go build -trimpath -ldflags "-s -w -H windowsgui" -o "../$3/acclinevpn-apply.exe" .; ls -la "../$3/acclinevpn-apply.exe"; cd ../helper; fi
# On a Mac, the small tool that switches IKEv2 on and off. It is not part of the helper, so it never asks for a password.
if [ "$1" = darwin ]; then cd ../vpnctl; CGO_ENABLED=0 GOOS=darwin GOARCH=$2 go build -trimpath -ldflags "-s -w" -o "../$3/acclinevpn-ctl" .; fi
