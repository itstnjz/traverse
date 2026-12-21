package main

import (
	"bytes"
	"crypto/tls"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/cookiejar"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
	"time"
)

func TestTOTP(t *testing.T) { // RFC 6238 vectors (last six digits)
	k := "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"
	for ts, want := range map[int64]string{59: "287082", 1111111109: "081804", 20000000000: "353130"} {
		if g := totpAt(k, ts/30); g != want {
			t.Errorf("%d: got %s want %s", ts, g, want)
		}
	}
}

func TestBestConnections(t *testing.T) {
	cert, key, err := selfSigned("www.example.com")
	if err != nil {
		t.Fatal(err)
	}
	pair, err := tls.X509KeyPair([]byte(cert), []byte(key))
	if err != nil || strings.ToLower(strings.ReplaceAll(fingerprint(pair), ":", "")) != certPin(cert) {
		t.Fatal("certificate and pin do not match", err)
	}
	a, b := &Inbound{Kind: "reality", Port: 443}, &Inbound{Kind: "hysteria2", Port: 443}
	if a.clash(b) || !b.clash(&Inbound{Kind: "ss2022", Port: 443}) {
		t.Fatal("TCP and UDP may share a port, but nothing else may")
	}
	u := &User{ID: 1, UUID: newUUID(), Enabled: true}
	priv, pub := newRealityKeys()
	i := &Inbound{ID: 5, Kind: "reality-enc", Enabled: true, Port: 1, Target: "www.asus.com", Private: priv, Public: pub, ShortID: "ab", ServerKey: priv, Enc: pub, Path: "/abc"}
	l := Endpoint{Name: "x", Addr: "1.2.3.4", Port: 1, In: i, User: u, FP: "firefox"}.Link()
	for _, w := range []string{"encryption=mlkem768x25519plus.native.0rtt." + pub, "flow=" + vision, "mode=stream-one", "extra=%7B%22xmux"} {
		if !strings.Contains(l, w) {
			t.Fatal(w, l)
		}
	}
	if strings.Contains(l, priv) {
		t.Fatal("private key in a link")
	}
	h := buildInbound(&Inbound{ID: 6, Kind: "hysteria2", Port: 443, Cert: cert, CertKey: key}, nil)
	c, _ := buildConfig(defaultSettings(), []*Inbound{{ID: 6, Kind: "hysteria2", Enabled: true, Cert: cert, CertKey: key}}, nil, allower(nil), 1, 0)
	if h["protocol"] != "hysteria" || len(c["inbounds"].([]M)) != 0 {
		t.Fatal("an inbound without users must stay closed")
	}
}

func TestKeepsLastWorkingConfig(t *testing.T) {
	td, _ := filepath.Abs("testdata")
	t.Setenv("FAKE_DIR", t.TempDir())
	dir := t.TempDir()
	good, _ := buildConfig(defaultSettings(), nil, nil, allower(nil), 1, 0)
	x := &Xray{bin: td + "/xray", dir: dir, apiPort: 1}
	if err := x.Apply(good); err != nil {
		t.Fatal(err)
	}
	x.Stop()
	y := &Xray{bin: td + "/xray", dir: dir, apiPort: 1} // the panel starts again after an update
	defer y.Stop()
	bad := normalize(good)
	bad["outbounds"] = []M{{"protocol": "nonsense"}}
	if y.Apply(bad) == nil {
		t.Fatal("accepted a bad configuration")
	}
	eventually(t, "old configuration running", func() bool { on, _ := y.Running(); return on })
}

func TestStatus(t *testing.T) {
	for want, u := range map[string]User{"disabled": {}, "expired": {Enabled: true, ExpiresAt: 5}, "limited": {Enabled: true, Quota: 5, Used: 5},
		"paused": {Enabled: true, PauseUntil: 99}, "waiting": {Enabled: true, StartDays: 3}, "active": {Enabled: true, Quota: 5, Used: 4, ExpiresAt: 99}} {
		if g := u.StatusAt(10); g != want {
			t.Errorf("got %s want %s", g, want)
		}
	}
}

