#!/bin/sh
# Builds the interface into web/dist. Needs Node 18 or later.
set -e
cd "$(dirname "$0")"
[ -d node_modules ] || npm ci
rm -rf dist; mkdir -p dist/assets/flags
cp node_modules/@fontsource-variable/geist/files/geist-latin-wght-normal.woff2 dist/assets/geist.woff2
cp node_modules/@fontsource-variable/onest/files/onest-latin-wght-normal.woff2 dist/assets/onest.woff2 # the customer page
cp node_modules/@fontsource-variable/vazirmatn/files/vazirmatn-arabic-wght-normal.woff2 dist/assets/vazir.woff2
cp node_modules/country-flag-icons/3x2/??.svg dist/assets/flags/
npx esbuild src/app.jsx --bundle --minify --target=es2020 --jsx-factory=h --jsx-fragment=Fragment --outfile=dist/assets/app.js
npx esbuild src/app.css --bundle --minify --external:*.woff2 --outfile=dist/assets/app.css
npx esbuild page/page.js --bundle --minify --target=es2020 --outfile=dist/page.js # the customer page
npx esbuild page/page.css --minify --outfile=dist/page.css
cp page/earth.webp dist/assets/earth.webp
npx esbuild src/qr.js --bundle --minify --target=es2017 --outfile=dist/qr.js
cp src/index.html dist/index.html
