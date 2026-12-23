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
adb logcat -c
# When the test says so, the server stops forwarding, as a network that swallows VPN data does.
(for i in $(seq 600); do adb logcat -d -s IKETEST:V | grep -q "lets nothing through" && { sudo iptables -I FORWARD -s 10.66.128.0/18 -j DROP; break; }; sleep 1; done) &
adb shell am instrument -w -e class $P.Ikev2Test -e host "$H" -e login "$L" -e pass "$W" -e ca "$C" $P.test/androidx.test.runner.AndroidJUnitRunner | tee /tmp/out
echo "--- app"; adb logcat -d -s IKETEST:V -v time | cut -c1-900
echo "--- Android"; adb logcat -d -v time | grep -iE "ikev2|IkeSession|ike:|VpnRunner|Vpn *:|xfrm|ipsec|NetworkMonitor|ConnectivityService.*vpn" | grep -v IKETEST | cut -c1-420 | head -150
echo "--- server"; sudo journalctl -u strongswan --no-pager -n 90 -o cat | cut -c1-300; sudo swanctl --list-sas; sudo iptables -nvL FORWARD; sudo iptables -t nat -nvL POSTROUTING; sudo cat /proc/net/xfrm_stat | grep -v " 0$"
grep -q "OK (1 test)" /tmp/out
