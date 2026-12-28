#!/bin/bash
# On a GitHub machine: a real panel and a second location for the emulator, and the subscription link in /tmp/sub.
set -e
sh web/build.sh > /dev/null; CGO_ENABLED=0 go build -o /tmp/panel .; (cd app; bash scripts/xray.sh linux-64 /tmp/x > /dev/null)
curl -fsSL https://github.com/MetaCubeX/mihomo/releases/download/v1.19.36/mihomo-linux-amd64-compatible-v1.19.36.gz | gunzip > /tmp/x/mihomo; chmod +x /tmp/x/mihomo
# two servers, each with an address of its own, and Tor for one of them
sudo ip netns add loc; sudo ip link add v0 type veth peer name eth0 netns loc; sudo ip addr add 45.77.12.7/24 dev v0; sudo ip link set v0 up; for c in "addr add 45.77.12.8/24 dev eth0" "link set eth0 up" "link set lo up" "route add default via 45.77.12.7"; do sudo ip netns exec loc ip $c; done
sudo mkdir -p /etc/netns/loc; echo "nameserver 1.1.1.1" | sudo tee /etc/netns/loc/resolv.conf > /dev/null; sudo sysctl -qw net.ipv4.ip_forward=1; sudo iptables -t nat -A POSTROUTING -s 45.77.12.8 ! -d 45.77.12.0/24 -j MASQUERADE; sudo iptables -I FORWARD -i v0 -j ACCEPT; sudo iptables -I FORWARD -o v0 -j ACCEPT
sudo apt-get update -qq > /dev/null 2>&1 || true; sudo apt-get install -y -qq tor > /dev/null; sudo systemctl disable --now tor tor@default 2> /dev/null || true
/tmp/panel init -data /tmp/p -port 24443 -addr 45.77.12.7 > /tmp/said; nohup /tmp/panel serve -data /tmp/p -bin /tmp/x > /tmp/panel.log 2>&1 &
sudo ip netns exec loc /tmp/panel init-location -data /tmp/l -port 24444 -addr 45.77.12.8 | grep -o 'acclinevpn1-[^ ]*' > /tmp/join; sudo ip netns exec loc env TRAVERSE_APART=1 nohup /tmp/panel agent -data /tmp/l -bin /tmp/x > /tmp/loc.log 2>&1 &
sleep 4; cat > /tmp/a.mjs <<'X'
import fs from "node:fs"; process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0"; const s = fs.readFileSync("/tmp/said", "utf8"), base = /https:\/\/\S+/.exec(s)[0].replace(/\/$/, ""); let c = "";
const api = async (m, p, b) => { const r = await fetch(base + "/api" + p, { method: m, headers: { "content-type": "application/json", "x-traverse": "1", cookie: c }, body: b && JSON.stringify(b) }); c = r.headers.get("set-cookie")?.split(";")[0] || c; const j = await r.json().catch(() => null); if (r.status !== 200) console.log(p, r.status, j); return j; };
await api("POST", "/login", { name: "admin", password: /Password\s+(\S+)/.exec(s)[1] }); await api("PATCH", "/settings", { directSub: true }); await api("POST", "/users", { name: "sara", enabled: true });
for (const kind of ["reality", "hysteria2", "ss2022", "vmess-tcp", "wireguard", "tuic", "anytls", "mieru"]) await api("POST", "/inbounds", { name: kind, kind, enabled: true });
await api("PATCH", "/servers/0", { country: "de", city: "Berlin" }); const two = (await api("POST", "/servers", { code: fs.readFileSync("/tmp/join", "utf8").trim(), name: "New York", country: "us", city: "New York" })).id; for (const kind of ["reality", "reality-xhttp"]) await api("POST", "/inbounds", { server: two, name: kind, kind, enabled: true });
await api("PATCH", "/servers/" + two, { onion: true }); let t; for (let i = 0; i < 120 && (t = (await api("GET", "/state")).servers.find((v) => v.id === two).tor).state !== "ready"; i++) await new Promise((r) => setTimeout(r, 1000)); console.log("Tor:", JSON.stringify(t));
fs.writeFileSync("/tmp/sub", `http://45.77.12.7:24443/s/${(await api("GET", "/users"))[0].token}`); await new Promise((r) => setTimeout(r, 5000));
X
node /tmp/a.mjs 2>&1 | grep -v Warning; cat /tmp/sub | cut -c1-40; tail -3 /tmp/panel.log; tail -5 /tmp/loc.log
