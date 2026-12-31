#!/bin/sh
# Builds the interface into web/dist. Needs Node 18 or later.
set -e
cd "$(dirname "$0")"
[ -d node_modules ] || npm ci
rm -rf dist; mkdir -p dist/assets/flags
cp node_modules/@fontsource-variable/vazirmatn/files/vazirmatn-arabic-wght-normal.woff2 dist/assets/vazir.woff2
cp node_modules/@fontsource-variable/inter/files/inter-latin-opsz-normal.woff2 dist/assets/inter.woff2
cp node_modules/country-flag-icons/3x2/??.svg dist/assets/flags/
node ../app/scripts/boot.mjs
npx esbuild src/app.jsx --bundle --minify --target=es2020 --jsx-factory=h --jsx-fragment=Fragment --outfile=dist/assets/app.js
npx esbuild src/app.css --bundle --minify --external:*.woff2 --outfile=dist/assets/app.css
npx esbuild page/page.js --bundle --minify --target=es2020 --outfile=dist/page.js # the customer page
npx esbuild page/page.css --minify --outfile=dist/page.css
cp page/*.webp page/*.png dist/assets/
npx esbuild src/qr.js --bundle --minify --target=es2017 --outfile=dist/qr.js
W=$(cat dist/assets/app.js dist/assets/app.css | sha256sum | cut -c1-10); sed "s/assets\/app\.js/&?v=$W/;s/assets\/app\.css/&?v=$W/" src/index.html > dist/index.html # a browser keeps them until they change
# The app itself, for the iPhone's Home Screen (home.go). It has its own Preact, the version that the apps are built with.
mkdir -p dist/home/flags dist/home/earth; cp dist/assets/vazir.woff2 dist/home/; cp node_modules/country-flag-icons/1x1/??.svg dist/home/flags/; cp ../app/assets/earth/*.png dist/home/earth/
V=$(node -p 'require("../app/package.json").version')
node -e 'process.stdout.write(JSON.stringify({version:require("../app/package.json").version,notes:require("../app/RELEASE.json")}))' > dist/home/ver.json
npx esbuild ../app/src/clip.jsx --bundle --minify --target=es2020,safari15 --jsx-factory=h --jsx-fragment=Fragment --alias:preact=preact-app --alias:@capacitor/core=./src/no-capacitor.js --alias:jsqr=./src/no-scan.js --alias:qrcode-generator=./src/no-scan.js "--define:__VERSION__=\"$V\"" --outfile=dist/home/app.js
[ -n "$NO_OBFUSCATE" ] || node ../app/scripts/obf.mjs dist/home/app.js 2>/dev/null && echo "home app obfuscated" || echo "home app shipped minified (obfuscator unavailable)"
npx esbuild ../app/src/app.css --bundle --minify --target=safari15 "--external:*.woff2" --outfile=dist/home/app.css
printf '%s' '@font-face{font-family:Kalameh;src:url(./kalameh-400.ttf) format("truetype");font-weight:400;font-display:swap;unicode-range:U+0600-06FF,U+0750-077F,U+200C-200E,U+2010-2011,U+FB50-FDFF,U+FE80-FEFC}' >> dist/home/app.css # sent by the panel, see font() in sub.go
node ../ext/build.mjs # the Chrome and Firefox extensions
