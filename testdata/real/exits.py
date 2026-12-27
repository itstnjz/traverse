#!/usr/bin/env python3
"""As root on Linux: a real panel, a real second location, a website, and a phone that signs in the way an iPhone does, each
in a network of its own. Checks that choosing a location moves the phone's traffic without a new connection, that Disconnect
reaches the phone, and that traffic is booked under the right kind of app. Usage: exits.py PANEL_BINARY XRAY_FOLDER"""
import base64, glob, http.cookiejar, json, os, re, shutil, ssl, subprocess, sys, tempfile, threading, time, urllib.parse, urllib.request
import os; os.environ["TRAVERSE_APART"] = "1"  # the panel is in a network of its own here, and systemd would start Xray outside of it
panel, xray = os.path.abspath(sys.argv[1]), os.path.abspath(sys.argv[2]); W = tempfile.mkdtemp(); procs = []; bad = 0
MAIN, PHONE, LOC, WEB, SITE = "203.0.113.1", "203.0.113.2", "203.0.113.3", "203.0.113.4", "45.77.12.7"
def sh(c, check=True, t=60): r = subprocess.run(c, shell=True, text=True, capture_output=True, timeout=t); assert not check or r.returncode == 0, c + "\n" + r.stdout + r.stderr; return (r.stdout + r.stderr).strip()
def ns(n, c, **k): return sh(f"ip netns exec {n} {c}", **k)
def ok(t, v, x=""):
    global bad; print("ok  " if v else "FAIL", t, "" if v else x, flush=True); bad += not v
def spawn(c, log, env=None): p = subprocess.Popen(c, stdout=open(f"{W}/{log}", "w"), stderr=subprocess.STDOUT, env={**os.environ, **(env or {})}); procs.append(p); return p
def until(f, s=30):
    end = time.time() + s
    while time.time() < end:
        try:
            v = f()
            if v: return v
        except Exception: pass
        time.sleep(.3)
def network():
    for n in ("phone", "loc", "web"): sh(f"ip netns del {n}; ip link del v{n}", False)
    sh("ip link del br9", False); time.sleep(1); sh(f"ip link add br9 type bridge; ip addr add {MAIN}/24 dev br9; ip link set br9 up; sysctl -qw net.bridge.bridge-nf-call-iptables=0 || true")
    for n, a in (("phone", PHONE), ("loc", LOC), ("web", WEB)):
        sh(f"ip netns add {n}; ip link add v{n} type veth peer name eth0 netns {n}; ip link set v{n} master br9 up"); ns(n, f"ip addr add {a}/24 dev eth0"); ns(n, "ip link set eth0 up"); ns(n, "ip link set lo up")
        os.makedirs(f"/etc/netns/{n}", exist_ok=True); open(f"/etc/netns/{n}/hosts", "w").write(f"127.0.0.1 localhost\n{SITE} www.asus.com www.gstatic.com\n")
    ns("web", f"ip addr add {SITE}/32 dev lo"); ns("web", f"ip route add default via {MAIN}"); ns("loc", f"ip route add default via {WEB}"); sh(f"ip route replace {SITE}/32 via {WEB}")
SERVER = r'''
import http.server, socket, ssl, sys, threading, time
class H(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    def do_GET(s):
        if s.path == "/drip":
            s.send_response(200); s.send_header("Content-Length", "1000000"); s.end_headers()
            for _ in range(1000):
                s.wfile.write(b"x"); s.wfile.flush(); time.sleep(.1)
        n = int(s.path[2:]) if s.path[1:2] == "n" else 0; b = b"z" * n if n else s.client_address[0].encode()
        s.send_response(200); s.send_header("Content-Length", str(len(b))); s.end_headers(); s.wfile.write(b)
    def log_message(*a): pass
def udp(port):
    u = socket.socket(socket.AF_INET, socket.SOCK_DGRAM); u.bind(("45.77.12.7", port))
    while True: d, a = u.recvfrom(2000); u.sendto(a[0].encode(), a)
for p in (9000, 443, 53): threading.Thread(target=udp, args=(p,), daemon=True).start()
t = http.server.ThreadingHTTPServer(("45.77.12.7", 443), H); c = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER); c.minimum_version = ssl.TLSVersion.TLSv1_3; c.set_alpn_protocols(["h2", "http/1.1"]); c.load_cert_chain(sys.argv[1]); t.socket = c.wrap_socket(t.socket, server_side=True, do_handshake_on_connect=False)
threading.Thread(target=t.serve_forever, daemon=True).start()
http.server.ThreadingHTTPServer(("45.77.12.7", 80), H).serve_forever()
'''
jar = http.cookiejar.CookieJar(); tls = ssl._create_unverified_context(); web = urllib.request.build_opener(urllib.request.ProxyHandler({}), urllib.request.HTTPSHandler(context=tls), urllib.request.HTTPCookieProcessor(jar))
def call(m, u, b=None, raw=False):
    r = urllib.request.Request(u, method=m, data=json.dumps(b).encode() if b is not None else None, headers={"Content-Type": "application/json", "X-Traverse": "1"})
    try: d = web.open(r, timeout=60).read()
    except urllib.error.HTTPError as e: raise Exception(f"{m} {u}: {e.code} {e.read()[:300]}")
    return d if raw else json.loads(d or b"null")
