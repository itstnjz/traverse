#!/usr/bin/env bash
# scripts/side.sh GOOS GOARCH FILE: builds side/main.go, which speaks TUIC, AnyTLS and Mieru, with mihomo's own code for them.
set -euo pipefail
V=v1.19.36; H="$(cd "$(dirname "$0")/.." && pwd)"; O="$(mkdir -p "$(dirname "$3")"; cd "$(dirname "$3")" && pwd)/$(basename "$3")"; S="${SIDE_SRC:-${RUNNER_TEMP:-/tmp}/side-src}"
if [ ! -d "$S/side" ]; then
  rm -rf "$S"; git clone -q --depth 1 -b $V https://github.com/MetaCubeX/mihomo "$S"
  # Only what the three need, so that it stays small. Everything else in this package pulls in many large libraries.
  cd "$S/adapter/outbound"; for f in *.go; do case $f in anytls.go|base.go|ech.go|jls.go|mieru.go|restls.go|shadowtls.go|tuic.go|util.go|reality.go) ;; *) rm "$f";; esac; done; mkdir "$S/side"
fi
cp "$H/side/main.go" "$S/side/main.go"; cd "$S"
CGO_ENABLED=0 GOOS=$1 GOARCH=$2 GOARM=7 go build -trimpath -ldflags "-s -w -buildid=" -o "$O" ./side; ls -la "$O"
