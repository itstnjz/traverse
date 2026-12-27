#!/usr/bin/env python3
"""As root on Linux: a real panel and the original WireGuard with the files that a customer downloads. Usage: wg.py PANEL XRAY_FOLDER"""
import base64, glob, socket, http.cookiejar, json, os, re, shutil, ssl, subprocess, sys, tempfile, threading, time, urllib.parse, urllib.request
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
    P = W + "/panel"; o = sh(f"{panel} init -data {P} -port 24443 -addr {MAIN}"); pw = re.search(r"Password\s+(\S+)", o)[1]; base = re.search(r"https://\S+", o)[0].rstrip("/")
    srv = spawn([panel, "serve", "-data", P, "-bin", xray], "panel.log"); assert until(lambda: call("GET", base + "/", raw=True)), "the panel did not start"
    api = lambda m, p, b=None: call(m, base + "/api" + p, b); api("POST", "/login", {"name": "admin", "password": pw}); api("PATCH", "/settings", {"directSub": True})
    api("POST", "/users", {"name": "sara", "quota": 0, "enabled": True}); api("POST", "/inbounds", {"name": "WireGuard", "kind": "wireguard", "enabled": True}); time.sleep(3)
    def page(tok): return json.loads(re.search(r"var D=(.*?);</script>", call("GET", f"https://{MAIN}:24443/s/{tok}?f=page", raw=True).decode(), re.S)[1])
    def files(tok): return [f for v in page(tok)["vpn"] if v["kind"] == "WireGuard" for f in sorted(v["files"], key=lambda f: f["label"] == "AmneziaWG")]
    def tunnel(name, conf, where="phone"):
        """what wg-quick does, by hand"""
        g = lambda k: re.search(rf"^{k} = (.*)$", conf, re.M)[1]; open(f"{W}/{name}.conf", "w").write("\n".join(l for l in conf.split("\n") if not re.match(r"(Address|DNS|MTU|Jc|Jmin|Jmax|S1|S2|H1|H2|H3|H4) ", l)))
        ns(where, f"ip link del {name}", check=False); ns(where, f"ip link add {name} type wireguard"); ns(where, f"wg setconf {name} {W}/{name}.conf")
        for a in g("Address").split(", "): ns(where, f"ip addr add {a} dev {name}", check=False)
        ns(where, f"ip link set {name} mtu {g('MTU')} up"); ns(where, f"ip route replace {SITE}/32 dev {name}"); ns(where, f"ip route replace 1.1.1.1/32 dev {name}")
    users = lambda: {u["name"]: u for u in api("GET", "/users")}; get = lambda tok, f: call("GET", f"https://{MAIN}:24443/s/{tok}/{f['file']}", raw=True).decode()
    tok = users()["sara"]["token"]; l = files(tok); print("    ", [f["label"] for f in l]); conf = get(tok, l[0]); print(re.sub(r"(PrivateKey = ).*", r"\1...", conf))
    tunnel("wg0", conf); ok("a website opens", curl() == MAIN, [curl(), ns("phone", "wg show"), sh(f"tail -20 {W}/panel.log")]); print(ns("phone", "wg show", check=False))
    ok("UDP answers", udp() == MAIN, udp()); n = len(curl("/n30000000", 60)); ok("a large download arrives whole", n == 30000000, n)
    ok("ping answers", "1 received" in ns("phone", f"ping -c1 -W3 {SITE}", check=False), ns("phone", f"ping -c1 -W3 {SITE}", check=False))
    for f in l[1:3]: tunnel("wg0", get(tok, f)); ok(f["label"] + " works too", curl() == MAIN, curl())
    # a second customer, added while the first is connected
    tunnel("wg0", conf); curl(); api("POST", "/users", {"name": "ali", "quota": 0, "enabled": True}); time.sleep(4); t2 = users()["ali"]["token"]
    sh("iptables -t nat -L > /dev/null", False); tunnel("wg0", get(t2, files(t2)[0]), "loc"); r = ns("loc", f"curl -s -m 8 http://{SITE}/", check=False); ok("a customer added later connects", r == MAIN, r); ok("the first one is still connected", curl() == MAIN, curl())
    api("PATCH", f"/users/{users()['ali']['id']}", {"action": "disable"}); time.sleep(4); r = ns("loc", f"curl -s -m 5 http://{SITE}/", check=False); ok("one that is turned off is out", r == "", r); ok("the first one does not notice", curl() == MAIN, curl())
    api("PATCH", f"/users/{users()['ali']['id']}", {"action": "enable"}); time.sleep(4); r = ns("loc", f"curl -s -m 20 http://{SITE}/", check=False); ok("and back in", r == MAIN, r)
    api("PATCH", f"/users/{users()['ali']['id']}", {"action": "new-link"}); time.sleep(4); r = ns("loc", f"curl -s -m 5 http://{SITE}/", check=False); ok("an old file ends with a new link", r == "", r); t2 = users()["ali"]["token"]; tunnel("wg0", get(t2, files(t2)[0]), "loc"); r = ns("loc", f"curl -s -m 8 http://{SITE}/", check=False); ok("the new file works", r == MAIN, r)
    time.sleep(12); u = users()["sara"]; ok("its traffic is counted", u["used"] > 30000000, u["used"])
    # the server starts again: the customer's program goes on by itself
    srv.terminate(); srv.wait(20); time.sleep(1); spawn([panel, "serve", "-data", P, "-bin", xray], "panel2.log"); time.sleep(6); ok("after a restart of the server it goes on", until(lambda: curl("/", 6) == MAIN, 40), ns("phone", "wg show", check=False))
    # the AcclineVPN app, which uses Xray, with the link from the subscription
    if os.path.exists("app/src/engine.js"):
        r = urllib.request.Request(f"https://{MAIN}:24443/s/{tok}", headers={"User-Agent": "Traverse/2.0 v2ray AcclineVPN/2.22 (win)", "Accept": "*/*"}); links = base64.b64decode(web.open(r, timeout=20).read()).decode()
        open(W + "/l", "w").write(links); print("    ", [x[:40] for x in links.split("\n") if x.startswith("wireguard")])
        js = "import{parseLink,buildConfig}from'" + os.path.abspath("app/src/engine.js") + "';import fs from'fs';const s=fs.readFileSync(process.argv[1],'utf8').split('\\n').map(parseLink).filter(x=>x&&x.kind==='WireGuard');const c=buildConfig(s,{platform:'linux',ports:[17890,17891],geo:false,bypass:false,ads:false,probe:'http://" + SITE + "/'});c.log.loglevel='debug';console.log(JSON.stringify(c))"
        open(W + "/app.json", "w").write(sh(f'cd {W} && node --input-type=module -e "{js}" {W}/l')); shutil.copytree(xray, W + "/x"); spawn(["ip", "netns", "exec", "web", W + "/x/xray", "run", "-c", W + "/app.json"], "app.log"); time.sleep(4)
        app = lambda: ns("web", f"curl -s -m 10 -x http://127.0.0.1:17890 http://{SITE}/", check=False)
        r = app(); ok("the AcclineVPN app connects", r == MAIN, [r, sh(f"tail -25 {W}/app.log")])
        ok("its link has a hidden door", "hidden=" in links and "mask=" in links)
        # A network that recognises WireGuard: every handshake and data packet of it is dropped on the way in.
        for b in ("01", "02", "04"): sh(f"iptables -I INPUT -p udp -m string --algo bm --from 28 --to 32 --hex-string '|{b}000000|' -j DROP")
        tunnel("wg0", conf); ok("the ordinary program is blocked there", curl("/", 5) == "", curl("/", 5))
        def again(js2, log):
            procs[-1].terminate(); time.sleep(2); open(W + "/app.json", "w").write(sh(f'cd {W} && node --input-type=module -e "{js2}" {W}/l')); spawn(["ip", "netns", "exec", "web", W + "/x/xray", "run", "-c", W + "/app.json"], log); time.sleep(5)
        both = js.replace("import fs from'fs';", "import{doorsOf}from'" + os.path.abspath("app/src/flux.js") + "';import fs from'fs';").replace("buildConfig(s,", "buildConfig(doorsOf(s),"); again(both, "app2.log")
        ok("the AcclineVPN app gets through by itself", until(lambda: app() == MAIN, 25), sh(f"tail -25 {W}/app2.log"))
        n = ns("web", f"curl -s -m 60 -x http://127.0.0.1:17890 http://{SITE}/n30000000 | wc -c", check=False); ok("with a large download", n == "30000000", n)
        again(both.replace("doorsOf(s)", "doorsOf(s).slice(1)"), "app3.log"); ok("and without the hidden door it would not", app() == "", app())
        sh("iptables -F INPUT"); again(both.replace("doorsOf(s)", "doorsOf(s).slice(0,1)"), "app4.log"); ok("the hidden door works alone on an open network", until(lambda: app() == MAIN, 25), sh(f"tail -25 {W}/app4.log"))
    # AmneziaWG, the original program, with its own file
    if shutil.which("amneziawg-go"):
        f = next(x for x in l if x["label"] == "AmneziaWG"); c = get(tok, f); g = lambda k: re.search(rf"^{k} = (.*)$", c, re.M)[1]; hx = lambda k: base64.b64decode(g(k)).hex()
        ns("phone", "ip link del wg0", check=False); spawn(["ip", "netns", "exec", "phone", "amneziawg-go", "-f", "awg0"], "awg.log", {"LOG_LEVEL": "verbose"}); time.sleep(2)
        keys = [f"private_key={hx('PrivateKey')}"] + [f"{k.lower()}={g(k)}" for k in ("Jc", "Jmin", "Jmax", "S1", "S2", "H1", "H2", "H3", "H4", "I1")] + [f"public_key={hx('PublicKey')}", f"endpoint={g('Endpoint')}", "persistent_keepalive_interval=25", "allowed_ip=0.0.0.0/0"]
        cap = subprocess.Popen(["timeout", "14", "tcpdump", "-ni", "br9", "-c", "9", "-X", f"udp and src {PHONE}"], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True); time.sleep(1)
        s = socket.socket(socket.AF_UNIX); s.settimeout(5); s.connect("/var/run/amneziawg/awg0.sock"); s.send(("set=1\n" + "\n".join(keys) + "\n\n").encode()); r = s.recv(999).decode(); ok("AmneziaWG takes the file", "errno=0" in r, r)
        ns("phone", f"ip addr add {g('Address').split(',')[0]} dev awg0"); ns("phone", "ip link set awg0 mtu 1280 up"); ns("phone", f"ip route replace {SITE}/32 dev awg0")
        ok("AmneziaWG connects", until(lambda: curl("/", 5) == MAIN, 20), sh(f"tail -20 {W}/awg.log")); d = cap.communicate()[0]; print(re.sub(r"(?m)^\s+0x00[3-9a-f]0:.*\n|^\s+0x0[1-9a-f].*\n", "", d)[:2500]); ok("its first packet looks like a visit to a website", "length 1200" in d.split("\n")[0], d[:300])
except Exception as e:
    import traceback; traceback.print_exc(); bad += 1
finally:
    if bad:
        for f in ("panel.log", "panel2.log"): print("---", f); print(sh(f"tail -40 {W}/{f}", False)[-5000:])
    for p in reversed(procs): p.terminate()
    time.sleep(1); [p.kill() for p in procs]; [sh(f"ip netns del {n}", False) for n in ("phone", "loc", "web")]; sh("ip link del br9", False); shutil.rmtree(W, True)
print("BAD" if bad else "ALL OK"); sys.exit(bool(bad))