def curl(p="/", t=8): return ns("phone", f"curl -s -m {t} http://{SITE}{p}", check=False)
def udp(port=9000, to=SITE): return ns("phone", f"""python3 -c "import socket;u=socket.socket(socket.AF_INET,socket.SOCK_DGRAM);u.settimeout(4);u.connect(('{to}',{port}));u.send(b'x');print(u.recv(99).decode())" """, check=False).split("\n")[-1]
try:
    network(); open(W + "/web.py", "w").write(SERVER)
    sh(f"openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -subj /CN=www.asus.com -days 9 -keyout {W}/k -out {W}/c; cat {W}/k {W}/c > {W}/pem"); spawn(["ip", "netns", "exec", "web", sys.executable, W + "/web.py", W + "/pem"], "web.log")
    systemd = os.path.isdir("/run/systemd/system")
    P, L = W + "/panel", W + "/loc"
    o = sh(f"{panel} init -data {P} -port 24443 -addr {MAIN}"); pw = re.search(r"Password\s+(\S+)", o)[1]; base = re.search(r"https://\S+", o)[0].rstrip("/")
    join = re.search(r"acclinevpn1-\S+", ns("loc", f"{panel} init-location -data {L} -port 24444 -addr {LOC}"))[0]
    hosts = open("/etc/hosts").read(); "www.asus.com" in hosts or open("/etc/hosts", "a").write(f"{SITE} www.asus.com www.gstatic.com # traverse-test\n")
    spawn([panel, "serve", "-data", P, "-bin", xray], "panel.log"); spawn(["ip", "netns", "exec", "loc", panel, "agent", "-data", L, "-bin", xray], "loc.log")
    assert until(lambda: call("GET", base + "/", raw=True)), "the panel did not start"
    api = lambda m, p, b=None: call(m, base + "/api" + p, b)
    api("POST", "/login", {"name": "admin", "password": pw}); uid = api("POST", "/users", {"name": "sara", "quota": 0, "enabled": True}); time.sleep(1)
    sid = until(lambda: api("POST", "/servers", {"code": join, "name": "New York", "country": "us", "city": "New York"}))["id"]
    for s in (0, sid): api("POST", "/inbounds", {"server": s, "name": "Flux", "kind": "flux", "enabled": True, "target": "www.asus.com"})
    api("POST", "/inbounds", {"name": "IKEv2", "kind": "ikev2", "enabled": True})
    if not systemd: spawn(["/usr/sbin/charon-systemd"], "charon.log"); time.sleep(3); sh("swanctl --load-all --noprompt")
    api("PATCH", "/settings", {"directSub": True})
    tok = api("GET", "/users")[0]["token"]; site = f"https://{MAIN}:24443/s/{tok}"
    ok("the panel is ready", until(lambda: "traverse" in sh("swanctl --list-conns", False), 240), sh(f"tail -20 {W}/panel.log"))
    prof = call("GET", site + "/traverse.mobileconfig", raw=True).decode(); val = lambda k: re.search(f"<key>{k}</key><string>([^<]*)", prof)[1]; dev = val("LocalIdentifier")
    ca = re.search(r"<key>PayloadContent</key><data>([^<]*)", prof)[1]; os.makedirs(W + "/ph/x509ca")
    open(W + "/ph/x509ca/ca.pem", "w").write("-----BEGIN CERTIFICATE-----\n" + "\n".join(re.findall(".{1,64}", ca)) + "\n-----END CERTIFICATE-----\n")
    open(W + "/ph/swanctl.conf", "w").write(f"""connections {{ t {{ version=2
 remote_addrs={val('RemoteAddress')}
 vips=0.0.0.0, ::
 proposals=aes256-sha256-ecp256
 local {{ auth=eap-mschapv2
 id={dev}
 eap_id={val('AuthName')} }}
 remote {{ auth=pubkey
 id={val('RemoteIdentifier')} }}
 children {{ net {{ remote_ts=0.0.0.0/0, ::/0
 esp_proposals=aes256-sha256-ecp256
 }} }} }} }}
secrets {{ eap-x {{ id={val('AuthName')}
 secret="{val('AuthPassword')}" }} }}
""")
    open(W + "/ph.conf", "w").write(f"charon-systemd {{\n load_modular = yes\n plugins {{\n  include /etc/strongswan.d/charon/*.conf\n  vici {{\n   socket = unix://{W}/ph.vici\n  }}\n }}\n}}\n")
    env = {"STRONGSWAN_CONF": W + "/ph.conf", "SWANCTL_DIR": W + "/ph"}; [shutil.copy(sh(f"command -v {x}"), W) for x in ("charon-systemd", "swanctl")] # copies, since AppArmor keeps the real ones away from this folder
    spawn(["ip", "netns", "exec", "phone", W + "/charon-systemd"], "phone.log", env)
    swan = lambda a, check=False: ns("phone", f"env STRONGSWAN_CONF={W}/ph.conf SWANCTL_DIR={W}/ph {W}/swanctl {a} --uri unix://{W}/ph.vici", check=check)
    until(lambda: os.path.exists(W + "/ph.vici")); swan("--load-all --noprompt", True)
    up = lambda: "ESTABLISHED" in swan("--list-sas"); state = lambda: call("GET", f"{site}/state?d={dev}&exit={curl('/', 3)}&ip={PHONE}")
    go = lambda a: call("POST", f"{site}/go?d={dev}&to={a}", {}); ok("not connected at first", not state()["on"])
    swan("--initiate --child net", True); ok("connected", up())
    s = state(); ok("the page sees it", s["on"] and s["addr"] == MAIN and s["secs"] > 0, s); ok("traffic leaves through the main server", curl() == MAIN, curl()); ok("UDP too", udp() == MAIN, udp())
    if sh("cat /proc/net/if_inet6 2>/dev/null", False):
        l = swan("--list-sas"); ok("IPv6 goes into the VPN too, and not around it", "fd66:" in l and "::/0" in l, l)
    ok("the page is told the address that sites see", re.fullmatch(r"[\d.]+", s["out"]) and s["out"] != PHONE, s)
    a = re.search(r"#(\d+), ESTABLISHED", swan("--list-sas"))[1]
    drip = subprocess.Popen(f"ip netns exec phone curl -s -m 60 http://{SITE}/drip -o /dev/null; date +%s.%N", shell=True, stdout=subprocess.PIPE, text=True); time.sleep(1)
    t = time.time(); go(LOC); d = time.time() - t; ip = curl(); ok(f"another location: traffic leaves there after {d*1000:.0f} ms", ip == LOC, [ip, sh("iptables -t mangle -nvL TRAVERSE-EXIT", False), sh(f"tail -30 {W}/panel.log")]); ok("UDP too", udp() == LOC, udp())
    ok("what was open through the old location ended", (float(drip.communicate(timeout=70)[0]) - t) < 6)
    ok("the VPN itself never stopped", re.search(r"#(\d+), ESTABLISHED", swan("--list-sas"))[1] == a); s = state(); ok("the page shows the new location", s["on"] and s["city"] == "New York" and s["addr"] == LOC and s["out"] and s["loc"] == "US", s)
    put = lambda **k: call("POST", f"{site}/set?d={dev}", k); ok("QUIC works at first", udp(443) == LOC, udp(443)); put(noquic=True, turbo=True, dns=SITE)
    ok("QUIC is refused at once", "Refused" in udp(443), udp(443)); ok("the chosen name server answers", udp(53, "10.66.255.53") == MAIN, [udp(53, "10.66.255.53"), sh("iptables -t nat -nvL TRAVERSE-DNS", False)]); ok("Turbo still leaves at the location", all(curl() == LOC for _ in range(6)) and "30250" in sh("iptables -t mangle -nL TRAVERSE-EXIT"), sh("iptables -t mangle -nL TRAVERSE-EXIT")); ok("other UDP still works", udp() == LOC, udp()); put(); ok("QUIC is back", udp(443) == LOC, udp(443))
    n = len(curl("/n30000000", 60)); ok("a large download arrives whole", n == 30000000, n)
    drip = subprocess.Popen(f"ip netns exec phone curl -s -m 60 http://{SITE}/drip -o /dev/null; date +%s.%N", shell=True, stdout=subprocess.PIPE, text=True); time.sleep(1); t = time.time(); go(MAIN)
    ok("and back", curl() == MAIN, curl()); ok("what was open through the other location ended", (float(drip.communicate(timeout=70)[0]) - t) < 6); go(LOC); ok("and there again", curl() == LOC)
    t = time.time(); r = call("POST", f"{site}/off?d={dev}", {}); ok("Disconnect reaches the phone", r["ended"] == 1 and until(lambda: not up(), 6), [r, swan("--list-sas")]); print(f"     after {time.time()-t:.1f} s"); ok("the page sees it", until(lambda: not state()["on"], 6)); ok("nothing is left on the server", until(lambda: dev not in sh("swanctl --list-sas", False), 6), sh("swanctl --list-sas"))
    swan("--initiate --child net", True); first = [curl("/", 3) for _ in range(3)]; ok("the chosen location is used from the start", first[-1] == LOC, first); print("     first requests left through", first)
    # the message to hang up gets lost: it is repeated until the phone answers
    sh(f"iptables -I OUTPUT -d {PHONE} -p udp --sport 4500 -j DROP; iptables -I OUTPUT -d {PHONE} -p udp --sport 500 -j DROP"); call("POST", f"{site}/off?d={dev}", {}); time.sleep(2); sh(f"iptables -D OUTPUT -d {PHONE} -p udp --sport 4500 -j DROP; iptables -D OUTPUT -d {PHONE} -p udp --sport 500 -j DROP")
    ok("Disconnect on a bad network", until(lambda: not up(), 12), swan("--list-sas"))
    swan("--initiate --child net", True); w = subprocess.Popen(["stdbuf", "-oL", "swanctl", "--monitor-sa", "--raw"], stdout=subprocess.PIPE, text=True); time.sleep(1); curl(); call("POST", f"{site}/off?d={dev}", {}); time.sleep(3); w.terminate(); print("    ", w.stdout.read()[:1500])
    # the screen goes off and the phone sleeps: for almost four minutes nothing it is sent arrives, and it sends nothing
    swan("--initiate --child net", True); a = re.search(r"#(\d+), ESTABLISHED", swan("--list-sas"))[1]; block = [f"INPUT -s {PHONE}", f"OUTPUT -d {PHONE}"]; [sh(f"iptables -I {x} -j DROP") for x in block]; time.sleep(225); [sh(f"iptables -D {x} -j DROP") for x in block]
    ok("still connected after the phone slept", curl("/", 5) in (LOC, MAIN) and re.search(r"#(\d+), ESTABLISHED", swan("--list-sas"))[1] == a, [curl(), swan("--list-sas"), sh("swanctl --list-sas")])
    time.sleep(12); u = api("GET", "/users")[0]["apps"]; ok("booked as the iPhone app", u["ios"]["down"] > 30000000 and not u.get("vpn", {}).get("down") and not u.get("v2ray", {}).get("down"), u); print("    ", json.dumps(u))
except Exception as e:
    import traceback; traceback.print_exc(); bad += 1
finally:
    if bad or os.environ.get("LOGS"):
        for f in ("panel.log", "loc.log", "phone.log"): print("---", f); print(sh(f"tail -25 {W}/{f}", False)[-3500:])
        print(sh("journalctl -u strongswan --no-pager -n 60 -o cat", False)[-3500:])
        print(sh("iptables -t mangle -nvL; ip rule; ip route show table 7676; swanctl --list-sas", False)[-3500:])
    for p in reversed(procs): p.terminate()
    time.sleep(1); [p.kill() for p in procs]; sh("sed -i '/traverse-test/d' /etc/hosts", False); [sh(f"ip netns del {n}", False) for n in ("phone", "loc", "web")]; sh("ip link del br9", False); shutil.rmtree(W, True)
print("BAD" if bad else "ALL OK"); sys.exit(bool(bad))
