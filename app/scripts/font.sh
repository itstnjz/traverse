#!/usr/bin/env bash
# scripts/font.sh lock CERT.pem   encrypts app/fonts/* into app/fonts.enc, for the holder of the release key only
# scripts/font.sh open            opens it again; K is the keystore in base64 and P its password
# The font is licensed and this repository is public, so the files themselves are never committed.
set -euo pipefail; cd "$(dirname "$0")/.."; T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
if [ "$1" = lock ]; then tar -cf "$T/f" fonts; openssl cms -encrypt -binary -aes-256-cbc -outform DER -in "$T/f" -out fonts.enc "$2"; ls -la fonts.enc; exit; fi
[ -n "${K:-}" ] || { echo "::warning::No release key, so Persian is set in Vazirmatn."; exit 0; }
[ -f fonts.enc ] || exit 0
echo "$K" | base64 -di > "$T/k"; export Q=$(openssl rand -hex 16)
keytool -importkeystore -srckeystore "$T/k" -srcstorepass:env P -srcalias traverse -destkeystore "$T/k12" -deststoretype pkcs12 -deststorepass:env Q 2> /dev/null
openssl pkcs12 -in "$T/k12" -passin env:Q -nocerts -nodes 2> /dev/null | openssl pkey > "$T/key"
openssl cms -decrypt -binary -inform DER -in fonts.enc -inkey "$T/key" -out "$T/f"; tar -xf "$T/f"; ls fonts
