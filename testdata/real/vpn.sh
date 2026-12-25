#!/bin/bash
# Linux with systemd and Docker, as root: runs the real panel with real strongSwan and OpenVPN, and connects to it from
# a container the way phones and computers do. Usage: vpn.sh PANEL_BINARY XRAY_FOLDER
set -euo pipefail
A=/opt/traverse; D=/var/lib/traverse; IP=${3:-172.17.0.1}; W=$(mktemp -d); mkdir -p $A/bin; cp "$1" $A/traverse; cp "$2"/* $A/bin/
O=$($A/traverse init -data $D -port 24443 -addr $IP); PW=$(sed -n 's/.*Password  *//p' <<<"$O"); B=$(grep -o 'https://[^ ]*' <<<"$O" | head -1); B=https://127.0.0.1:24443/$(cut -d/ -f4 <<<"$B")
systemd-run -q -u traverse -p LimitNOFILE=1048576 $A/traverse serve -data $D -bin $A/bin; trap 'journalctl -u traverse -u strongswan -u "openvpn-server@*" --no-pager -n 60 | tail -80' ERR
for i in $(seq 40); do curl -ks "$B/" -o /dev/null && break; sleep .5; done
api() { curl -ksS -b $W/c -c $W/c -H 'Content-Type: application/json' -H 'X-Traverse: 1' -X "$1" "$B/api$2" ${3:+-d "$3"}; }
api POST /login "{\"name\":\"admin\",\"password\":\"$PW\"}" > $W/login; cat $W/login; echo
api POST /users '{"name":"sara","quota":0,"enabled":true}' > $W/user; cut -c1-200 $W/user; echo
for k in ikev2 openvpn-udp openvpn-tcp; do api POST /inbounds "{\"name\":\"$k\",\"kind\":\"$k\",\"enabled\":true}" | cut -c1-160; echo; done
for i in $(seq 60); do swanctl --list-conns 2>/dev/null | grep -q traverse && systemctl is-active -q openvpn-server@traverse-udp && systemctl is-active -q openvpn-server@traverse-tcp && break; sleep 3; done
swanctl --list-conns | head -20; swanctl --stats | grep -A3 -i loaded
read -r T E < <(python3 -c "
import json,glob
for f in glob.glob('$D/*.json'):
    d=json.load(open(f))
    if 'settings' in d: print(d['users'][0]['token'], d['settings']['edgePort'])")
curl -s -A 'Traverse/2.0 v2ray' "http://127.0.0.1:$E/s/$T" | base64 -d > $W/links; cut -c1-90 $W/links
python3 - $W <<'P'
import sys,urllib.parse as u,base64
W=sys.argv[1]
for l in open(W+'/links').read().split('\n'):
    p=u.urlsplit(l.replace('+app:',':')); q=u.parse_qs(p.query) # as a profile from the page, not as the app
    if p.scheme=='ikev2':
        d=base64.urlsafe_b64decode(q['ca'][0]+'==='); open(W+'/ca.pem','w').write('-----BEGIN CERTIFICATE-----\n'+base64.encodebytes(d).decode()+'-----END CERTIFICATE-----\n')
        open(W+'/swan.conf','w').write(f'''connections {{ t {{ version=2
 remote_addrs={p.hostname}
 vips=0.0.0.0
 proposals=aes256-sha256-ecp256
 local {{ auth=eap-mschapv2
 eap_id={p.username} }}
 remote {{ auth=pubkey
 id={p.hostname} }}
 children {{ net {{ remote_ts=0.0.0.0/0
 esp_proposals=aes256-sha256
 }} }} }} }}
secrets {{ eap-x {{ id={p.username}
 secret="{u.unquote(p.password)}" }} }}
'''); open(W+'/auth','w').write(p.username+'\n'+u.unquote(p.password)+'\n')
P
for f in $(curl -s -H 'Accept: text/html' "http://127.0.0.1:$E/s/$T" | grep -o '[0-9]*-[0-9]*\.ovpn' | sort -u); do curl -s "http://127.0.0.1:$E/s/$T/$f" > $W/x; if grep -q '^proto udp' $W/x; then mv $W/x $W/udp.ovpn; else mv $W/x $W/tcp.ovpn; fi; done; ls $W
if [ -n "${4:-}" ]; then cp $W/links "$4"; echo "panel ready on $IP"; exit 0; fi
docker build -q -t vpnclient - <<'F' > /dev/null
FROM ubuntu:24.04
RUN apt-get update -qq && apt-get install -y -qq charon-systemd strongswan-swanctl libcharon-extauth-plugins libcharon-extra-plugins libstrongswan-extra-plugins openvpn curl iproute2 iputils-ping >/dev/null
F
inside() { docker run --rm --dns 1.1.1.1 --privileged --device /dev/net/tun -v $W:/w vpnclient bash -c "$1"; }
echo "== IKEv2, with exactly the settings of an iPhone or Mac"
inside 'cp /w/ca.pem /etc/swanctl/x509ca/; cp /w/swan.conf /etc/swanctl/conf.d/; /usr/sbin/charon-systemd >/tmp/l 2>&1 & sleep 2; swanctl --load-all --noprompt >/dev/null; swanctl --initiate --child net >/tmp/i 2>&1 || { tail -40 /tmp/i; exit 1; }; tail -2 /tmp/i; ip a | grep -o "10\.66\.[0-9.]*"; ip route get 1.1.1.1 | head -1; curl -s -m 15 https://1.1.1.1/cdn-cgi/trace | grep ip=; curl -sS -m 20 -o /dev/null -w "name %{time_namelookup}s, download %{size_download} bytes, %{speed_download} B/s\n" "https://speed.cloudflare.com/__down?bytes=20000000"' | tee $W/ike; grep -q "10\.66\.1" $W/ike; grep -q "download 20000000" $W/ike
echo "== the Home Screen page sees the phone's session and ends it"
swanctl --terminate --ike traverse --force > /dev/null 2>&1 || true; sleep 1 # the container above left without saying so
inside "U=https://$IP:24443/s/$T; c() { curl -ksS -m 8 \"\$@\"; echo; }; c \$U/state; "'cp /w/ca.pem /etc/swanctl/x509ca/; cp /w/swan.conf /etc/swanctl/conf.d/; /usr/sbin/charon-systemd >/tmp/l 2>&1 & sleep 2; swanctl --load-all --noprompt >/dev/null; swanctl --initiate --child net >/dev/null 2>&1; c $U/state; ME=$(ip -4 -o addr show eth0 | grep -o "172[0-9.]*" | head -1); c -X POST "$U/off?ip=$ME"; sleep 3; echo "sessions left: $(swanctl --list-sas | grep -c ESTABLISHED)"; c $U/state' | tee $W/home
[ "$(grep -o '"on":[a-z]*' $W/home | tr '\n' ' ')" = '"on":false "on":true "on":false ' ]; grep -q '"ended":1' $W/home; grep -q '"secs":[1-9]' $W/home; grep -q '"addr":' $W/home; grep -q "sessions left: 0" $W/home
for p in udp tcp; do echo "== OpenVPN $p"; inside "cd /w; openvpn --config $p.ovpn --auth-user-pass auth --auth-nocache --daemon --log /tmp/l; for i in \$(seq 20); do grep -q 'Sequence Completed' /tmp/l && break; sleep 1; done; grep -E 'Sequence|ERR|AUTH' /tmp/l; ip a | grep -o '10\.66\.[0-9.]*' | head -1; curl -s -m 15 https://1.1.1.1/cdn-cgi/trace | grep ip=; curl -s -m 20 -o /dev/null -w 'download %{size_download} bytes, %{speed_download} B/s\n' 'https://1.1.1.1/cdn-cgi/trace'" | tee $W/o; grep -q "ip=" $W/o; done
echo passed
