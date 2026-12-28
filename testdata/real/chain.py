#!/usr/bin/env python3
"""As root on Linux: a real panel, a real second location, a website and a customer's device, each in a network of its own.
Checks Double VPN, Onion over VPN and the obfuscated servers with the app's own configurations: every way in, where the traffic
comes out, that nothing goes around, and what the panel books. Usage: chain.py PANEL_BINARY XRAY_FOLDER SIDE_PROGRAM"""
import base64, glob, http.cookiejar, json, os, re, shutil, ssl, subprocess, sys, tempfile, threading, time, urllib.parse, urllib.request
import os; os.environ["TRAVERSE_APART"] = "1"  # the panel is in a network of its own here, and systemd would start Xray outside of it
panel, xray, side = [os.path.abspath(x) for x in sys.argv[1:4]]; W = tempfile.mkdtemp(); procs = []; bad = 0
MAIN, PHONE, LOC, WEB, SITE = "45.77.13.1", "45.77.13.2", "45.77.13.3", "45.77.13.4", "45.77.12.7"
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
TOR = r'''#!/usr/bin/env python3
# Stands in for Tor where its network cannot be reached: the same SOCKS door, the same log, and one invented .onion name.
import re, socket, struct, sys, threading
rc = open(sys.argv[sys.argv.index("-f") + 1]).read(); port = int(re.search(r"SocksPort 127.0.0.1:(\d+)", rc)[1]); log = re.search(r"notice file (.+)", rc)[1]
def full(c, n):
    b = b""
    while len(b) < n:
        x = c.recv(n - len(b))
        if not x: raise EOFError
        b += x
    return b
def pipe(a, b):
    try:
        while True:
            d = a.recv(65536)
            if not d: break
            b.sendall(d)
    except OSError: pass
    for x in (a, b):
        try: x.shutdown(2)
        except OSError: pass
def one(c):
    try:
        v, n = full(c, 2); m = full(c, n); assert 2 in m; c.sendall(b"\x05\x02"); full(c, 1); u = full(c, full(c, 1)[0]); full(c, full(c, 1)[0]); c.sendall(b"\x01\x00")
        _, cmd, _, t = full(c, 4); assert cmd == 1
        h = socket.inet_ntoa(full(c, 4)) if t == 1 else full(c, full(c, 1)[0]).decode(); p = struct.unpack(">H", full(c, 2))[0]
        open(log, "a").write(f"asked {h}:{p} as {u.decode()}\n")
        s = socket.create_connection(("45.77.12.7" if h == "hidden.onion" else h, p), 5); c.sendall(b"\x05\x00\x00\x01" + bytes(6)); threading.Thread(target=pipe, args=(s, c), daemon=True).start(); pipe(c, s)
    except Exception as e: open(log, "a").write(f"bad {e!r}\n"); c.close()
l = socket.socket(); l.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1); l.bind(("127.0.0.1", port)); l.listen(50); open(log, "a").write("Bootstrapped 45% (loading)\nBootstrapped 100% (done): Done\n")
while True: threading.Thread(target=one, args=(l.accept()[0],), daemon=True).start()
'''
try:
    network(); open(W + "/web.py", "w").write(SERVER); open(W + "/tor", "w").write(TOR); os.chmod(W + "/tor", 0o755)
    os.environ["TRAVERSE_TOR"] = W + "/tor"
    sh(f"openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -subj /CN=www.asus.com -days 9 -keyout {W}/k -out {W}/c; cat {W}/k {W}/c > {W}/pem"); spawn(["ip", "netns", "exec", "web", sys.executable, W + "/web.py", W + "/pem"], "web.log")
    P, L = W + "/panel", W + "/loc"
    o = sh(f"{panel} init -data {P} -port 24443 -addr {MAIN}"); pw = re.search(r"Password\s+(\S+)", o)[1]; base = re.search(r"https://\S+", o)[0].rstrip("/")
    join = re.search(r"acclinevpn1-\S+", ns("loc", f"{panel} init-location -data {L} -port 24444 -addr {LOC}"))[0]
    open("/etc/hosts", "a").write(f"{SITE} www.asus.com www.gstatic.com # traverse-test\n")
    spawn([panel, "serve", "-data", P, "-bin", xray], "panel.log", {"TRAVERSE_SAY": "1"}); spawn(["ip", "netns", "exec", "loc", panel, "agent", "-data", L, "-bin", xray], "loc.log", {"TRAVERSE_SAY": "1"})
    assert until(lambda: call("GET", base + "/", raw=True)), "the panel did not start"
    api = lambda m, p, b=None: call(m, base + "/api" + p, b)
    api("POST", "/login", {"name": "admin", "password": pw}); api("POST", "/users", {"name": "sara", "quota": 0, "enabled": True, "ipLimit": 1}); time.sleep(1)
    api("PATCH", "/servers/0", {"country": "de", "city": "Berlin"}); sid = until(lambda: api("POST", "/servers", {"code": join, "name": "New York", "country": "us", "city": "New York"}))["id"]
    KINDS = ["flux", "reality", "reality-xhttp", "hysteria2", "ss2022", "ss-reality", "trojan-reality", "wireguard", "tuic", "anytls", "mieru"]
    for v in (0, sid):
        for k in KINDS: api("POST", "/inbounds", {"server": v, "name": k, "kind": k, "enabled": True, "target": "www.asus.com"})
    try: api("PATCH", "/settings", {"directSub": True, "sites": "users"})
    except Exception as e: print("    ", e)
    look = lambda: {v["id"]: v for v in api("GET", "/state")["servers"]}
    ok("Onion is off at first", look()[sid]["tor"]["state"] == "" and not look()[sid]["onion"], look()[sid]["tor"])
    core = lambda: json.load(open(L + "/core.json"))["pid"]; api("PATCH", f"/servers/{sid}", {"onion": True}); ok("Tor is ready on the second location", until(lambda: look()[sid]["tor"]["state"] == "ready", 90), [look()[sid]["tor"], sh(f"tail -5 {W}/loc.log")])
    ok("and off on the first", look()[0]["tor"]["state"] == "")
    tok = api("GET", "/users")[0]["token"]; site = f"https://{MAIN}:24443/s/{tok}"; time.sleep(3)
    if os.environ.get("KEEP"): print("KEEP", site, base, pw, flush=True); time.sleep(9999)
    r = subprocess.run(["ip", "netns", "exec", "phone", shutil.which("node"), os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../app/test/chain.mjs"), site, xray, side, MAIN, LOC, SITE], text=True, timeout=600, env={**os.environ, "HTTPS_PROXY": "", "HTTP_PROXY": "", "https_proxy": "", "http_proxy": ""}); bad += r.returncode != 0
    t = open(L + "/tor/notices.log").read(); ok("Tor was asked for names, not addresses", "asked hidden.onion:80" in t and "bad " not in t.replace("bad BrokenPipe", ""), t[-600:]); ok("each identity had a login of its own", len(set(re.findall(r" as (\w+)", t))) >= 2)
    time.sleep(14); u = api("GET", "/users")[0]; print("    ", u.get("status"), u.get("used")); ok("going on to the second server did not count as another device", u.get("status") == "active", u.get("status")); ok("traffic was booked", u["used"] > 20000000, u["used"])
    api("PATCH", f"/servers/{sid}", {"onion": False}); ok("switched off again, Tor ends", until(lambda: look()[sid]["tor"]["state"] == "" and sh(f"pgrep -f '[t]or.*{L}/tor/torrc'", False) == "", 30), sh("pgrep -af torrc", False))
except Exception as e:
    import traceback; traceback.print_exc(); bad += 1
finally:
    if bad or os.environ.get("LOGS"):
        for f in ("panel.log", "loc.log"): print("---", f); print(sh(f"grep -v 'app/dispatcher\\|proxy/\\|accepted\\|transport/' {W}/{f} | tail -25", False)[-3500:])
    for p in reversed(procs): p.terminate()
    time.sleep(1); [p.kill() for p in procs]; sh(f"pkill -f {W}", False); sh("sed -i '/traverse-test/d' /etc/hosts", False); [sh(f"ip netns del {n}", False) for n in ("phone", "loc", "web")]; sh("ip link del br9", False); shutil.rmtree(W, True)
print("BAD" if bad else "ALL OK"); sys.exit(bool(bad))
