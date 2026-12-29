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

import { doorsOf, tries, mix, learn, keyOf, edgeAddresses } from "../src/flux.js";
const FL = (host, extra = "") => `flux://${id}@${host}:443?v=1&tcp=443%2C80&udp=443%2C53&sni=www.asus.com&pbk=K&sid=ab&fp=firefox&name=www.x.com&obfs=pw&pin=AABB&host=a.trycloudflare.com&path=%2Fp${extra}#${encodeURIComponent("Accountor.ac | DE 🇩🇪")}`;
test("flux link", () => {
  const f = parseLink(FL("1.2.3.4")), b = parseLink(FL("5.5.5.5", "&bridge=1&edge=104.16.1.1"));
  assert.equal(f.country, "DE"); assert.deepEqual(f.doors.map((d) => d.route + d.port), ["tcp443", "tcp80", "udp443", "udp53", "cdn443"]); assert.ok(!f.bridge);
  assert.equal(f.doors[1].out.settings.vnext[0].port, 80); assert.equal(f.doors[2].out.streamSettings.tlsSettings.pinnedPeerCertSha256, "aabb"); assert.equal(f.doors[4].out.streamSettings.wsSettings.path, "/p");
  assert.ok(b.bridge); assert.equal(b.doors.at(-1).host, "104.16.1.1"); assert.equal(b.doors.at(-1).out.streamSettings.tlsSettings.serverName, "a.trycloudflare.com");
  assert.equal(parseLink("flux://x@1.2.3.4:443?v=1#n"), null);
});
test("searching for an open door", async () => {
  for (const e of edgeAddresses(40)) assert.match(e.host, /^(\d{1,3}\.){3}\d{1,3}$/);
  const srv = [parseLink(FL("1.2.3.4")), parseLink(FL("5.5.5.5", "&bridge=1").replace("a.trycloudflare.com", "b.trycloudflare.com"))];
  assert.equal(mix(doorsOf(srv), 6).filter((d) => d.bridge).length, 3); // every server and route gets a turn
  // Everything is blocked except one Cloudflare address: the search finds it, and next time it comes first.
  let good, asked = 0; const ping = async (l) => { asked += l.length; good ||= l.find((x) => /^\d/.test(x.host) && !["1.2.3.4", "5.5.5.5"].includes(x.host)); return l.map((x) => (x.host === good.host && x.port === good.port ? 40 : -1)); };
  const sets = []; for await (const l of tries(srv, { ping })) sets.push(l);
  assert.ok(sets[0].every((d) => !d.found)); const hit = sets[1].find((d) => d.host === good.host); assert.ok(hit); assert.ok(asked <= 320);
  assert.equal(hit.out.settings.vnext[0].address, good.host); assert.equal(hit.out.streamSettings.wsSettings.host, hit.via);
  const memory = learn({}, sets[1], sets[1].map((d) => (d === hit ? 90 : -1))); assert.deepEqual(Object.keys(memory), [keyOf(hit)]);
  for await (const l of tries(srv, { ping, memory })) { assert.equal(l[0].host, good.host); break; }
  const all = sets.flat().map(keyOf); assert.equal(new Set(all).size, all.length); // nothing is tried twice
  assert.ok(sets.every((l) => l.length <= 16)); buildConfig(sets[0], { platform: "android", ports: [1, 2], ads: false, bypass: true });
});

