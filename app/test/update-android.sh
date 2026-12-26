#!/bin/bash
# With an emulator running: 2.7.0 updates itself to 2.7.1 and then to 2.7.2, and sets a fake location. Files are in app/out.
cd "$(dirname "$0")/../out"; P=ac.accountor.traverse; T=$P.test/androidx.test.runner.AndroidJUnitRunner; bad=0; API=$(adb shell getprop ro.build.version.sdk | tr -d '\r')
cat > list.mjs <<'X'
import fs from "fs"; import crypto from "crypto"; const [v, key, dir] = process.argv.slice(2); fs.mkdirSync(dir, { recursive: true });
const one = (from, name) => { if (!fs.existsSync(from)) return; const b = fs.readFileSync(from); fs.writeFileSync(dir + "/" + name, b); return { version: v, name, size: b.length, sha256: crypto.createHash("sha256").update(b).digest("hex"), parts: [name] }; };
const data = JSON.stringify({ version: v, notes: { en: "Test" }, files: { android: one(v + ".apk", "AcclineVPN.apk"), "android-patch": one(v + ".patch", "AcclineVPN.patch") } });
fs.writeFileSync(dir + "/latest.json", JSON.stringify({ data, sig: crypto.sign("sha256", Buffer.from(data), fs.readFileSync(key, "utf8")).toString("base64") }));
X
openssl genrsa -out other.pem 2048 2> /dev/null; mkdir -p www; cat > web.py <<'X'
import http.server, os, re, sys
class H(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    def do_GET(self):
        p = "www/" + self.path.split("?")[0].lstrip("/"); r = re.match(r"bytes=(\d+)-(\d*)", self.headers.get("Range") or "")
        if not os.path.isfile(p): self.send_response(404 if len(p) > 4 else 200); self.send_header("Content-Length", "0"); self.end_headers(); return
        b = open(p, "rb").read(); n = len(b); self.send_response(206 if r else 200)
        if r: a = int(r[1]); z = min(n - 1, int(r[2] or n - 1)); self.send_header("Content-Range", f"bytes {a}-{z}/{n}"); b = b[a:z + 1]
        self.send_header("Content-Length", str(len(b))); self.end_headers(); self.wfile.write(b)
    def log_message(self, *a): print(self.path, flush=True)
http.server.ThreadingHTTPServer(("", 8077), H).serve_forever()
X
python3 web.py > web.log 2>&1 & WEB=$!
for i in $(seq 1 40); do curl -s -o /dev/null http://127.0.0.1:8077/ && adb shell "toybox nc -z -w 2 10.0.2.2 8077 2>/dev/null || ping -c 1 -W 2 10.0.2.2 > /dev/null" && break; sleep 2; done
ver() { adb shell dumpsys package $P | grep -m1 versionName | tr -d '\r' | sed 's/.*=//'; }
adb install -r -g 2.7.0.apk; adb install -r -g test.apk; adb logcat -c
for v in 2.7.1 2.7.2; do
  rm -f www/app/*; echo "== $v" >> web.log; node list.mjs 2.7.2 other.pem www/forged; node list.mjs $v key.pem www/app
  timeout 120 adb shell am instrument -w -e class $P.UpdateTest#update -e base http://10.0.2.2:8077/ $T | tail -12; sleep 40 # Android allows one silent update every 30 seconds
  [ "$(ver)" = $v ] && echo "ok   updated itself to $v" || { echo "FAIL still $(ver)"; bad=1; }
done
adb logcat -d -s UPTEST:V -v time | cut -c1-200
sed -n '/== 2.7.2/,$p' web.log | grep -o '/app/Accline[^ ]*' | sort | uniq -c; sed -n '/== 2.7.2/,$p' web.log | grep -q "AcclineVPN.apk" && { echo "FAIL the complete file was downloaded"; bad=1; } || echo "ok   only the changes were downloaded"
N=$(adb logcat -d -s UPTEST:V | grep -c 'Android asks'); [ $API -lt 31 ] || { [ $N = 0 ] && echo "ok   Android 12+ asked nothing more" || { echo "FAIL Android asked $N times"; bad=1; }; }
adb shell dumpsys notification --noredact 2> /dev/null | grep -m2 "AcclineVPN was updated"
adb shell appops set $P android:mock_location allow
(timeout 60 adb shell am instrument -w -e class $P.UpdateTest#location $T > geo.txt) & sleep 9; adb shell dumpsys location > loc.txt; grep -iE "last location=|last mock|Location\[(gps|network|fused)" loc.txt | head -8 | cut -c1-160
grep -qE "52\.5(1|2)[0-9]*,13\.40" loc.txt && echo "ok   apps see Berlin" || { echo "FAIL no fake location"; bad=1; }
sleep 12; cat geo.txt; grep -q "OK (1 test)" geo.txt || bad=1
openssl req -x509 -newkey rsa:2048 -nodes -days 9 -subj /CN=localhost -keyout tk.pem -out tc.pem 2> /dev/null; PIN=$(openssl x509 -in tc.pem -outform der | sha256sum | cut -c1-64)
python3 -c "import http.server,ssl;s=http.server.ThreadingHTTPServer(('',8078),http.server.SimpleHTTPRequestHandler);c=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER);c.load_cert_chain('tc.pem','tk.pem');s.socket=c.wrap_socket(s.socket,server_side=True);s.serve_forever()" > /dev/null 2>&1 & WEB2=$!; sleep 2
timeout 60 adb shell am instrument -w -e class $P.UpdateTest#pin -e pin $PIN $T > pin.txt; grep -q "OK (1 test)" pin.txt && echo "ok   only the known certificate is accepted" || { cat pin.txt; echo "FAIL pin"; bad=1; }; kill $WEB2
adb shell wm size 1080x1920; adb shell wm density 420; sleep 4; adb logcat -c; (timeout 260 adb shell am instrument -w -e class $P.UpdateTest#card -e card $(base64 -w0 ../test/card.json) $T > card.txt) & CT=$!
for i in $(seq 1 75); do adb logcat -d -s UPTEST:V | grep -q SHOW && break; sleep 2; done
adb shell cmd statusbar expand-notifications; sleep 3; adb exec-out screencap -p > s1.png; sleep 7; adb exec-out screencap -p > s2.png; wait $CT
adb logcat -d -s UPTEST:V | tail -3 | cut -c1-160; cat card.txt | head -20; grep -q "OK (1 test)" card.txt && echo "ok   notification shown, hidden and removed" || { echo "FAIL notification"; bad=1; }
adb shell cmd statusbar collapse; adb shell cmd notification snooze --for 1 x > /dev/null 2>&1; timeout 150 adb shell am instrument -w -e class $P.UpdateTest#globe $T > globe.txt; grep -q "OK (1 test)" globe.txt && echo "ok   the planet is drawn" || { head -20 globe.txt; echo "FAIL globe"; bad=1; }; adb logcat -d -s UPTEST:V | grep "globe:"; adb logcat -d -s UPGLOBE:V | grep -o "UPGLOBE.*" | sed "s/.*: /GLOBE /"; adb logcat -d | grep -iE "chromium.*(shader|webgl|ERROR)" | head -5
timeout 330 adb shell am instrument -w -e class $P.UpdateTest#alerts $T > alerts.txt; grep -q "OK (1 test)" alerts.txt && echo "ok   interruptions are told in a notification" || { head -20 alerts.txt; echo "FAIL alerts"; bad=1; }; adb logcat -d -s UPTEST:V | grep "alert '" | cut -c1-160
python3 -m pip -q install pillow --break-system-packages 2>/dev/null; for n in 1 2; do python3 -c "from PIL import Image;i=Image.open('s$n.png').convert('RGB');i=i.crop((0,i.height//5,i.width,i.height*17//20));i.thumbnail((720,1000));i.save('s$n.jpg',quality=62)"; echo "IMG$n $(base64 -w0 s$n.jpg)"; done
adb logcat -d -s UPICON:V | grep -o 'UPICON.*' | sed 's/.*: /ICON /'; adb logcat -d -b crash | tail -30; kill $WEB; adb kill-server; exit $bad
