import test from "node:test"; import assert from "node:assert"; import { createRequire } from "node:module";
import { parseLink, buildConfig, setSide } from "../src/engine.js"; import { chain } from "../src/special.js";
const { pin, known } = createRequire(import.meta.url)("../electron/names.cjs"), id = "bbe44117-15ee-4d33-a6ff-31efc106ba0e", o = { platform: "win32", whole: true, geo: false, ports: [1, 2, 3, 4, 5] };
const look = async (n) => { if (n === "gone.example.com") throw new Error("no"); if (n === "slow.example.com") return new Promise(() => {}); return { address: n === "blocked.example.com" ? "10.10.34.35" : "203.0.113." + n.length }; };
test("servers known by name get their address before the VPN starts, and keep their name inside TLS", async () => {
  setSide(true); const l = [`vless://${id}@cdn.example.com:443?security=tls&type=ws&path=%2Fw#US`, `hysteria2://p@hy.example.com:443#US`, `ss://${btoa("aes-128-gcm:p")}@ss.example.com:80#US`, `vless://${id}@198.51.100.7:443#US`, `anytls://p@any.example.com:443#US`, `wireguard://k@wg.example.com:51820?publickey=p&address=10.0.0.2%2F32#US`, `vless://${id}@gone.example.com:443#US`, `vless://${id}@slow.example.com:443#US`, `vless://${id}@blocked.example.com:443#US`, `vless://${id}@x.example.com:80?type=xhttp#US`].map(parseLink);
  const c = buildConfig(l, o), at = (i) => { const s = c.outbounds[i].settings; return (s.vnext || s.servers || [s])[0].address; }; await pin(c, c.side, { lookup: look, ms: 50 });
  assert.equal(at(0), "203.0.113.15"); assert.equal(c.outbounds[0].streamSettings.tlsSettings.serverName, "cdn.example.com"); assert.equal(c.outbounds[0].streamSettings.wsSettings.host, "cdn.example.com");
  assert.equal(at(1), "203.0.113.14"); assert.equal(c.outbounds[1].streamSettings.tlsSettings.serverName, "hy.example.com"); assert.equal(at(2), "203.0.113.14"); assert.equal(at(3), "198.51.100.7");
  assert.equal(at(4), "127.0.0.1"); assert.equal(c.side[0].host, "203.0.113.15"); assert.equal(c.side[0].sni, "any.example.com"); assert.equal(c.outbounds[5].settings.peers[0].endpoint, "203.0.113.14:51820");
  assert.equal(at(6), "gone.example.com"); assert.equal(at(7), "slow.example.com"); assert.equal(at(8), "blocked.example.com"); assert.equal(at(9), "x.example.com");
  known.get("cdn.example.com").at = 0; const d = buildConfig([l[0]], o); await pin(d, [], { lookup: async () => { throw new Error("blocked"); }, ms: 50 }); assert.equal(d.outbounds[0].settings.vnext[0].address, "203.0.113.15", "found before, while nothing answers");
});
test("behind another server the name is left to that server", async () => {
  const [a, b] = ["in.example.com", "out.example.com"].map((h) => parseLink(`vless://${id}@${h}:443?security=tls#US`)), c = buildConfig(chain([a], [b]), o); await pin(c, [], { lookup: look }); const s = JSON.stringify(c.outbounds.map((x) => x.settings?.vnext?.[0].address)); assert.match(s, /out\.example\.com/); assert.match(s, /203\.0\.113\.14/);
});