import { settle } from "../src/flux.js";
test("keeping to the fastest kind of route", () => {
  const srv = [parseLink(FL("1.2.3.4")), parseLink(FL("5.5.5.5"))], d = doorsOf(srv);
  // UDP answers a little sooner, but direct REALITY is kept; UDP stays as the backup.
  const ms = d.map((x) => (x.route === "udp" ? 60 : x.route === "tcp" && x.group === 0 ? 80 : x.route === "cdn" ? 50 : -1)), s = settle(d, ms);
  assert.deepEqual(s.main.map((x) => x.route + x.port + "/" + x.group), ["tcp443/0", "tcp80/0"]); assert.equal(s.backup[0].route, "udp");
  const c = buildConfig(s.main, { platform: "android", ports: [1, 2], ads: false, bypass: false, backup: s.backup });
  assert.deepEqual(c.outbounds.map((o) => o.tag).slice(0, 3), ["px-0", "px-1", "bk-0"]); assert.equal(c.routing.balancers[0].fallbackTag, "bk-0"); assert.deepEqual(c.routing.balancers[0].selector, ["px-"]);
  assert.equal(c.inbounds[1].settings.mtu, 9000); assert.equal(c.dns.queryStrategy, "UseIPv4"); assert.equal(c.routing.rules[0].outboundTag, "dns-out");
  // When only UDP answers, UDP carries traffic.
  assert.equal(settle(d, d.map((x) => (x.route === "udp" ? 300 : -1))).main[0].route, "udp");
  assert.ok(!buildConfig(s.main, { platform: "win32", ports: [1, 2] }).outbounds.some((x) => x.tag === "dns-out"));
});
import { dnsAddress, preferRoute } from "../src/engine.js";
test("DNS and connection options", () => {
  assert.equal(dnsAddress({ dns: "google", dnsVia: "doh" }), "https://8.8.8.8/dns-query"); assert.equal(dnsAddress({ dns: "quad9", dnsVia: "tcp" }), "tcp://9.9.9.9");
  assert.equal(dnsAddress({ dns: "custom", dnsCustom: "1.2.3.4", dnsVia: "udp" }), "1.2.3.4"); assert.equal(dnsAddress({ dns: "custom", dnsCustom: "nonsense" }), "");
  const srv = parseLink(FL("1.2.3.4")), o = { platform: "android", ports: [1, 2], bypass: true, local: "shecan", quic: true, fragment: true, mux: true, dns: "adguard", dnsVia: "udp" };
  const c = buildConfig(doorsOf([srv]), o), r = c.routing.rules, cdn = c.outbounds.find((x) => x.streamSettings?.network === "ws");
  assert.equal(c.dns.servers[0], "94.140.14.14"); assert.equal(c.dns.servers[1].address, "178.22.122.100");
  assert.ok(r.some((x) => x.ip?.[0] === "178.22.122.100" && x.outboundTag === "direct")); assert.ok(r.some((x) => x.port === "443" && x.network === "udp" && x.outboundTag === "block"));
  assert.equal(cdn.streamSettings.sockopt.dialerProxy, "frag"); assert.equal(cdn.mux.enabled, true); assert.ok(c.outbounds.some((x) => x.tag === "frag"));
  const reality = c.outbounds.find((x) => x.streamSettings?.security === "reality"); assert.equal(reality.mux, undefined); assert.equal(reality.streamSettings.sockopt, undefined);
  assert.equal(r.at(-1).balancerTag, "best"); // the catch-all stays last
  assert.equal(buildConfig([srv.doors[0]], { platform: "win32", ports: [1, 2], lan: true }).inbounds[0].listen, "0.0.0.0");
  assert.equal(buildConfig([srv.doors[0]], { platform: "android", ports: [1, 2], lan: true }).inbounds[0].listen, "127.0.0.1");
  assert.deepEqual(preferRoute([srv], "udp")[0].doors.map((d) => d.route), ["udp", "udp"]); assert.equal(preferRoute([srv], "auto")[0], srv);
});

test("IKEv2 and OpenVPN entries", () => {
  const k = parseLink("ikev2://sara-m:ab%3Acd@9.9.9.9?ca=MIIB_-x&cn=A+VPN#" + encodeURIComponent("Accountor.ac | DE 🇩🇪")), o = parseLink("openvpn://sara:pw@9.9.9.9:1194?proto=tcp&file=https%3A%2F%2Fx.com%2Fs%2Ft%2F1-2.ovpn#n");
  assert.deepEqual([k.native, k.login, k.pass, k.ca, k.cn, k.country, k.port], ["ikev2", "sara-m", "ab:cd", "MIIB_-x", "A VPN", "DE", 500]);
  assert.deepEqual([o.native, o.kind, o.port, o.file], ["openvpn", "OpenVPN TCP", 1194, "https://x.com/s/t/1-2.ovpn"]); assert.equal(o.out, undefined);
  assert.equal(parseLink("ikev2://nopass@1.2.3.4#x"), null);
});

