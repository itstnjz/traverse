#!/bin/bash
# With an emulator running: installs the app and its test, and connects to the panel described in /tmp/links.
cd "$(dirname "$0")/../android/app/build/outputs/apk"; P=ac.accountor.traverse
adb install -r -g debug/app-debug.apk; adb install -r -g androidTest/debug/app-debug-androidTest.apk
adb shell appops set $P ACTIVATE_PLATFORM_VPN allow; adb shell getprop ro.build.version.release
eval "$(python3 - <<'P'
import urllib.parse as u
for l in open('/tmp/links').read().split('\n'):
    p=u.urlsplit(l)
    if p.scheme=='ikev2': print(f"H={p.hostname}; L={p.username}; W='{u.unquote(p.password)}'; C={u.parse_qs(p.query)['ca'][0]}")
P
)"
adb root > /dev/null; sleep 3; adb wait-for-device
# The WebView of these phones is from before version 117. It never lets go of a font from Google Play services, and Android
# then ends the app, and this test, when they restart. Newer WebViews are fixed; see the last step for the VPN on old ones.
adb shell "echo '_ --disable-features=AndroidDownloadableFontsMatching,PrefetchAndroidFonts' > /data/local/tmp/webview-command-line; chmod 644 /data/local/tmp/webview-command-line"
 adb logcat -G 8M; adb logcat -c
sudo sysctl -qw kernel.printk="1 4 1 7"; sudo iptables -t mangle -I PREROUTING -m policy --dir in --pol ipsec -m length --length 0:400 -j LOG --log-prefix "TUN "
sudo iptables -t mangle -I POSTROUTING -d 10.66.128.0/18 -m length --length 0:400 -j LOG --log-prefix "BACK "; sudo dmesg -C; sudo dmesg -w > /tmp/kern &
(while sleep 2; do echo "@ $(date +%T) $(sudo swanctl --list-sas 2>/dev/null | grep -E "  in |  out " | tr -s ' ' | cut -c1-60 | tr '\n' ';') ct=$(sudo sysctl -n net.netfilter.nf_conntrack_count)"; done) > /tmp/samples 2>&1 &
# When the test says so, the server stops forwarding, as a network that swallows VPN data does.
(for i in $(seq 600); do adb logcat -d -s IKETEST:V | grep -q "lets nothing through" && { sudo iptables -I FORWARD -s 10.66.128.0/18 -j DROP; break; }; sleep 1; done) &
adb shell am instrument -w -e class $P.Ikev2Test -e host "$H" -e login "$L" -e pass "$W" -e ca "$C" $P.test/androidx.test.runner.AndroidJUnitRunner | tee /tmp/out
echo "--- app"; adb logcat -d -s IKETEST:V -v time | cut -c1-900
echo "--- crash"; adb logcat -d -b crash -v time | tail -60 | cut -c1-300; adb logcat -d -v time | grep -E "ac.accountor.traverse.*(died|crash|Killing|has died)|Process: ac|am_crash|ANR in" | head; echo "--- exit"; adb shell dumpsys activity exit-info $P | head -40; adb shell ls -la /data/tombstones 2>/dev/null | tail -4; T=$(adb shell ls -t /data/tombstones 2>/dev/null | grep -v pb | head -1 | tr -d '\r'); [ -n "$T" ] && adb shell head -70 /data/tombstones/$T
D=$(adb logcat -d -v threadtime | grep -nE "Process $P .*has died|Force removing ActivityRecord.*$P|Killing .*$P" | head -1 | cut -d: -f1); [ -n "$D" ] && adb logcat -d -v threadtime | sed -n "$((D>130?D-130:1)),$((D+15))p" | cut -c1-260; echo "--- samples"; head -60 /tmp/samples; echo "--- packets $(wc -l < /tmp/kern)"
python3 - <<'P'
import re,collections
n=0; rows=[]
for l in open('/tmp/kern',errors='ignore'):
    m=re.search(r'\[ *([\d.]+)\] (TUN|BACK) .*?SRC=(\S+) DST=(\S+) LEN=(\d+).*?PROTO=(\S+)(.*)',l)
    if not m: continue
    r=m[7]; g=lambda k:(re.search(k+r'=(\d+)',r) or [0,''])[1]
    fl=''.join(x[0] for x in ('SYN','ACK','FIN','RST','PSH') if re.search(r'\b'+x+r'\b',r))
    rows.append((float(m[1]),m[2],m[3]+':'+g('SPT'),m[4]+':'+g('DPT'),m[6],fl,m[5]))
