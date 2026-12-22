// Prints a whole-computer configuration, for the helper's own tests: node test/config.mjs [darwin|win32]
import { parseLink, buildConfig } from "../src/engine.js";
const id = "bbe44117-15ee-4d33-a6ff-31efc106ba0e", s = parseLink(`vless://${id}@1.2.3.4:443?encryption=none&flow=xtls-rprx-vision&fp=firefox&pbk=KEY&security=reality&sid=ab12&sni=www.asus.com&type=tcp#US`);
process.stdout.write(JSON.stringify(buildConfig([s, s], { platform: process.argv[2] || "darwin", whole: true, geo: false, appsMode: "skip", apps: ["/Applications/Telegram.app/"], sitesDirect: ["example.org"], ports: [23455, 23456], race: { port: 23457, pass: "x" } })));