test("iPhone configuration", () => {
  const c = buildConfig(doorsOf([parseLink(FL("1.2.3.4"))]).slice(0, 8), { platform: "ios", ports: [0, 23456], ads: true, bypass: true }), text = JSON.stringify(c), r = c.routing.rules;
  assert.deepEqual(c.inbounds.map((i) => i.protocol), ["tun"]); assert.ok(!/geosite|geoip/.test(text)); assert.equal(r[0].outboundTag, "dns-out"); assert.deepEqual([r[1].ip[0], r[1].outboundTag], ["::/0", "block"]);
  assert.ok(!buildConfig([parseLink(FL("1.2.3.4")).doors[0]], { platform: "ios", ports: [0, 1], ip: "both" }).routing.rules.some((x) => x.ip?.[0] === "::/0"));
});
test("free iPhone version", () => {
  const c = buildConfig([parseLink(FL("1.2.3.4")).doors[0]], { platform: "ios", free: true, lan: true, ports: [23455, 23456] });
  assert.deepEqual(c.inbounds.map((i) => [i.protocol, i.listen, i.port]), [["mixed", "127.0.0.1", 23455]]); assert.ok(!/geosite|geoip|"tun"/.test(JSON.stringify(c)));
});
test("whole computer, split tunneling and turbo", async () => {
  const { site } = await import("../src/engine.js"), { racers } = await import("../src/flux.js"), l = ["1.1.1.1", "2.2.2.2"].map((h) => parseLink(FL(h)).doors[0]);
  assert.deepEqual(["https://www.Example.com/a?b", "*.bank.ir", "1.2.3.4", "nonsense", "a b.com", "xn--mgba3a4f16a.ir", ""].map(site), ["example.com", "bank.ir", "", "", "", "xn--mgba3a4f16a.ir", ""]);
  const c = buildConfig(l, { platform: "win32", ports: [1, 2, 3], whole: true, lanes: true, race: { port: 3, pass: "p" }, appsMode: "only", apps: ["chrome.exe"], sitesVpn: ["a.com"], sitesDirect: ["b.com"] }), r = c.routing.rules, at = (f) => r.findIndex(f);
  assert.equal(c.routing.balancers[0].strategy.type, "roundRobin"); assert.ok(c.routing.balancers[0].fallbackTag);
  assert.deepEqual(c.inbounds.map((i) => i.tag).sort(), ["local", "race", "tun"]); assert.deepEqual(r[1], { type: "field", inboundTag: ["race"], user: ["px-1"], outboundTag: "px-1" });
  assert.ok(at((x) => x.domain?.[0] === "domain:a.com") < at((x) => x.domain?.[0] === "domain:b.com")); assert.equal(r.at(-2).outboundTag, "direct"); assert.deepEqual(r.at(-3).process, ["chrome.exe"]);
  assert.ok(r.some((x) => x.port === "443" && x.network === "udp" && x.outboundTag === "block"), "no QUIC inside TCP routes");
  assert.ok(!buildConfig([{ ...l[0], udp: true }], { platform: "android", ports: [1, 2] }).routing.rules.some((x) => x.port === "443"), "QUIC allowed on UDP routes");
  assert.ok(!JSON.stringify(buildConfig(l, { platform: "win32", ports: [1, 2] })).includes('"tun"'));
  const D = [["tcp", 0], ["tcp", 0], ["udp", 0], ["cdn", 0], ["tcp", 1]].map(([route, group], i) => ({ route, group, host: "h" + i, port: i })), ms = { 0: 50, 1: 60, 2: 55, 3: 90, 4: 200 };
  assert.deepEqual(racers(D, ms), [0, 2, 4, 3]);
});
test("routes on a Mac cover every address without starting at zero", async () => {
  const { MAC_ROUTES } = await import("../src/engine.js"), v4 = MAC_ROUTES.filter((r) => !r.includes(":")).map((r) => { const [a, b] = r.split("/"), n = a.split(".").reduce((x, y) => x * 256 + +y, 0); return [n, n + 2 ** (32 - b)]; }).sort((a, b) => a[0] - b[0]);
  assert.equal(v4[0][0], 2 ** 24); assert.equal(v4.at(-1)[1], 2 ** 32); v4.slice(1).forEach((r, i) => assert.equal(r[0], v4[i][1])); assert.equal(v4.length, 16);
});

