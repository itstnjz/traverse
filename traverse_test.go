package main

import (
	"archive/zip"
	"bufio"
	"bytes"
	"compress/gzip"
	"context"
	"crypto/sha256"
	"crypto/tls"
	"crypto/x509"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"encoding/xml"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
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
	c, _ := buildConfig(defaultSettings(), []*Inbound{{ID: 6, Kind: "hysteria2", Enabled: true, Cert: cert, CertKey: key}}, nil, allower(nil), nil, 1, 0)
	if h["protocol"] != "hysteria" || len(c["inbounds"].([]M)) != 0 {
		t.Fatal("an inbound without users must stay closed")
	}
}

func TestKeepsLastWorkingConfig(t *testing.T) {
	t.Setenv("TRAVERSE_APART", "off") // systemd would hide this folder from the stand-in
	td, _ := filepath.Abs("testdata")
	t.Setenv("FAKE_DIR", t.TempDir())
	dir := t.TempDir()
	good, _ := buildConfig(defaultSettings(), nil, nil, allower(nil), nil, 1, 0)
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
		cmd.Env = append(os.Environ(), "FAKE_DIR="+fake, "TRAVERSE_APART=off")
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
	if s, _, _ := get(strings.Replace(root, "https", "http", 1)+token[1:], ""); s != 200 && s != 307 {
		t.Fatal("plain http subscription must lead to the encrypted address", s)
	}
	if s, _, _ := get(edge+"/"+strings.Split(base, "/")[3]+"/", ""); s != 404 {
		t.Fatal("panel must not be reachable through the tunnel by default", s)
	}

	// A WebSocket passes through the edge router, with the visitor's address.
	path := ""
	for _, i := range c.do("GET", "/inbounds", nil, 200)["list"].([]any) {
		m := i.(M)
		if m["privateKey"] != nil || m["serverKey"] != nil || m["certKey"] != nil || m["cert"] != nil {
			t.Fatal("secret leaked")
		}
		if m["kind"] == "flux" {
			path = m["path"].(string)
		}
	}

	// AcclineVPN 2 gets one Flux link in place of its doors; other apps never see that scheme.
	_, body, _ = get(edge+token, "Traverse/2.0 v2ray")
	raw, _ = base64.StdEncoding.DecodeString(body)
	if strings.Count(string(raw), "flux://") != 1 || !strings.Contains(string(raw), "host="+host) || strings.Contains(string(raw), "hysteria2://") {
		t.Fatal(string(raw))
	}
	if _, body, _ = get(edge+token, "Traverse/1.0 v2ray"); func() bool {
		b, _ := base64.StdEncoding.DecodeString(body)
		return strings.Contains(string(b), "flux://")
	}() {
		t.Fatal("an old app got a link it cannot read")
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

	direct := c.do("POST", "/inbounds", M{"name": "Direct", "kind": "reality", "enabled": true}, 200)

	time.Sleep(time.Second) // let that restart finish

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
		if _, ok := vpnKinds[k]; ok { // these install system programs; TestVPN covers them
			continue
		}
		want := 200
		if k == "flux" { // one per location is enough, it already uses every suitable port
			want = 400
		}
		c.do("POST", "/inbounds", M{"name": k, "kind": k, "enabled": true}, want)
	}
	if sh = c.do("GET", fmt.Sprintf("/users/%d/share", uid), nil, 200); len(sh["links"].([]any)) != 25 {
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
		ag.Env = append(os.Environ(), "FAKE_DIR="+fake2, "TRAVERSE_APART=off", "TRAVERSE_PORT_SHIFT=500")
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
	eventually(t, "user on the new location", func() bool { return has(fake2, me) })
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
	if len(made) != 2 || !strings.Contains(made[0].(M)["port"].(string), "TCP") {
		t.Fatal(made)
	}
	if l := c.do("GET", fmt.Sprintf("/users/%d/share", uid), nil, 200)["links"].([]any); len(l) != 7 {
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

func TestFlux(t *testing.T) {
	cert, key, _ := selfSigned("www.example.com")
	priv, pub := newRealityKeys()
	i := &Inbound{ID: 5, Server: 0, Kind: "flux", Enabled: true, Port: 443, TCP: []int{443, 80}, UDP: []int{443, 53}, Target: "www.asus.com", Private: priv, Public: pub, ShortID: "ab", ServerKey: "obfs", SNI: "www.x.com", Cert: cert, CertKey: key, Path: "/abc"}
	u := &User{ID: 1, UUID: newUUID(), Enabled: true}
	c, err := buildConfig(defaultSettings(), []*Inbound{i}, []*User{u}, allower(nil), []int64{9}, 1, 0)
	if err != nil {
		t.Fatal(err)
	}
	in := c["inbounds"].([]M)
	if len(in) != 3 || in[0]["port"] != "443,80" || in[1]["port"] != "443,53" || in[1]["protocol"] != "hysteria" || in[2]["listen"] != "127.0.0.1" || in[1]["tag"] != "in-5-udp" {
		t.Fatal(in)
	}
	for _, x := range in { // the user and the bridge can both enter by every door
		if len(x["settings"].(M)["clients"].([]M)) != 2 {
			t.Fatal(x)
		}
	}
	if p := publicPorts(c); len(p) != 4 || !slices.Contains(p, portUse{53, true, true}) || !slices.Contains(p, portUse{80, false, true}) {
		t.Fatal(p)
	}
	l := Endpoint{Name: "Accountor.ac | DE 🇩🇪", Addr: "1.2.3.4", Port: 443, In: i, User: u, FP: "firefox", Host: "a.trycloudflare.com"}.fluxLink([]string{"104.16.1.1"})
	for _, w := range []string{"flux://" + u.UUID + "@1.2.3.4:443?", "tcp=443%2C80", "udp=443%2C53", "pin=" + certPin(cert), "host=a.trycloudflare.com", "edge=104.16.1.1", "path=%2Fabc"} {
		if !strings.Contains(l, w) {
			t.Fatal(w, l)
		}
	}
	if strings.Contains(l, priv) || strings.Contains(l, "KEY") {
		t.Fatal("private key in a link")
	}
	o := &Inbound{Kind: "reality", Port: 80}
	if !o.clash(i) || (&Inbound{Kind: "hysteria2", Port: 80}).clash(i) {
		t.Fatal("clash")
	}
	if a, b := relayID(i, 1), relayID(i, 2); a == b || len(a) != 36 {
		t.Fatal(a, b)
	}

	// A door that another program holds stays closed; the rest open.
	busy, _ := net.Listen("tcp", "0.0.0.0:0")
	defer busy.Close()
	b := busy.Addr().(*net.TCPAddr).Port
	free := pickPort(false)
	f := fitPorts(M{"inbounds": []M{{"tag": "a", "protocol": "vless", "listen": "0.0.0.0", "port": portList([]int{b, free})}, {"tag": "b", "protocol": "vless", "listen": "0.0.0.0", "port": strconv.Itoa(b)}, {"tag": "c", "port": 7}}}, false)
	if l := f["inbounds"].([]any); len(l) != 2 || l[0].(M)["port"] != strconv.Itoa(free) {
		t.Fatal(f)
	}
}

func TestBridge(t *testing.T) {
	st, _ := openStore(t.TempDir())
	a := newApp(st, t.TempDir())
	cert, key, _ := selfSigned("www.example.com")
	priv, pub := newRealityKeys()
	st.edit(func(d *Data) error {
		d.Settings.ServerAddr, d.Settings.Country = "9.9.9.9", "DE"
		d.Servers = []*Server{{ID: 3, Name: "Tehran", Country: "IR", Addr: "5.5.5.5", Enabled: true, Bridge: true, Exit: 0}}
		mk := func(id, srv int64) *Inbound {
			return &Inbound{ID: id, Server: srv, Kind: "flux", Name: "Flux", Enabled: true, Port: 443, TCP: []int{443, 80}, UDP: []int{443}, Target: "www.asus.com", Private: priv, Public: pub, ShortID: "ab", ServerKey: "o", Cert: cert, CertKey: key, Path: fmt.Sprintf("/p%d", id)}
		}
		d.Inbounds, d.Users = []*Inbound{mk(5, 0), mk(6, 3)}, []*User{{ID: 1, UUID: newUUID(), Enabled: true, Name: "x"}}
		return nil
	})
	b, err := a.configFor(3)
	if err != nil {
		t.Fatal(err)
	}
	outs, rules := b["outbounds"].([]any), b["routing"].(M)["rules"].([]any)
	if len(outs) != 6 || rules[len(rules)-1].(M)["balancerTag"] != "exit" || b["routing"].(M)["domainStrategy"] != "AsIs" {
		t.Fatal(outs, rules)
	}
	id := outs[2].(M)["settings"].(M)["vnext"].([]M)[0]["users"].([]M)[0]["id"]
	e, _ := a.configFor(0)
	raw, _ := json.Marshal(e["inbounds"])
	if !strings.Contains(string(raw), id.(string)) || !strings.Contains(string(raw), "bridge3") {
		t.Fatal("the exit does not know the bridge")
	}
	u, _ := st.User(1)
	l := a.endpoints(u, true)
	if len(l) != 2 || !strings.Contains(l[1].Name, "DE") || !l[1].Bridge || !strings.Contains(l[1].fluxLink(nil), "bridge=1") || !strings.Contains(l[1].Link()+l[1].fluxLink(nil), "5.5.5.5") {
		t.Fatal(l)
	}
	// Without an exit the bridge refuses traffic; it never leaves inside the country.
	st.DeleteInbound(5)
	b, _ = a.configFor(3)
	rules = b["routing"].(M)["rules"].([]any)
	if rules[len(rules)-1].(M)["outboundTag"] != "block" {
		t.Fatal(rules)
	}
	v, _ := st.Server(3)
	if a.checkExit(v, 0) == nil || a.checkExit(v, 3) == nil {
		t.Fatal("a bridge needs a Flux exit")
	}
}

func TestVPN(t *testing.T) {
	st, _ := openStore(t.TempDir())
	a := newApp(st, t.TempDir())
	st.edit(func(d *Data) error {
		d.Settings.ServerAddr, d.Settings.Country, d.Settings.ServerName = "9.9.9.9", "DE", "Accountor.ac"
		d.Users = []*User{{ID: 1, UUID: newUUID(), Enabled: true, Name: "Sara M"}, {ID: 2, UUID: newUUID(), Enabled: true, Name: "sara-m"}, {ID: 3, UUID: newUUID(), Enabled: false, Name: "Off"}}
		return nil
	})
	if l := vpnLogins(st.Users()); l[1] != "sara-m" || l[2] != "sara-m-2" {
		t.Fatal(l)
	}
	for _, k := range []string{"ikev2", "openvpn-udp", "openvpn-tcp"} {
		in := &Inbound{Kind: k, Name: k, Enabled: true}
		if err := a.prepare(in); err != nil {
			t.Fatal(k, err)
		}
		st.PutInbound(in)
	}
	if err := a.prepare(&Inbound{Kind: "ikev2", Name: "again", Enabled: true}); err == nil {
		t.Fatal("two IKEv2 on one server")
	}
	ins := st.Inbounds()
	if ins[0].Port != 500 || ins[1].Port == 0 || ins[2].Port == 0 || !strings.Contains(ins[1].ServerKey, "OpenVPN Static key") {
		t.Fatal(ins[0].Port, ins[1].Port, ins[2].Port)
	}

	// The certificate is the same every time, chains to the authority, and names the address.
	s := st.Settings()
	c1, err := vpnCert(s.VPNCA, s.VPNCAKey, ins[0].CertKey, "9.9.9.9")
	c2, _ := vpnCert(s.VPNCA, s.VPNCAKey, ins[0].CertKey, "9.9.9.9")
	if err != nil || c1 != c2 {
		t.Fatal("certificate changes", err)
	}
	ca, _ := readCert(s.VPNCA)
	crt, _ := readCert(c1)
	pool := x509.NewCertPool()
	pool.AddCert(ca)
	if _, err := crt.Verify(x509.VerifyOptions{Roots: pool, KeyUsages: []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth}}); err != nil || crt.VerifyHostname("9.9.9.9") != nil {
		t.Fatal(err)
	}
	if b, _ := json.Marshal(a.settingsView()); strings.Contains(string(b), "PRIVATE") {
		t.Fatal("the authority's key reaches the browser")
	}

	c, err := a.configFor(0)
	if err != nil {
		t.Fatal(err)
	}
	if raw, _ := json.Marshal(c["inbounds"]); strings.Contains(string(raw), "system") {
		t.Fatal("VPN entries reached Xray")
	}
	v := vpnOf(c)
	if v == nil || len(v.Svcs) != 3 || len(v.Users) != 2 || !slices.Contains(publicPorts(c), portUse{4500, true, false}) {
		t.Fatal(v)
	}
	u, _ := st.User(1)
	if l := a.endpoints(u, false); len(l) != 0 {
		t.Fatal("VPN entries in the subscription", l)
	}

	// The system side, with commands recorded instead of run.
	root, ran := t.TempDir(), []string{}
	vpnRoot, sysHas = root, func(string) bool { return true }
	sysRun = func(n string, a ...string) (string, error) {
		ran = append(ran, n+" "+strings.Join(a, " "))
		if slices.Contains(a, "-C") {
			return "", errors.New("no such rule")
		}
		return "", nil
	}
	defer func() { vpnRoot, sysRun, sysHas = "/", nil, nil }()
	m := &vpnMgr{dir: t.TempDir(), log: func(string) {}}
	m.apply(v)
	ov, _ := os.ReadFile(root + "/etc/openvpn/server/traverse-udp.conf")
	sw, _ := os.ReadFile(root + "/etc/swanctl/conf.d/traverse.conf")
	if !strings.Contains(string(ov), "vpn-auth "+m.dir) || !strings.Contains(string(ov), "<tls-crypt>") || !strings.Contains(string(sw), "id = sara-m-2") || !strings.Contains(string(sw), "id = 9.9.9.9") {
		t.Fatal(string(ov), string(sw))
	}
	want := []string{"systemctl enable --now openvpn-server@traverse-udp", "systemctl enable --now openvpn-server@traverse-tcp", "swanctl --load-all --noprompt", "iptables -t nat -I POSTROUTING"}
	for _, w := range want {
		if !slices.ContainsFunc(ran, func(r string) bool { return strings.HasPrefix(r, w) }) {
			t.Fatal(w, ran)
		}
	}
	ran = nil
	m.apply(v) // nothing changed: nothing restarts
	if slices.ContainsFunc(ran, func(r string) bool { return strings.Contains(r, "restart") || strings.Contains(r, "load-all") }) {
		t.Fatal(ran)
	}
	pw := filepath.Join(t.TempDir(), "p")
	os.WriteFile(pw, []byte("sara-m\n"+vpnPass(u)+"\n"), 0o600)
	bad := filepath.Join(t.TempDir(), "b")
	os.WriteFile(bad, []byte("sara-m\nwrong\n"), 0o600)
	off, _ := st.User(3)
	os.WriteFile(filepath.Join(t.TempDir(), "o"), []byte("off\n"+vpnPass(off)+"\n"), 0o600)
	if vpnAuth(m.dir, pw) != 0 || vpnAuth(m.dir, bad) != 1 {
		t.Fatal("sign-in check")
	}

	// Traffic: OpenVPN's management port and strongSwan's list both count, as differences.
	l, _ := net.Listen("tcp", "127.0.0.1:0")
	defer l.Close()
	vpnMgmt["openvpn-udp"], vpnMgmt["openvpn-tcp"] = l.Addr().(*net.TCPAddr).Port, 1
	defer func() { vpnMgmt["openvpn-udp"], vpnMgmt["openvpn-tcp"] = 30191, 30192 }()
	bytesNow := 1000
	go func() {
		for {
			c, err := l.Accept()
			if err != nil {
				return
			}
			r := bufio.NewReader(c)
			cmd, _ := r.ReadString('\n')
			if strings.HasPrefix(cmd, "status") {
				fmt.Fprintf(c, "TITLE\tx\nCLIENT_LIST\tsara-m\t1.2.3.4:5\t10.66.0.2\t\t%d\t%d\tx\t0\tsara-m\t7\t0\tAES\nEND\n", bytesNow, bytesNow*10)
			}
			c.Close()
		}
	}()
	sysRun = func(n string, a ...string) (string, error) {
		if n == "swanctl" && a[0] == "--list-sas" {
			return "list-sa event {traverse {uniqueid=4 version=2 remote-eap-id=sara-m-2 child-sas {net-1 {bytes-in=300 packets-in=2 bytes-out=900 packets-out=3}}}}\n", nil
		}
		ran = append(ran, n+" "+strings.Join(a, " "))
		return "", nil
	}
	us, ib := map[string]*traffic{}, map[string]*traffic{}
	m.stats(us, ib)
	bytesNow = 1500
	us2 := map[string]*traffic{}
	m.stats(us2, map[string]*traffic{})
	if us["u1-vpn"].Up != 1000 || us["u1-vpn"].Down != 10000 || us["u2-vpn"].Up != 300 || us2["u1-vpn"].Up != 500 || us2["u2-vpn"] != nil && us2["u2-vpn"].Up != 0 || ib["in-"+strconv.FormatInt(ins[0].ID, 10)].Down != 900 {
		t.Fatal(us["u1-vpn"], us["u2-vpn"], us2["u1-vpn"], ib)
	}
	// Someone whose plan ends is signed out at once.
	v.Users = slices.DeleteFunc(v.Users, func(x vpnUser) bool { return x.Login == "sara-m-2" })
	ran = nil
	m.apply(v)
	if !slices.Contains(ran, "swanctl --terminate --ike-id 4 --force") {
		t.Fatal(ran)
	}
	// Turning IKEv2 off removes it.
	nv := *v
	nv.Svcs = slices.DeleteFunc(slices.Clone(v.Svcs), func(x vpnSvc) bool { return x.Kind == "ikev2" })
	m.apply(&nv)
	if _, err := os.Stat(root + "/etc/swanctl/conf.d/traverse.conf"); err == nil {
		t.Fatal("IKEv2 still configured")
	}

	// Files for people's devices.
	files := a.vpnFiles(u)
	if len(files) != 3 {
		t.Fatal(files)
	}
	for _, f := range files {
		for _, x := range f["files"].([]M) {
			name, _, b, ok := a.vpnFile(u, x["file"].(string))
			if !ok || len(b) < 200 {
				t.Fatal(x)
			}
			switch filepath.Ext(name) {
			case ".mobileconfig":
				if err := xml.Unmarshal(b, new(any)); err != nil || !strings.Contains(string(b), "<string>sara-m</string>") {
					t.Fatal(err)
				}
			case ".ovpn":
				if !strings.Contains(string(b), "remote 9.9.9.9 ") || !strings.Contains(string(b), "auth-user-pass") || strings.Contains(string(b), "PRIVATE") {
					t.Fatal(string(b))
				}
			case ".sswan":
				var j M
				if json.Unmarshal(b, &j) != nil || j["type"] != "ikev2-eap" {
					t.Fatal(string(b))
				}
			}
		}
	}
	nl, at := a.nativeLinks(u, "")
	if len(nl) != 3 || len(at) != 3 || !strings.HasPrefix(nl[0], "ikev2://sara-m:"+vpnPass(u)+"@9.9.9.9?") || !strings.Contains(nl[1]+nl[2], "proto=tcp") {
		t.Fatal(nl)
	}
	// The customer page, and only its own fonts and flags beside it.
	st.edit(func(d *Data) error { d.Users[0].Token = "tok"; return nil })
	for p, want := range map[string]int{"": 200, "/page/onest.woff2": 404, "/page/vazir.woff2": 200, "/page/earth.webp": 200, "/page/flags/DE.svg": 200, "/page/app.js": 404, "/page/flags/../app.js": 404, "/page/flags/ZZ.svg": 404, "/page/": 404} {
		r := httptest.NewRequest("GET", "/s/tok"+p, nil)
		r.Header.Set("Accept", "text/html")
		w := httptest.NewRecorder()
		a.serveSub(w, r)
		if w.Code != want || p == "" && (!strings.Contains(w.Body.String(), `var D={`) || strings.Contains(w.Body.String(), "ZgotmplZ")) {
			t.Fatal(p, w.Code)
		}
	}
	{ // small enough for a slow network
		r := httptest.NewRequest("GET", "/s/tok", nil)
		r.Header.Set("Accept", "text/html")
		r.Header.Set("Accept-Encoding", "gzip")
		w := httptest.NewRecorder()
		a.serveSub(w, r)
		if z, err := gzip.NewReader(w.Body); w.Header().Get("Content-Encoding") != "gzip" || err != nil || w.Body.Len() > 64<<10 {
			t.Fatal(w.Body.Len(), err)
		} else if b, err := io.ReadAll(z); err != nil || !bytes.HasSuffix(bytes.TrimSpace(b), []byte("</html>")) {
			t.Fatal(len(b), err)
		} else if f := os.Getenv("PAGE_OUT"); f != "" {
			os.WriteFile(f, b, 0o600)
			t.Log("page", len(b), "sent as", w.Body.Len())
		}
	}
	// One profile for an iPhone's own settings, with the same identifiers each time so that adding it again updates it.
	_, ct, ip, ok := a.vpnFile(u, iphoneFile)
	_, _, again, _ := a.vpnFile(u, iphoneFile)
	if !ok || ct != "application/x-apple-aspen-config" || xml.Unmarshal(ip, new(any)) != nil || !bytes.Equal(ip, again) || strings.Count(string(ip), "com.apple.vpn.managed") != 1 || strings.Count(string(ip), "com.apple.security.root") != 1 || strings.Contains(regexp.MustCompile(`<data>[^<]*</data>`).ReplaceAllString(string(ip), ""), "GB") || strings.Contains(string(ip), "PRIVATE") {
		t.Fatal(ct, string(ip))
	}
	// AcclineVPN on the Home Screen: the same VPN, an icon and the Connect rule, and none of that in the plain profile.
	st.edit(func(d *Data) error { d.Settings.DirectSub = true; return nil })
	call := func(method, p, from string) *httptest.ResponseRecorder {
		r := httptest.NewRequest(method, "/s/tok/"+p, nil)
		r.RemoteAddr = net.JoinHostPort(from, "5555")
		w := httptest.NewRecorder()
		a.serveSub(w, r)
		return w
	}
	hp := call("GET", homeFile+"?l=fa", "5.5.5.5").Body.String()
	if xml.Unmarshal([]byte(hp), new(any)) != nil || strings.Count(hp, "com.apple.webClip.managed") != 1 || !strings.Contains(hp, "/s/tok/home/?d=iphone-") || !strings.Contains(hp, "&amp;l=fa<") || strings.Count(hp, "ConnectIfNeeded") != 1 || strings.Contains(string(ip), "OnDemand") || strings.Contains(string(ip), "webClip") {
		t.Fatal(hp)
	}
	if b := call("GET", "home/", "5.5.5.5").Body.String(); !strings.Contains(b, "var D={") || !strings.Contains(b, "ikev2://iphone:settings@9.9.9.9#") || strings.Contains(b, vpnPass(u)) || strings.Contains(b, "ZgotmplZ") || call("GET", "home-sw.js", "5.5.5.5").Code != 200 || call("GET", "off", "5.5.5.5").Code != 405 {
		t.Fatal(b)
	}
	for p, want := range map[string]int{"home": 302, "home/app.js": 200, "home/app.css": 200, "home/earth/earth.png": 200, "home/flags/DE.svg": 200, "home/icon.png": 200, "home/sub": 200, "home/index.html": 404, "home/../qr.js": 404, "home/x.js": 404, "home/kalameh-400.ttf": 404, "page/kalameh.ttf": 404} {
		if w := call("GET", p, "5.5.5.5"); w.Code != want {
			t.Fatal(p, w.Code)
		}
	}
	{ // the Persian typeface comes out of the Android app that is handed out here
		var z bytes.Buffer
		x := zip.NewWriter(&z)
		f, _ := x.Create("assets/public/kalameh-400.ttf")
		f.Write([]byte("the font"))
		x.Close()
		dir, k := t.TempDir(), appFile{Version: "9", Name: "AcclineVPN.apk", Size: int64(z.Len()), SHA256: strings.Repeat("a", 64)}
		was := a.apps
		a.apps = &appStore{dir: dir, rel: &appRelease{Files: map[string]appFile{"android": k}}}
		os.WriteFile(a.apps.path(k), z.Bytes(), 0o600)
		for _, p := range []string{"home/kalameh-400.ttf", "page/kalameh.ttf"} {
			if w := call("GET", p, "5.5.5.5"); w.Body.String() != "the font" || w.Header().Get("Content-Type") != "font/ttf" {
				t.Fatal(p, w.Code)
			}
		}
		a.apps = was
	}
	// Two phones on this server, one of them someone else's, and a location.
	st.edit(func(d *Data) error {
		d.Servers = append(d.Servers, &Server{ID: 50, Name: "US", City: "New York", Country: "US", Addr: "8.8.8.8", Enabled: true})
		return nil
	})
	ended := make(chan string, 9)
	was := sysRun
	sysRun = func(n string, args ...string) (string, error) {
		if slices.Contains(args, "--list-sas") {
			return "list-sa event {traverse {uniqueid=7 version=2 state=ESTABLISHED established=65 remote-host=5.5.5.5 remote-port=4500 remote-id=x remote-eap-id=sara-m remote-vips=[10.66.128.1] child-sas {net-1 {bytes-in=300 packets-in=2 bytes-out=900 packets-out=3}}}}\nlist-sa event {traverse {uniqueid=5 remote-host=5.5.5.5 remote-eap-id=sara-m remote-vips=[10.66.128.3] child-sas {}}}\nlist-sa event {traverse {uniqueid=8 remote-host=5.5.5.6 remote-eap-id=sara-m child-sas {}}}\nlist-sa event {traverse {uniqueid=9 remote-host=7.7.7.7 remote-eap-id=sara-m-2 child-sas {}}}", nil
		}
		ended <- strings.Join(args, " ")
		return "", nil
	}
	a.xr.vpn = &vpnMgr{dir: t.TempDir(), log: func(string) {}, last: v}
	for from, want := range map[string]string{"5.5.5.5": `"city":""`, "8.8.8.8": `"city":"New York"`, "10.66.128.9": `"on":true`, "7.7.7.7": `"on":false`, "1.2.3.4": `"on":false`} {
		if b := call("GET", "state", from).Body.String(); !strings.Contains(b, want) || strings.Contains(want, "city") && !strings.Contains(b, `"on":true`) {
			t.Fatal(from, b)
		}
	}
	// What other sites see settles it: a session left over from this address does not make a phone connected.
	for q, want := range map[string]string{"state?exit=5.5.5.5": `"on":false`, "state?exit=9.9.9.9": `"on":true`, "state?exit=8.8.8.8": `"city":"New York"`, "state?exit=6.6.6.6": `"on":true`, "state?exit=x": `"on":true`} {
		if b := call("GET", q, "5.5.5.5").Body.String(); !strings.Contains(b, want) {
			t.Fatal(q, b)
		}
	}
	if b := call("GET", "state?exit=9.9.9.9", "5.5.5.5").Body.String(); !strings.Contains(b, `"up":300`) || !strings.Contains(b, `"down":900`) || !strings.Contains(b, `"secs":65`) || !strings.Contains(b, `"addr":"9.9.9.9"`) {
		t.Fatal(b)
	}
	if b := call("POST", "off?ip=7.7.7.7", "7.7.7.7").Body.String(); !strings.Contains(b, `"ended":0`) {
		t.Fatal("ended someone else's session", b)
	}
	if b := call("POST", "off", "5.5.5.5").Body.String(); !strings.Contains(b, `"ended":1`) || <-ended != "--terminate --ike-id 7 --timeout 8" {
		t.Fatal(b)
	}
	if n := a.xr.vpnOff(vpnOff{Login: "sara-m", IP: "10.66.128.3"}); n != 1 || <-ended != "--terminate --ike-id 5 --timeout 8" {
		t.Fatal("not the phone that asked", n)
	}
	if n := a.xr.vpnOff(vpnOff{Login: "sara-m", IP: "9.9.9.1"}); n != 0 {
		t.Fatal("guessed between two phones")
	}
	time.Sleep(500 * time.Millisecond)
	if len(ended) != 0 {
		t.Fatal(<-ended)
	}
	sysRun = was
	if _, _, _, ok := a.vpnFile(off, iphoneFile); ok {
		t.Fatal("a turned-off user downloads the iPhone profile")
	}
	if _, _, _, ok := a.vpnFile(off, "0-1.ovpn"); ok {
		t.Fatal("a turned-off user downloads a profile")
	}

	// The two new Xray protocols.
	for _, k := range []string{"trojan-reality", "reality-grpc"} {
		in := &Inbound{Kind: k, Name: k, Enabled: true}
		if err := a.prepare(in); err != nil {
			t.Fatal(err)
		}
		e := Endpoint{Name: "n", Addr: "9.9.9.9", Port: in.Port, In: in, User: u, FP: "firefox"}
		l := e.Link()
		if k == "trojan-reality" && !strings.HasPrefix(l, "trojan://") || k == "reality-grpc" && !strings.Contains(l, "type=grpc") || !strings.Contains(l, "security=reality") {
			t.Fatal(l)
		}
		b := buildInbound(in, []M{clientFor(in, u)})
		if k == "reality-grpc" && b["streamSettings"].(M)["grpcSettings"] == nil {
			t.Fatal(b)
		}
	}
}

func TestAddKinds(t *testing.T) {
	has, run, root := sysHas, sysRun, vpnRoot
	defer func() { sysHas, sysRun, vpnRoot = has, run, root }()
	vpnRoot = t.TempDir()
	sysHas = func(string) bool { return true }
	sysRun = func(string, ...string) (string, error) { return "", errors.New("not in tests") }
	st, _ := openStore(t.TempDir())
	a := newApp(st, t.TempDir())
	first := &Inbound{Kind: "reality-xhttp", Name: "X", Enabled: true, Target: "www.asus.com"}
	st.edit(func(d *Data) error { d.Settings.ServerAddr, d.Settings.Country = "9.9.9.9", "DE"; return nil })
	if err := a.prepare(first); err != nil {
		t.Fatal(err)
	}
	st.PutInbound(first)
	st.edit(func(d *Data) error {
		d.Groups = []*Group{{ID: 90, Name: "DE", Inbounds: []int64{first.ID}}, {ID: 91, Name: "empty"}}
		return nil
	})
	all := []string{}
	for _, k := range kindOrder {
		all = append(all, k.kind)
	}
	if len(all) != len(kinds) {
		t.Fatal("a protocol is missing from the list", len(all), len(kinds))
	}
	r, err := a.addKinds(0, all)
	if err != nil {
		t.Fatal(err)
	}
	got := st.Inbounds()
	if len(got)+len(r["skipped"].([]M)) != len(kinds) || len(r["added"].([]M)) != len(got)-1 {
		t.Fatal(len(got), r)
	}
	for i, x := range got {
		for _, y := range got[i+1:] {
			if x.Kind == y.Kind || !x.Info().Tunnel && !y.Info().Tunnel && x.clash(y) {
				t.Fatal("clash", x.Kind, y.Kind, x.Port)
			}
		}
	}
	g := st.Groups()
	if len(g[0].Inbounds) != len(got) || len(g[1].Inbounds) != 0 {
		t.Fatal("groups", g[0].Inbounds, g[1].Inbounds)
	}
	if r, _ = a.addKinds(0, all); len(r["added"].([]M)) != 0 {
		t.Fatal("added twice", r)
	}
	u := &User{Token: "tok"}
	st.edit(func(d *Data) error { d.Settings.DirectSub, d.Settings.SubHost = true, "sub.example.com"; return nil })
	if l := a.subURL(u); !strings.HasPrefix(l, "http://sub.example.com:") {
		t.Fatal(l)
	}
}

func TestCities(t *testing.T) {
	st, _ := openStore(t.TempDir())
	a := newApp(st, t.TempDir())
	st.edit(func(d *Data) error {
		d.Settings.Country, d.Settings.City = "DE", "Frankfurt"
		d.Servers = []*Server{{ID: 3, Name: "B", Country: "de", City: "Berlin", Enabled: true}, {ID: 4, Name: "T", Country: "IR", Enabled: true, Bridge: true, Exit: 3}}
		return nil
	})
	s, v, u := st.Settings(), st.Servers(), &User{Name: "x"}
	for tpl, want := range map[string]string{"{service} | {country} {flag} ({traffic})": "Accountor.ac | DE 🇩🇪 Berlin (", "{city}, {country}": "Berlin, DE", "{country} x": "DE Berlin x", "{user}": "x"} {
		if n := render(tpl, s, u, v[1], ""); !strings.HasPrefix(n, want) {
			t.Fatal(tpl, n)
		}
	}
	if n := render("{service} {flag}", s, u, nil, ""); n != "Accountor.ac" {
		t.Fatal(n)
	}
	b, _ := base64.StdEncoding.DecodeString(a.places([]int64{0, 3, 4, 0}))
	if string(b) != `{"i":[0,1,1,0],"p":[["DE","Frankfurt"],["DE","Berlin"]]}` {
		t.Fatal(string(b))
	}
	long, bar := strings.Repeat("a", 41), "a|b"
	if (serverInput{City: &long}).apply(&Server{}) == nil || (serverInput{City: &bar}).apply(&Server{}) == nil {
		t.Fatal("bad city names accepted")
	}
}

func TestApps(t *testing.T) {
	apk, exe := []byte(strings.Repeat("apk", 5000)), []byte(strings.Repeat("exe", 9000))
	sum := func(b []byte) string { h := sha256.Sum256(b); return hex.EncodeToString(h[:]) }
	files := map[string][]byte{"AcclineVPN.apk": apk, "w.part-aa": exe[:10000], "w.part-ab": exe[10000:]}
	publish := func(v, bad string) {
		d, _ := json.Marshal(M{"version": v, "files": M{"android": M{"version": v, "name": "AcclineVPN.apk", "size": len(apk), "sha256": sum(apk), "parts": []string{"AcclineVPN.apk"}}, "win": M{"version": v, "name": "w" + bad, "size": len(exe), "sha256": sum(exe), "parts": []string{"w.part-aa", "w.part-ab"}}}})
		files["latest.json"], _ = json.Marshal(M{"data": string(d), "sig": "c2ln"})
	}
	gh := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, ok := files[strings.TrimPrefix(r.URL.Path, "/")]
		if !ok {
			w.WriteHeader(404)
		}
		w.Write(b)
	}))
	defer gh.Close()
	old := appSource
	appSource = gh.URL + "/"
	defer func() { appSource = old }()
	st, _ := openStore(t.TempDir())
	a := newApp(st, t.TempDir())
	st.edit(func(d *Data) error { d.Users = []*User{{ID: 1, Name: "x", Token: "tok", Enabled: true}}; return nil })
	get := func(p, rng string) *httptest.ResponseRecorder {
		w, r := httptest.NewRecorder(), httptest.NewRequest("GET", p, nil)
		if rng != "" {
			r.Header.Set("Range", rng)
		}
		a.serveSub(w, r)
		return w
	}
	if a.apps.check(context.Background()) == nil || get("/s/tok/app/latest.json", "").Code != 404 {
		t.Fatal("nothing was published yet")
	}
	publish("2.7.0", "")
	if err := a.apps.check(context.Background()); err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(get("/s/tok/app/latest.json", "").Body.Bytes(), files["latest.json"]) || !bytes.Equal(get("/s/tok/app/w", "").Body.Bytes(), exe) || !bytes.Equal(get("/s/tok/app/AcclineVPN.apk", "bytes=9000-").Body.Bytes(), apk[9000:]) {
		t.Fatal("wrong files")
	}
	for _, p := range []string{"/s/nobody/app/latest.json", "/s/tok/app/../traverse.json", "/s/tok/app/w.part-aa", "/s/tok/app/"} {
		if get(p, "").Code != 404 {
			t.Fatal(p, "was served")
		}
	}
	// A half-finished or damaged release never replaces the one users have.
	files["w.part-ab"] = files["w.part-ab"][1:]
	apk = append(apk, 1)
	files["AcclineVPN.apk"] = apk
	exe = append(exe, 2)
	publish("2.8.0", "")
	if a.apps.check(context.Background()) == nil || a.apps.rel.Version != "2.7.0" {
		t.Fatal("offered an incomplete release")
	}
	publish("2.9.0", "/../x")
	if a.apps.check(context.Background()) == nil {
		t.Fatal("accepted a bad name")
	}
	b := newApp(st, t.TempDir())
	if b.apps.rel == nil || b.apps.rel.Version != "2.7.0" || !b.apps.have(b.apps.rel.Files["win"]) {
		t.Fatal("the release was lost after a restart")
	}
}

