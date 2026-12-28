import test from "node:test"; import assert from "node:assert"; import { parseSubscription, parseLink, buildConfig, inPlace, countryIn, choice } from "../src/engine.js";
import { modeOf, codeOf, endOf, pairOk, exitsAt, chain, onion, placesWith, remember } from "../src/special.js"; import { doorsOf } from "../src/flux.js";
const id = "bbe44117-15ee-4d33-a6ff-31efc106ba0e", B = (s) => Buffer.from(s).toString("base64"), flux = (h) => `flux://${id}@${h}:443?v=1&tcp=443,80&udp=443,53&sni=a.com&pbk=K&sid=a&name=x.com&obfs=o&pin=aa&host=${"c" + h.slice(-1)}.trycloudflare.com&path=/p#x`;
const real = (h) => `vless://${id}@${h}:2053?security=reality&pbk=K&sid=a&sni=a.com&type=tcp&flow=xtls-rprx-vision#x`, hy = (h) => `hysteria2://${id}@${h}:443?sni=a.com&pinSHA256=aa#x`;
const L = [flux("1.1.1.1"), real("1.1.1.1"), hy("1.1.1.1"), flux("2.2.2.2"), real("2.2.2.2"), real("3.3.3.3"), "ikev2://a:b@4.4.4.4?ca=AA&cn=X#x"], at = { p: [["SE", "Stockholm"], ["DE", "Berlin"], ["DE", "Frankfurt"], ["FI", ""]], i: [0, 0, 0, 1, 1, 2, 3], o: [3, 4] };
const all = parseSubscription(B(L.join("\n")), { "traverse-places": B(JSON.stringify(at)) }).servers;
test("codes", () => {
  for (const c of ["auto", "DE", "DE/Berlin", "DE|1.2.3.4", "2:SE>DE/Berlin", "2:auto>DE", "onion:auto", "obf:DE/Berlin"]) assert.equal(codeOf(modeOf(c)), c);
  assert.equal(endOf("2:SE>DE/Berlin"), "DE/Berlin"); assert.equal(countryIn("2:SE>DE/Berlin"), "DE"); assert.equal(countryIn("onion:DE"), "DE"); assert.equal(modeOf("2:broken").k, ""); assert.equal(modeOf(undefined).at, "auto");
});
test("pairs", () => {
  assert.ok(pairOk(all, "SE", "DE")); assert.ok(pairOk(all, "DE/Berlin", "DE/Frankfurt")); assert.ok(pairOk(all, "DE", "DE"), "a country with two servers"); assert.ok(pairOk(all, "auto", "SE")); assert.ok(!pairOk(all, "SE", "SE")); assert.ok(!pairOk(all, "SE", "FI"), "only IKEv2 there"); assert.ok(!pairOk(all, "SE", "US"));
  assert.deepEqual([...new Set(inPlace(all, "2:auto>SE").map((s) => s.host))], ["2.2.2.2", "3.3.3.3"], "the last server is never the first one too");
  const e = exitsAt(all, "2:SE>DE"); assert.deepEqual([...new Set(e.map((d) => d.host))], ["2.2.2.2", "3.3.3.3"]); assert.ok(e.every((d) => !d.udp)); assert.notEqual(e[0].host, e[1].host, "its servers take turns");
});
test("a chain", () => {
  const into = doorsOf(inPlace(all, "2:DE>DE").filter((s) => s.kind === "REALITY")), l = chain(into, exitsAt(all, "2:DE>DE")); assert.ok(l.length && l.every((d) => d.host !== d.through.host), "never one server twice");
  const c = buildConfig(l, { platform: "win32", ports: [1, 2], geo: false, fragment: "all" }), px = c.outbounds.filter((o) => o.tag.startsWith("px-")), into2 = c.outbounds.filter((o) => o.tag.startsWith("in-"));
  assert.ok(px.every((o) => /^in-\d+$/.test(o.streamSettings.sockopt.dialerProxy)) && into2.length === 2 && into2.every((o) => o.streamSettings.sockopt.dialerProxy === "frag"), "only the way in is cut into pieces");
  assert.ok(!JSON.stringify(c).includes('"through"')); assert.equal(c.routing.rules.at(-1).balancerTag, "best");
  const h = buildConfig(into, { platform: "win32", ports: [1, 2, 3], geo: false, hold: true, race: { port: 3, pass: "x" } }); assert.equal(h.routing.rules.at(-1).outboundTag, "block"); assert.ok(h.routing.rules.some((r) => r.inboundTag?.[0] === "race" && r.outboundTag === "px-0"));
});
test("onion", () => {
  assert.deepEqual(inPlace(all, "onion:auto").map((s) => s.host), ["2.2.2.2", "2.2.2.2"]); assert.equal(inPlace(all, "onion:SE").length, 0);
  const ways = doorsOf(inPlace(all, "onion:DE")).filter((d) => d.route === "tcp").slice(0, 2), a = buildConfig(onion(ways, "me"), { platform: "android", ports: [1, 2], dnsVia: "udp", dns: "google" });
  assert.ok(a.outbounds[0].protocol === "socks" && a.outbounds[0].streamSettings.sockopt.dialerProxy === "in-0"); assert.equal(a.dns.servers[0], "tcp://8.8.8.8", "Tor has no UDP"); assert.ok(a.fakedns && a.dns.servers.some((s) => s.address === "fakedns" && s.domains[0] === "domain:onion")); assert.ok(a.inbounds.find((i) => i.tag === "tun").sniffing.destOverride.includes("fakedns"));
  assert.ok(a.routing.rules.some((r) => r.network === "udp" && r.outboundTag === "block" && !r.port)); assert.ok(a.observatory.probeURL.startsWith("http://"));
  const plain = buildConfig(doorsOf(inPlace(all, "DE/Berlin")), { platform: "android", ports: [1, 2] }); assert.ok(!plain.fakedns && !plain.routing.rules.some((r) => r.network === "udp" && r.outboundTag === "block" && !r.port), "an ordinary connection to such a server keeps its UDP");
});
test("obfuscated", () => {
  const l = inPlace(all, "obf:SE"); assert.deepEqual(l.map((s) => s.kind), ["Flux", "REALITY"]); assert.ok(doorsOf(l).every((d) => !d.udp)); assert.ok(all[0].doors.some((d) => d.udp), "the list itself is unchanged"); assert.equal(choice(all, "obf:SE", "Hysteria2").proto, "auto"); assert.equal(choice(all, "obf:SE", "REALITY").proto, "REALITY"); assert.equal(placesWith(all, "obf").length, 5);
  const ss = parseLink(`ss://${B("aes-256-gcm:p")}@1.2.3.4:1#x`); assert.equal(inPlace([ss], "obf:auto").length, 0);
});
test("history", () => { let l = []; for (const x of ["DE", "2:SE>DE", "DE", "onion:DE"]) l = remember(l, x, 1); assert.deepEqual(l.map((x) => x.at), ["onion:DE", "DE", "2:SE>DE"]); for (let i = 0; i < 30; i++) l = remember(l, "X" + i); assert.equal(l.length, 12); });