import { choice, oldChoice, inPlace } from "../src/engine.js";
test("location and protocol are separate choices", () => {
  const s = (country, kind, host = "1.1.1.1") => ({ country, kind, host, port: 1 }), all = [s("DE", "Flux"), s("DE", "IKEv2"), s("US", "Flux", "2.2.2.2"), s("US", "Flux", "3.3.3.3"), s(undefined, "XHTTP")];
  assert.equal(choice(all, "DE", "IKEv2").list.length, 1); assert.equal(choice(all, "auto", "Flux").list.length, 3); assert.equal(choice(all, "auto", "auto").list.length, 5);
  assert.deepEqual([choice(all, "US", "IKEv2").proto, choice(all, "US", "IKEv2").list.length], ["auto", 2]); // not there: automatic
  assert.equal(inPlace(all, "US|3.3.3.3").length, 1); assert.equal(inPlace(all, "??").length, 1); assert.equal(inPlace(all, "FR").length, 0);
  assert.deepEqual(oldChoice("DE|OpenVPN UDP|1.2.3.4:1194"), { sel: "DE", proto: "OpenVPN UDP" }); assert.equal(oldChoice("DE"), null); assert.equal(oldChoice("US|3.3.3.3"), null);
});

import { citiesIn, countryIn } from "../src/engine.js";
test("cities", () => {
  const places = B(JSON.stringify({ p: [["DE", "Berlin"], ["DE", "Frankfurt"], ["US", ""]], i: [0, 0, 1, 2, 2, 2, 2, 2] }));
  const all = parseSubscription(B("junk\n" + L.join("\n")), { "Traverse-Places": places }).servers;
  assert.deepEqual(all.slice(0, 3).map((s) => [s.country, s.city]), [["DE", "Berlin"], ["DE", "Frankfurt"], ["US", undefined]]); // an unreadable line does not shift the rest
  assert.equal(inPlace(all, "DE/Berlin").length, 1); assert.equal(inPlace(all, "DE").length, 2); assert.deepEqual(citiesIn(all), ["Berlin", "Frankfurt"]); assert.equal(countryIn("DE/Berlin"), "DE"); assert.equal(countryIn("US|1.2.3.4"), "US");
  assert.equal(parseSubscription(B(L[0]), { "traverse-places": "%%%" }).servers[0].country, "US");
});
test("WireGuard: read, used only when chosen", () => {
  const h = parseLink("wireguard://zy37%2BJPuPKBB2UGg%2B%2BK3IqOat%2BhrXSkbzZKL6uzxDX4%3D@9.9.9.9:51820?address=10.80.0.24%2F32&hidden=2408&mask=abc&mtu=1280&publickey=emjiUw6XOGu%2BLZJ889vyaY%2F8U%2F7YozBqgT3MJ1SgZ3s%3D#DE");
  assert.deepEqual(h.doors.map((d) => [d.port, d.out.settings.peers[0].endpoint, d.out.streamSettings?.finalmask.udp[0].settings.password]), [[2408, "9.9.9.9:2408", "abc"], [51820, "9.9.9.9:51820", undefined]]);
  assert.equal(doorsOf([h]).length, 2);
  const w = parseLink("wireguard://zy37%2BJPuPKBB2UGg%2B%2BK3IqOat%2BhrXSkbzZKL6uzxDX4%3D@9.9.9.9:51820?address=10.80.0.24%2F32%2Cfd7a%3A76%3A%3A1%3A18%2F128&mtu=1280&publickey=emjiUw6XOGu%2BLZJ889vyaY%2F8U%2F7YozBqgT3MJ1SgZ3s%3D#DE");
  assert.equal(w.kind, "WireGuard"); assert.equal(w.port, 51820);
  assert.deepEqual(w.out.settings.address, ["10.80.0.24/32", "fd7a:76::1:18/128"]); assert.equal(w.out.settings.secretKey, "zy37+JPuPKBB2UGg++K3IqOat+hrXSkbzZKL6uzxDX4="); assert.equal(w.out.settings.peers[0].endpoint, "9.9.9.9:51820");
  const other = parseLink("trojan://x@9.9.9.9:443#DE");
  assert.deepEqual(choice([w, other], "auto", "auto").list, [other]); assert.deepEqual(choice([w, other], "auto", "WireGuard"), { list: [w], proto: "WireGuard" }); assert.deepEqual(choice([w], "auto", "auto").list, [w]);
  const c = buildConfig([w], { platform: "android", ports: [1, 2] }); assert.equal(c.outbounds[0].protocol, "wireguard");
});
test("Flux through ArvanCloud", () => {
  const s = parseLink("flux://id@9.9.9.9:443?tcp=443&udp=&sni=a.com&pbk=x&sid=y&host=a.trycloudflare.com&path=%2Fabc&arvan=cdn.example.com#DE"), l = doorsOf([s], { edges: 3 }), a = l.filter((d) => d.own);
  assert.equal(a.length, 1); assert.equal(a[0].host, "cdn.example.com"); assert.equal(a[0].out.streamSettings.wsSettings.host, "cdn.example.com");
  assert.equal(l.filter((d) => d.found).length, 3); assert.ok(l.filter((d) => d.found).every((d) => d.via === "a.trycloudflare.com")); // Cloudflare's own addresses never lead to it
  const only = parseLink("flux://id@9.9.9.9:443?tcp=443&sni=a.com&pbk=x&sid=y&path=%2Fabc&arvan=cdn.example.com#DE"); assert.equal(only.doors.length, 2);
});