func TestStatsBothShapes(t *testing.T) {
	u, i := parseStats(`{"stat":[{"name":"user>>>u1>>>traffic>>>uplink","value":"7"},{"name":"user>>>u1>>>traffic>>>downlink","value":9},{"name":"inbound>>>in-2>>>traffic>>>downlink","value":3},{"name":"user>>>u1>>>online"}]}`)
	if *u["u1"] != (traffic{7, 9}) || i["in-2"].Down != 3 {
		t.Fatal(u, i)
	}
	if len(parseIPs(`{"ips":{"1.1.1.1":1,"2.2.2.2":2}}`)) != 2 || len(parseIPs(`{"ips":[{"ip":"1.1.1.1"}]}`)) != 1 {
		t.Fatal("ips")
	}
}

type client struct {
	t    *testing.T
	http *http.Client
	base string
}

func (c client) do(method, path string, in any, want int) M {
	c.t.Helper()
	var b io.Reader
	if in != nil {
		j, _ := json.Marshal(in)
		b = bytes.NewReader(j)
	}
	r, _ := http.NewRequest(method, c.base+"api"+path, b)
	r.Header.Set("X-Traverse", "1")
	res, err := c.http.Do(r)
	if err != nil {
		c.t.Fatal(err)
	}
	defer res.Body.Close()
	raw, _ := io.ReadAll(res.Body)
	if res.StatusCode != want {
		c.t.Fatalf("%s %s: got %d want %d: %s", method, path, res.StatusCode, want, raw)
	}
	var m M
	if len(raw) > 0 && raw[0] == '[' {
		var l []any
		json.Unmarshal(raw, &l)
		return M{"list": l}
	}
	json.Unmarshal(raw, &m)
	return m
}

func eventually(t *testing.T, what string, f func() bool) {
	t.Helper()
	for i := 0; i < 250; i++ {
		if f() {
			return
		}
		time.Sleep(100 * time.Millisecond)
	}
	t.Fatal("timed out: " + what)
}

