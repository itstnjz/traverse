#!/usr/bin/env bash
# scripts/xray.sh PLATFORM FOLDER: downloads Xray and checks it against its published checksum
set -euo pipefail
u="https://github.com/XTLS/Xray-core/releases/download/${XRAY:?}/Xray-$1.zip"; mkdir -p "$2"
curl -fsSL --retry 3 -o x.zip "$u"; curl -fsSL --retry 3 -o x.dgst "$u.dgst"
want=$(grep -iE '^SHA(2-)?256' x.dgst | grep -oiE '[0-9a-f]{64}' | tr A-F a-f); have=$( (sha256sum x.zip 2>/dev/null || shasum -a 256 x.zip) | cut -d' ' -f1)
[ -n "$want" ] && [ "$want" = "$have" ] || { echo "checksum mismatch"; exit 1; }
if command -v unzip >/dev/null; then unzip -qo x.zip -d "$2"; else 7z x -y -bso0 "-o$2" x.zip; fi; rm x.zip x.dgst; ls -la "$2"