c=collections.Counter((b,s.split(':')[0] if b=='TUN' else d.split(':')[0]) for t,b,s,d,p,f,l in rows); print(c)
last=0; seg=0; k=0
for r in rows:
    if r[0]-last>1.2 or not last: seg+=1; k=0; print('gap',round(r[0]-last,1))
    last=r[0]; k+=1
    if k<40: print(*r)
P
echo "--- end"; sudo cat /proc/net/stat/nf_conntrack; sudo iptables -t raw -S; sudo iptables -t mangle -S; ip rule; sysctl net.ipv4.conf.all.rp_filter net.ipv4.conf.eth0.rp_filter
echo "--- Android"; adb logcat -d -v time | grep -iE "ikev2|IkeSession|ike:|VpnRunner|Vpn *:|xfrm|ipsec|NetworkMonitor|ConnectivityService.*vpn" | grep -v IKETEST | cut -c1-420 | grep -v "NetworkMonitor\|bandwidth" | head -20
echo "--- server"; sudo journalctl -u strongswan --no-pager -n 90 -o cat | cut -c1-300; sudo swanctl --list-sas; sudo iptables -nvL FORWARD; sudo iptables -t nat -nvL POSTROUTING; sudo cat /proc/net/xfrm_stat | grep -v " 0$"
grep -q "OK (1 test)" /tmp/out || { adb kill-server; exit 1; }
echo "--- Android ends the app: the VPN comes back"
sudo iptables -D FORWARD -s 10.66.128.0/18 -j DROP; U=$(adb shell stat -c %u /data/data/$P | tr -d '\r'); on() { adb shell ip -o link | grep -q "tun[0-9]*:"; }; pid() { adb shell pidof $P | tr -d '\r'; }
echo '{"config":"{\"log\":{\"loglevel\":\"warning\"},\"inbounds\":[{\"tag\":\"tun\",\"port\":0,\"protocol\":\"tun\",\"settings\":{\"name\":\"xray0\",\"mtu\":9000}}],\"outbounds\":[{\"protocol\":\"freedom\"}]}","title":"Frankfurt"}' > /tmp/tunnel.json
adb push /tmp/tunnel.json /data/local/tmp/ > /dev/null; adb shell "mkdir -p /data/data/$P/no_backup; cp /data/local/tmp/tunnel.json /data/data/$P/no_backup/; chown -R $U:$U /data/data/$P/no_backup; restorecon -R /data/data/$P/no_backup"
adb shell am start-foreground-service -n $P/.TunnelService -a start --ez back true; for i in $(seq 20); do on && break; sleep 1; done; on && echo "ok   the VPN is on, process $(pid)"; A=$(pid); adb shell kill -9 $A; T=$(date +%s); sleep .3; on || echo "ok   it went down with the app"
for i in $(seq 40); do on && [ "$(pid)" != "$A" ] && break; sleep 1; done; if on && [ "$(pid)" != "$A" ]; then echo "ok   back after $(($(date +%s)-T)) s, process $(pid)"; R=0; sleep 3; adb shell am startservice -n $P/.TunnelService -a stop; sleep 3; adb shell kill -9 $(pid); sleep 6; if on; then echo "FAIL it came back after the person switched it off"; R=1; else echo "ok   switched off, it stays off"; fi; else echo "FAIL it did not come back"; adb logcat -d | grep -iE "TunnelService|$P" | tail -30 | cut -c1-250; R=1; fi
kill $(jobs -p) 2>/dev/null; adb kill-server; exit $R