func TestEndToEnd(t *testing.T) {
	dir, fake := t.TempDir(), t.TempDir()
	bin := filepath.Join(dir, "traverse")
	if o, err := exec.Command("go", "build", "-o", bin, ".").CombinedOutput(); err != nil {
		t.Fatal(string(o))
	}
	port := pickPort(false)
	out, err := exec.Command(bin, "init", "-data", dir+"/d", "-port", fmt.Sprint(port), "-addr", "127.0.0.1").Output()
	if err != nil {
		t.Fatal(err)
	}
	pw := regexp.MustCompile(`Password  (\S+)`).FindStringSubmatch(string(out))[1]
	base := regexp.MustCompile(`https://\S+`).FindString(string(out))
	td, _ := filepath.Abs("testdata")
	var cmd *exec.Cmd
	start := func() {
		cmd = exec.Command(bin, "serve", "-data", dir+"/d", "-bin", td)
		cmd.Env = append(os.Environ(), "FAKE_DIR="+fake)
		cmd.Stdout, cmd.Stderr = os.Stderr, os.Stderr
		if err := cmd.Start(); err != nil {
			t.Fatal(err)
		}
	}
	stop := func() { cmd.Process.Signal(os.Interrupt); cmd.Wait() }
	start()
	defer func() { stop() }()
	jar, _ := cookiejar.New(nil)
	c := client{t, &http.Client{Jar: jar, Transport: &http.Transport{TLSClientConfig: &tls.Config{InsecureSkipVerify: true}}, // the panel's own certificate, on loopback
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}, base}
	get := func(u, ua string) (int, string, http.Header) {
		r, _ := http.NewRequest("GET", u, nil)
		r.Header.Set("User-Agent", ua)
		res, err := c.http.Do(r)
		if err != nil {
			return 0, "", nil
		}
		defer res.Body.Close()
		b, _ := io.ReadAll(res.Body)
		return res.StatusCode, string(b), res.Header
	}
	calls := func() string { b, _ := os.ReadFile(fake + "/calls"); return string(b) }
	eventually(t, "panel up", func() bool { s, _, _ := get(base, ""); return s == 200 })

	// Hidden, closed and throttled by default.
	root := strings.TrimSuffix(base, strings.Split(base, "/")[3]+"/")
	if s, _, _ := get(root, ""); s != 404 {
		t.Fatal("root should be 404", s)
	}
	if s, _, h := get(strings.Replace(base, "https", "http", 1), ""); s != 307 || !strings.HasPrefix(h.Get("Location"), "https://") {
		t.Fatal("plain http must redirect", s)
	}
	c.do("GET", "/state", nil, 401)
	c.do("GET", "/backup", nil, 401)
	c.do("POST", "/login", M{"name": "admin", "password": "wrong"}, 401)
	c.do("POST", "/login", M{"name": "admin", "password": pw}, 200)

	// One-step setup.
	r := c.do("POST", "/setup", M{"tunnel": true, "user": "sara", "country": "de"}, 200)
	uid := int64(r["user"].(float64))
	c.do("POST", "/setup", M{"tunnel": true, "user": "again", "country": "de"}, 400)
	host := ""
	eventually(t, "tunnel", func() bool {
		host, _ = c.do("GET", "/state", nil, 200)["servers"].([]any)[0].(M)["tunnel"].(M)["host"].(string)
		return host != ""
	})
	sh := c.do("GET", fmt.Sprintf("/users/%d/share", uid), nil, 200)
	if len(sh["links"].([]any)) != 4 || !strings.HasPrefix(sh["sub"].(string), "https://"+host+"/s/") {
		t.Fatal(sh)
	}
	token := sh["sub"].(string)[len("https://"+host):]
	st, _ := openStore(dir + "/d")
	edge := fmt.Sprintf("http://127.0.0.1:%d", st.Settings().EdgePort)

	// Subscription formats through the tunnel entrance.
	_, body, h := get(edge+token, "v2rayNG/1.9")
	raw, _ := base64.StdEncoding.DecodeString(body)
	if !strings.Contains(string(raw), "security=reality") || !strings.Contains(string(raw), "fp=firefox") || !regexp.MustCompile(`hysteria2://[0-9a-f-]{36}@127.0.0.1:\d+/\?.*pinSHA256=[0-9a-f]{64}`).Match(raw) || !strings.Contains(string(raw), "host="+host) || h.Get("Subscription-Userinfo") == "" {
		t.Fatal(string(raw))
	}
	if _, y, _ := get(edge+token, "clash-verge/2"); !strings.Contains(y, "reality-opts") || !strings.Contains(y, `"type":"hysteria2"`) || !strings.Contains(y, "MATCH,Proxy") {
		t.Fatal(y)
	}
	var sb M
	if _, j, _ := get(edge+token, "sing-box 1.12"); json.Unmarshal([]byte(j), &sb) != nil || len(sb["outbounds"].([]any)) != 6 {
		t.Fatal(j)
	}
	if s, _, _ := get(root+token[1:], ""); s != 200 {
		t.Fatal("sub over https", s)
	}
	if s, _, _ := get(strings.Replace(root, "https", "http", 1)+token[1:], ""); s != 404 {
		t.Fatal("plain http subscription must be off by default", s)
	}
	if s, _, _ := get(edge+"/"+strings.Split(base, "/")[3]+"/", ""); s != 404 {
		t.Fatal("panel must not be reachable through the tunnel by default", s)
	}

	// A WebSocket passes through the edge router, with the visitor's address.
	path := ""
	var direct M
	for _, i := range c.do("GET", "/inbounds", nil, 200)["list"].([]any) {
		m := i.(M)
		if m["privateKey"] != nil || m["serverKey"] != nil || m["certKey"] != nil || m["cert"] != nil {
			t.Fatal("secret leaked")
		}
		if m["kind"] == "vless-ws" {
			path = m["path"].(string)
		} else if m["kind"] == "reality" {
			direct = m
		}
	}
	cn, err := net.Dial("tcp", edge[7:])
	if err != nil {
		t.Fatal(err)
	}
	fmt.Fprintf(cn, "GET %s HTTP/1.1\r\nHost: %s\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGVzdGtleXRlc3RrZXkxMg==\r\nCF-Connecting-IP: 203.0.113.9\r\nX-Forwarded-For: 6.6.6.6\r\n\r\n", path, host)
	cn.SetDeadline(time.Now().Add(5 * time.Second))
	buf := make([]byte, 4096)
	n, _ := cn.Read(buf)
	if !strings.Contains(string(buf[:n]), "101") {
		t.Fatal(string(buf[:n]))
	}
	cn.Write([]byte("ping"))
	if n, _ = cn.Read(buf); string(buf[:n]) != "ping" {
		t.Fatal("echo", string(buf[:n]))
	}
	cn.Close()
	if hd, _ := os.ReadFile(fake + "/headers"); !strings.Contains(string(hd), "X-Forwarded-For: 203.0.113.9\r\n") || !strings.Contains(string(hd), "Host: "+host) {
		t.Fatal(string(hd))
	}

	// User changes apply without restarting Xray.
	starts := strings.Count(calls(), "start")
	c.do("POST", "/users", M{"name": "team", "count": 12, "quota": 1000}, 200)
	c.do("POST", "/users", M{"name": "SARA"}, 400)
	c.do("POST", "/users", M{"name": "<b>"}, 400)
	if strings.Count(calls(), "start") != starts || !strings.Contains(calls(), "adu 12") {
		t.Fatal(calls())
	}

	// Traffic is counted, the first connection starts the clock, and the quota cuts access.
	c.do("PATCH", fmt.Sprintf("/users/%d", uid), M{"quota": 1500, "startDays": 30, "reset": "month"}, 200)
	os.WriteFile(fake+"/stats", []byte(fmt.Sprintf(`{"stat":[{"name":"user>>>u%d>>>traffic>>>uplink","value":600},{"name":"user>>>u%d>>>traffic>>>downlink","value":"1000"}]}`, uid, uid)), 0o600)
	find := func() M {
		for _, u := range c.do("GET", "/users", nil, 200)["list"].([]any) {
			if u.(M)["id"].(float64) == float64(uid) {
				return u.(M)
			}
		}
		return M{}
	}
	eventually(t, "quota", func() bool { return find()["status"] == "limited" })
	if u := find(); u["used"].(float64) != 1600 || u["expiresAt"].(float64) == 0 {
		t.Fatal(u)
	}
	eventually(t, "removal from core", func() bool {
		b, _ := os.ReadFile(fake + "/users")
		return !strings.Contains(string(b), fmt.Sprintf(`"u%d"`, uid))
	})
	if _, body, _ := get(edge+token, "v2rayNG"); body != "" {
		t.Fatal("limited user still gets connections")
	}
	c.do("PATCH", fmt.Sprintf("/users/%d", uid), M{"action": "reset-usage", "ipLimit": 1}, 200)

	// Too many devices pauses the user.
	os.WriteFile(fake+"/ips", []byte(`{"ips":{"1.1.1.1":1,"2.2.2.2":2}}`), 0o600)
	os.WriteFile(fake+"/stats", []byte(fmt.Sprintf(`{"stat":[{"name":"user>>>u%d>>>traffic>>>uplink","value":1}]}`, uid)), 0o600)
	eventually(t, "device limit", func() bool { return find()["status"] == "paused" })

	// A configuration Xray rejects is rolled back.
	c.do("PATCH", "/settings", M{"extraOutbounds": []M{{"protocol": "nonsense"}}}, 400)
	if l := c.do("GET", "/settings", nil, 200)["extraOutbounds"].([]any); len(l) != 0 {
		t.Fatal(l)
	}
	c.do("POST", "/inbounds", M{"name": "x", "kind": "vless-ws", "path": path + "/sub", "enabled": true}, 400)
	c.do("POST", "/inbounds", M{"name": "x", "kind": "reality", "port": direct["port"], "enabled": true}, 400)
	for k := range kinds {
		c.do("POST", "/inbounds", M{"name": k, "kind": k, "enabled": true}, 200)
	}
	if sh = c.do("GET", fmt.Sprintf("/users/%d/share", uid), nil, 200); len(sh["links"].([]any)) != 14 {
		t.Fatal(sh)
	}

	// Replacing a link ends the old one.
	c.do("PATCH", fmt.Sprintf("/users/%d", uid), M{"action": "new-link"}, 200)
	if s, _, _ := get(edge+token, ""); s != 404 {
		t.Fatal("old link still works")
	}

	// Names carry the service, the country and the traffic. Same-country entries stay distinct.
	c.do("PATCH", fmt.Sprintf("/users/%d", uid), M{"quota": int64(50) << 30, "ipLimit": 0}, 200)
	sh = c.do("GET", fmt.Sprintf("/users/%d/share", uid), nil, 200)
	if n := sh["links"].([]any)[0].(M)["name"]; n != "Accountor.ac | DE 🇩🇪 (0/50GB)" || sh["title"] != "Accountor.ac (0/50GB)" {
		t.Fatal(n, sh["title"])
	}

	// A second server in another country.
	fake2, d2 := t.TempDir(), t.TempDir()
	jo, err := exec.Command(bin, "init-location", "-data", d2, "-addr", "127.0.0.1", "-port", fmt.Sprint(pickPort(false))).Output()
	if err != nil {
		t.Fatal(err)
	}
	code := strings.TrimSpace(string(jo)[strings.Index(string(jo), joinPrefix):])
	c.do("POST", "/servers", M{"code": code, "name": "New York", "country": "us"}, 400) // not running yet
	var ag *exec.Cmd
	startAgent := func() {
		ag = exec.Command(bin, "agent", "-data", d2, "-bin", td)
		ag.Env = append(os.Environ(), "FAKE_DIR="+fake2, "TRAVERSE_PORT_SHIFT=500")
		ag.Stderr = os.Stderr
		if err := ag.Start(); err != nil {
			t.Fatal(err)
		}
	}
	startAgent()
	defer func() { ag.Process.Signal(os.Interrupt); ag.Wait() }()
	j, _ := parseJoin(code)
	eventually(t, "agent up", func() bool {
		cn, err := net.Dial("tcp", net.JoinHostPort(j.Host, fmt.Sprint(j.Port)))
		if err == nil {
			cn.Close()
		}
		return err == nil
	})
	forged := j
	forged.Print = strings.Repeat("ab", 32)
	c.do("POST", "/servers", M{"code": forged.String(), "name": "Fake", "country": "us"}, 400)
	forged = j
	forged.Token = strings.Repeat("ab", 32)
	c.do("POST", "/servers", M{"code": forged.String(), "name": "Fake", "country": "us"}, 400)
	sid := int64(c.do("POST", "/servers", M{"code": code, "name": "New York", "country": "us"}, 200)["id"].(float64))
	c.do("POST", "/servers", M{"code": code, "name": "Twice", "country": "us"}, 400)
	r1 := c.do("POST", "/inbounds", M{"server": sid, "name": "NY direct", "kind": "reality", "enabled": true}, 200)
	r2 := c.do("POST", "/inbounds", M{"server": sid, "name": "NY cloud", "kind": "vless-ws", "enabled": true}, 200)
	c.do("PATCH", fmt.Sprintf("/servers/%d", sid), M{"tunnelMode": "quick"}, 200)
	has := func(dir, s string) bool { b, _ := os.ReadFile(dir + "/users"); return strings.Contains(string(b), s) }
	me := fmt.Sprintf(`"u%d"`, uid)
	if !has(fake2, me) {
		t.Fatal("user missing on the new location")
	}
	busy, _ := net.Listen("tcp", "0.0.0.0:0")
	c.do("POST", "/inbounds", M{"server": sid, "name": "busy", "kind": "ss2022", "port": busy.Addr().(*net.TCPAddr).Port, "enabled": true}, 400)
	busy.Close()

	// A group limits a user to its connections, on every location.
	c.do("POST", "/groups", M{"name": "Premium", "color": "violet", "inbounds": []any{r1["id"], r2["id"], direct["id"]}}, 200)
	c.do("POST", "/groups", M{"name": "premium"}, 400)
	gid := c.do("GET", "/groups", nil, 200)["list"].([]any)[0].(M)["id"]
	c.do("PATCH", fmt.Sprintf("/users/%d", uid), M{"groups": []any{gid}, "ipLimit": 0}, 200)
	c.do("PATCH", fmt.Sprintf("/users/%d", uid), M{"groups": []int{999}}, 400)
	eventually(t, "three links in two countries", func() bool {
		l := c.do("GET", fmt.Sprintf("/users/%d/share", uid), nil, 200)["links"].([]any)
		return len(l) == 3 && l[0].(M)["name"] == "Accountor.ac | DE 🇩🇪 (0/50GB)" && l[1].(M)["name"] == "Accountor.ac | US 🇺🇸 (0/50GB)" && l[2].(M)["name"] == "Accountor.ac | US 🇺🇸 (0/50GB) #2"
	})

	// One click adds the missing recommended connections there, and the group gets them too.
	made := c.do("POST", fmt.Sprintf("/servers/%d/best", sid), nil, 200)["list"].([]any)
	if len(made) != 2 || made[1].(M)["net"] != "UDP" {
		t.Fatal(made)
	}
	if l := c.do("GET", fmt.Sprintf("/users/%d/share", uid), nil, 200)["links"].([]any); len(l) != 5 {
		t.Fatal(l)
	}
	if l := c.do("POST", fmt.Sprintf("/servers/%d/best", sid), nil, 200)["list"].([]any); len(l) != 0 {
		t.Fatal("added twice", l)
	}

	// Traffic on the second location counts toward the same quota, once, and shows up in the name.
	os.WriteFile(fake2+"/stats", []byte(fmt.Sprintf(`{"stat":[{"name":"user>>>u%d>>>traffic>>>downlink","value":13314398618}]}`, uid)), 0o600)
	eventually(t, "remote traffic", func() bool { return find()["used"].(float64) > 1e10 })
	time.Sleep(11 * time.Second)
	if u := find(); int64(u["used"].(float64)) != 13314398619 { // plus the one byte from the device test
		t.Fatal("counted wrongly", u["used"])
	}
	if n := c.do("GET", fmt.Sprintf("/users/%d/share", uid), nil, 200)["links"].([]any)[1].(M)["name"]; n != "Accountor.ac | US 🇺🇸 (12.4/50GB)" {
		t.Fatal(n)
	}

	// The location restarts by itself with its last configuration.
	ag.Process.Signal(os.Interrupt)
	ag.Wait()
	os.Remove(fake2 + "/users")
	startAgent()
	eventually(t, "agent resumes", func() bool { return has(fake2, me) })
	c.do("PATCH", fmt.Sprintf("/users/%d", uid), M{"enabled": false}, 200)
	eventually(t, "removed remotely", func() bool { return !has(fake2, me) })
	c.do("PATCH", fmt.Sprintf("/users/%d", uid), M{"enabled": true}, 200)

	// API tokens reach users but not settings.
	tok := c.do("POST", "/tokens", M{"name": "bot"}, 200)["token"].(string)
	for p, want := range map[string]int{"users": 200, "groups": 200, "settings": 403, "backup": 401} {
		q, _ := http.NewRequest("GET", base+"api/"+p, nil)
		q.Header.Set("Authorization", "Bearer "+tok)
		res, _ := (&http.Client{Transport: c.http.Transport}).Do(q)
		if res.StatusCode != want {
			t.Fatal(p, res.StatusCode)
		}
	}
	// A cross-site style write without the custom header is refused.
	q, _ := http.NewRequest("DELETE", fmt.Sprintf("%sapi/users/%d", base, uid), nil)
	if res, _ := c.http.Do(q); res.StatusCode != 401 {
		t.Fatal("csrf", res.StatusCode)
	}

	// Backup, delete, restore. Then everything survives a restart.
	_, bk, _ := get(base+"api/backup", "")
	c.do("DELETE", fmt.Sprintf("/users/%d", uid), nil, 200)
	var bj M
	json.Unmarshal([]byte(bk), &bj)
	c.do("POST", "/restore", M{"version": 9}, 400)
	c.do("POST", "/restore", bj, 200)
	if find()["name"] != "sara" {
		t.Fatal("restore")
	}
	c.do("POST", "/password", M{"current": pw, "name": "boss", "password": "short"}, 400)
	stop()
	start()
	eventually(t, "restart", func() bool { s, _, _ := get(base+"api/state", ""); return s == 200 })
	if find()["name"] != "sara" {
		t.Fatal("persistence")
	}

	// Removing a location drops its connections; the user keeps the rest of the group.
	c.do("DELETE", fmt.Sprintf("/servers/%d", sid), nil, 200)
	if l := c.do("GET", fmt.Sprintf("/users/%d/share", uid), nil, 200)["links"].([]any); len(l) != 1 {
		t.Fatal(l)
	}

	// Sign-in locks after five failures, even for the right password.
	for i := 0; i < 5; i++ {
		c.do("POST", "/login", M{"name": "admin", "password": "x"}, 401)
	}
	c.do("POST", "/login", M{"name": "admin", "password": pw}, 429)
}
