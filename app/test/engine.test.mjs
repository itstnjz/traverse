import test from "node:test"; import assert from "node:assert"; import { parseLink, parseSubscription, buildConfig, readMetrics, groups } from "../src/engine.js";
const B = (s) => Buffer.from(s).toString("base64"), id = "bbe44117-15ee-4d33-a6ff-31efc106ba0e", n = encodeURIComponent("Accountor.ac | US 🇺🇸 (12.4/50GB)");
const L = [
  `vless://${id}@1.2.3.4:443?encryption=none&flow=xtls-rprx-vision&fp=firefox&pbk=KEY&security=reality&sid=ab12&sni=www.asus.com&type=tcp#${n}`,
  `vless://${id}@1.2.3.4:2053?encryption=none&extra=%7B%22xmux%22%3A%7B%22maxConnections%22%3A2%7D%7D&mode=stream-one&path=%2Fabc&pbk=K&security=reality&sid=ab&sni=a.com&type=xhttp#${encodeURIComponent("X | DE 🇩🇪")}`,
  `hysteria2://${id}@[2001:db8::1]:443/?alpn=h3&obfs=salamander&obfs-password=pw&pinSHA256=AA:BB&sni=www.x.com#h`,
  "vmess://" + B(JSON.stringify({ v: "2", ps: "v 🇳🇱", add: "h.com", port: "443", id, net: "ws", host: "h.com", path: "/p", tls: "tls", sni: "h.com" })),
  `trojan://${id}@h.com:443?type=ws&path=%2Ft&host=h.com&sni=h.com&security=tls#t`,
  `ss://2022-blake3-aes-128-gcm:${encodeURIComponent("AAA==:BBB==")}@5.6.7.8:8388#s`, `ss://${B("aes-128-gcm:pw")}@5.6.7.8:1#legacy`,
];
test("links", () => {
  const [r, x, h, v, t, s, s2] = L.map(parseLink);
  assert.equal(r.country, "US"); assert.equal(r.name, "Accountor.ac | US 🇺🇸 (12.4/50GB)"); assert.equal(r.out.streamSettings.realitySettings.publicKey, "KEY"); assert.equal(r.out.settings.vnext[0].users[0].flow, "xtls-rprx-vision");
  assert.equal(x.kind, "XHTTP"); assert.deepEqual(x.out.streamSettings.xhttpSettings, { path: "/abc", mode: "stream-one", extra: { xmux: { maxConnections: 2 } } });
  assert.equal(h.host, "2001:db8::1"); assert.equal(h.out.streamSettings.tlsSettings.pinnedPeerCertSha256, "aabb"); assert.equal(h.out.streamSettings.finalmask.udp[0].settings.password, "pw"); assert.ok(h.udp);
  assert.equal(v.country, "NL"); assert.equal(v.out.streamSettings.wsSettings.path, "/p"); assert.equal(t.out.settings.servers[0].password, id);
  assert.equal(s.out.settings.servers[0].password, "AAA==:BBB=="); assert.equal(s2.out.settings.servers[0].method, "aes-128-gcm");
  for (const bad of ["", "http://x", "vless://", "vmess://zzz", "vless://a@h:99999?type=quic#x"]) assert.equal(parseLink(bad), null, bad);
});
test("subscription", () => {
  const s = parseSubscription(B(L.join("\n") + "\nnonsense"), { "Profile-Title": "base64:" + B("Accountor.ac (12.4/50GB)"), "subscription-userinfo": "upload=1; download=2; total=50; expire=99" });
  assert.equal(s.servers.length, 7); assert.equal(s.title, "Accountor.ac"); assert.equal(s.used, 3); assert.equal(s.total, 50); assert.equal(s.expire, 99);
  assert.deepEqual(groups(s.servers).map((g) => g.code), ["US", "DE", "??", "NL"]);
});
test("config", () => {
  const all = L.map(parseLink), c = buildConfig(all, { platform: "android", ports: [1, 2], ads: true, bypass: true });
  assert.equal(c.routing.balancers[0].strategy.type, "leastPing"); assert.ok(c.inbounds.some((i) => i.protocol === "tun")); assert.equal(c.routing.rules.at(-1).balancerTag, "best");
  const one = buildConfig(all.slice(0, 1), { platform: "win32", ports: [1, 2], ads: true, bypass: true, geo: false });
  assert.ok(!one.routing.balancers); assert.ok(!JSON.stringify(one).includes("geosite")); assert.equal(one.inbounds.length, 1);
  assert.ok(c.inbounds.every((i) => i.protocol === "tun" || i.listen === "127.0.0.1"));
});
test("metrics", () => assert.deepEqual(readMetrics({ stats: { outbound: { "px-0": { uplink: 5, downlink: 7 }, direct: { uplink: 9, downlink: 9 } } }, observatory: { "px-0": { alive: true, delay: 90, outbound_tag: "px-0" }, "px-1": { alive: true, delay: 40, outbound_tag: "px-1" }, "px-2": { alive: false, delay: 99999999, outbound_tag: "px-2" } } }), { up: 5, down: 7, delays: { 0: 90, 1: 40, 2: -1 }, best: 1 }));