test("WireGuard's check needs no name", () => {
  const wg = parseSubscription("wireguard://" + encodeURIComponent("a".repeat(43) + "=") + "@1.2.3.4:51820?publickey=" + encodeURIComponent("b".repeat(43) + "=") + "&address=10.0.0.2/32#US").servers, c = buildConfig(wg, { platform: "android", ports: [1, 2, 3] });
  assert.equal(c.outbounds[0].protocol, "wireguard"); assert.match(c.observatory.probeURL, /^https:\/\/[\d.]+\//); assert.equal(c.outbounds[0].targetStrategy, "UseIPv4");
});

test("IPv6 of browsers goes on by name when the whole computer is covered", () => {
  const c = buildConfig([parseLink(FL("1.2.3.4")).doors[0]], { platform: "win32", whole: true, ports: [1, 2, 3], appsMode: "skip", apps: ["a"] }), r = c.routing.rules, i = r.findIndex((x) => x.outboundTag === "six");
  assert.ok(i >= 0 && r[i + 1].outboundTag === "block" && r[i + 1].ip[0] === "::/0" && !r[i + 1].inboundTag); assert.ok(r.some((x) => x.process && x.inboundTag.includes("six")));
  const o = c.outbounds.find((x) => x.tag === "six"); assert.equal(o.protocol, "loopback"); assert.ok(!o.settings.sniffing.routeOnly);
  assert.ok(!buildConfig([parseLink(FL("1.2.3.4")).doors[0]], { platform: "win32", ports: [1, 2, 3] }).outbounds.some((x) => x.tag === "six"));
});
import { plans } from "../src/flux.js";
test("when a network closes the usual ways, the others are tried by themselves", () => {
  const u = [["a"]], x = ["w"]; assert.deepEqual(plans(u, x).map((p) => p.k), ["usual0", "asked", "cut"]); assert.deepEqual(plans(u, []).map((p) => p.k), ["usual0", "cut"]); assert.deepEqual(plans(u, x, { fragment: true }).map((p) => p.k), ["usual0", "asked"]);
  assert.deepEqual(plans(u, x, { last: { k: "cut", at: Date.now() } }).map((p) => p.k), ["cut", "usual0", "asked"]); assert.equal(plans(u, x, { last: { k: "cut", at: 1 } })[0].k, "usual0"); assert.equal(plans(u, [], { last: { k: "asked", at: Date.now() } })[0].k, "usual0");
  const c = buildConfig([parseLink(FL("1.2.3.4")).doors[0]], { platform: "android", ports: [1, 2, 3], fragment: "all" }); assert.equal(c.outbounds[0].streamSettings.security, "reality"); assert.equal(c.outbounds[0].streamSettings.sockopt.dialerProxy, "frag"); assert.ok(c.outbounds.some((x) => x.tag === "frag"));
});
test("an undisguised route has to be clearly quicker", async () => {
  const { settle } = await import("../src/flux.js"), D = [{ group: 0, route: "tcp", out: { protocol: "shadowsocks" } }, { group: 1, route: "tcp", out: { protocol: "vless", streamSettings: { security: "reality" } } }];
  assert.equal(settle(D, [100, 150]).main[0], D[1]); assert.equal(settle(D, [100, 250]).main[0], D[0]);
});
