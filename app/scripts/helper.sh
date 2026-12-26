#!/usr/bin/env bash
# scripts/helper.sh GOOS GOARCH FOLDER: builds the background helper. Its version changes only when it or Xray changes,
# so an app update asks for permission again only when it must.
set -euo pipefail
cd "$(dirname "$0")/../helper"
v="${XRAY:?}-$(cat *.go go.mod | tr -d '\r' | (sha256sum 2>/dev/null || shasum -a 256) | cut -c1-12)"
e=""; [ "$1" = windows ] && e=.exe
CGO_ENABLED=0 GOOS=$1 GOARCH=$2 go build -trimpath -ldflags "-s -w -X main.version=$v" -o "../$3/acclinevpn-helper$e" .
ls -la "../$3/acclinevpn-helper$e"; echo "$v"
# On a Mac, the small tool that switches IKEv2 on and off. It is not part of the helper, so it never asks for a password.
if [ "$1" = darwin ]; then cd ../vpnctl; CGO_ENABLED=0 GOOS=darwin GOARCH=$2 go build -trimpath -ldflags "-s -w" -o "../$3/acclinevpn-ctl" .; fi