// The whole way to a certificate for an IP, against Let's Encrypt's own test server. TRAVERSE_PEBBLE is its folder.
func TestFixedLink(t *testing.T) {
	st, _ := openStore(t.TempDir())
	a := newApp(st, t.TempDir())
	u := &User{ID: 1, Name: "x", Token: "tok", Enabled: true}
	st.edit(func(d *Data) error {
		d.Users = []*User{u}
		d.Settings.ServerAddr, d.Settings.PanelPort = "127.0.0.1", 18443
		return nil
	})
	own, err := loadCert(st.dir, "127.0.0.1")
	if err != nil {
		t.Fatal(err)
	}
	h := sha256.Sum256(own.Certificate[0])
	a.pin = hex.EncodeToString(h[:])
	if a.subURL(u) != "" || a.fixedURL(u) != "" || len(a.homes(u)) != 1 {
		t.Fatal("no permanent link yet, only the pinned address")
	}
	ln, err := net.Listen("tcp", "127.0.0.1:18443")
	if err != nil {
		t.Skip(err)
	}
	go newServer(a.public()).Serve(newMux(ln, &tls.Config{GetCertificate: a.fixed.certFor(&own), NextProtos: []string{"http/1.1"}}))
	defer ln.Close()

	// An agent answers for the panel, inside the VPN only.
	ag := httptest.NewServer(passHome(func() home { return home{"127.0.0.1:18443", a.pin} }, http.NotFoundHandler()))
	defer ag.Close()
	ask := func(host, path string) *http.Response {
		q, _ := http.NewRequest("GET", ag.URL+path, nil)
		q.Host = host
		q.Header.Set("User-Agent", "Traverse/2.0 v2ray")
		r, err := http.DefaultClient.Do(q)
		if err != nil {
			t.Fatal(err)
		}
		r.Body.Close()
		return r
	}
	inside := func() {
		t.Helper()
		if r := ask(insideHost, "/s/tok"); r.StatusCode != 200 || r.Header.Get("Traverse-Home") == "" {
			t.Fatal("not answered inside the VPN", r.Status)
		}
		for _, x := range [][2]string{{"example.com", "/s/tok"}, {insideHost, "/s/nobody"}, {insideHost, "/" + st.Settings().BasePath + "/"}} {
			if ask(x[0], x[1]).StatusCode != 404 {
				t.Fatal("answered", x)
			}
		}
	}
	inside()

	dir := os.Getenv("TRAVERSE_PEBBLE")
	if dir == "" {
		t.Skip("TRAVERSE_PEBBLE is not set")
	}
	ca, err := os.ReadFile(dir + "/ca.pem")
	if err != nil {
		t.Fatal(err)
	}
	acmeRoots, acmeLocal, acmeListen, acmeURL = x509.NewCertPool(), true, ":5002", "https://127.0.0.1:14000/dir"
	acmeRoots.AppendCertsFromPEM(ca)
	a.keepFixed(context.Background(), false)
	if v := a.fixedView(); v["ready"] != true {
		t.Fatal(v)
	}
	if a.subURL(u) != "" {
		t.Fatal("the link changed before the admin chose it")
	}
	st.edit(func(d *Data) error { d.Settings.FixedLink = true; return nil })
	if a.subURL(u) != "https://127.0.0.1:18443/s/tok" || a.homes(u)[0]["pin"] != a.pin {
		t.Fatal(a.subURL(u), a.homes(u))
	}
	// An ordinary app, which trusts only public certificates, opens the link.
	pool := x509.NewCertPool()
	r, err := (&http.Client{Transport: &http.Transport{TLSClientConfig: &tls.Config{InsecureSkipVerify: true}}}).Get("https://127.0.0.1:15000/roots/0")
	if err != nil {
		t.Fatal(err)
	}
	root, _ := io.ReadAll(r.Body)
	pool.AppendCertsFromPEM(root)
	c := &http.Client{Transport: &http.Transport{TLSClientConfig: &tls.Config{RootCAs: pool}}}
	if r, err = c.Get(a.subURL(u)); err != nil || r.StatusCode != 200 || r.Header.Get("New-Url") != "" {
		t.Fatal(err, r)
	}
	w, q := httptest.NewRecorder(), httptest.NewRequest("GET", "/s/tok", nil)
	q.Host = "old-name.trycloudflare.com"
	a.serveSub(w, q)
	if w.Header().Get("New-Url") != a.subURL(u) || w.Header().Get("Moved-Permanently-To") != a.subURL(u) {
		t.Fatal("apps on the old address were not told", w.Header())
	}
	inside()
	first := a.fixed.cert
	a.keepFixed(context.Background(), true)
	if a.fixed.cert != first {
		t.Fatal("renewed too early")
	}
	a.fixed.cert.Leaf.NotAfter = time.Now().Add(30 * time.Hour)
	a.fixed.cert.Leaf.NotBefore = time.Now().Add(-130 * time.Hour)
	a.keepFixed(context.Background(), true)
	if a.fixed.cert == first {
		t.Fatal("not renewed")
	}
	if b := newApp(st, t.TempDir()); !b.fixed.ready("127.0.0.1") {
		t.Fatal("lost after a restart")
	}
	// A name gets the usual certificate, which lasts for months.
	st.edit(func(d *Data) error { d.Settings.SubHost = "localhost"; return nil })
	a.keepFixed(context.Background(), true)
	if v := a.fixedView(); v["ready"] != true || time.Until(a.fixed.cert.Leaf.NotAfter) < 30*24*time.Hour {
		t.Fatal("a name", v)
	}
	st.edit(func(d *Data) error { d.Settings.SubHost = ""; return nil })
	a.keepFixed(context.Background(), true)
	// One of the panel's own connections has the port: it is borrowed for the check.
	a.fixed.cert.Leaf.NotAfter, a.fixed.cert.Leaf.NotBefore = time.Now().Add(20*time.Hour), time.Now().Add(-130*time.Hour)
	was, lent := a.fixed.cert, 0
	oldBorrow := borrowPort
	defer func() { borrowPort = oldBorrow }()
	acmeListen = ":18443"
	borrowPort = func(port int) (func(), error) {
		l, err := net.Listen("tcp", ":5002")
		if err != nil {
			return nil, err
		}
		lent++
		go func() {
			for {
				c, err := l.Accept()
				if err != nil {
					return
				}
				go func() {
					d, err := net.Dial("tcp", fmt.Sprintf("127.0.0.1:%d", port))
					if err != nil {
						c.Close()
						return
					}
					go func() { io.Copy(d, c); d.Close() }()
					io.Copy(c, d)
					c.Close()
				}()
			}
		}()
		return func() { l.Close(); lent-- }, nil
	}
	a.keepFixed(context.Background(), true)
	if v := a.fixedView(); a.fixed.cert == was || v["error"] != "" || lent != 0 {
		t.Fatal("not renewed while the port is in use", v, lent)
	}
	acmeListen = ":18443" // busy, and it cannot be borrowed
	borrowPort = func(int) (func(), error) { return nil, errors.New("no") }
	a.fixed.cert.Leaf.NotAfter = time.Now().Add(20 * time.Hour)
	a.fixed.cert.Leaf.NotBefore = time.Now().Add(-130 * time.Hour)
	a.keepFixed(context.Background(), true)
	if v := a.fixedView(); v["ready"] != true || v["error"] == "" {
		t.Fatal("a failed renewal must keep the working certificate", v)
	}
}
