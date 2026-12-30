package main

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/base64"
	"encoding/json"
	"encoding/pem"
	"io"
	"math/big"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"
)

func TestExtConfig(t *testing.T) {
	st, _ := openStore(t.TempDir())
	a := newApp(st, t.TempDir())
	st.edit(func(d *Data) error {
		d.Settings.ServerAddr, d.Settings.Country, d.Settings.SetupDone = "127.0.0.1", "DE", true
		d.NextID = 50
		d.Servers = append(d.Servers, &Server{ID: 7, Name: "NL", Country: "NL", Addr: "203.0.113.9", Enabled: true})
		d.Inbounds = append(d.Inbounds, &Inbound{ID: 1, Server: 0, Kind: "reality", Port: 443, Enabled: true, Target: "www.example.com:443", Private: "x", Public: "y"},
			&Inbound{ID: 2, Server: 7, Kind: "reality", Port: 443, Enabled: true, Target: "www.example.com:443", Private: "x", Public: "y"})
		d.Users = append(d.Users, &User{ID: 3, Name: "a", UUID: newUUID(), Token: randHex(16), Enabled: true})
		return nil
	})
	c, err := a.configFor(0)
	if err != nil {
		t.Fatal(err)
	}
	b, _ := json.Marshal(c)
	for _, want := range []string{`"tag":"ext"`, `"tag":"ext7"`, `"port":30301`, `"balancerTag":"to7"`, `"tag":"to7"`} {
		if !strings.Contains(string(b), want) {
			t.Fatal("no", want, string(b))
		}
	}
	if strings.Contains(string(b), "tproxy") {
		t.Fatal("doors for phones without IKEv2")
	}
	st.edit(func(d *Data) error { d.Settings.ExtOff = true; return nil })
	c, _ = a.configFor(0)
	if b, _ = json.Marshal(c); strings.Contains(string(b), `"ext`) {
		t.Fatal("switched off, still there")
	}
}

func TestExtRefuses(t *testing.T) {
	for _, h := range []string{"localhost", "a.localhost.", "127.0.0.1", "::1", "10.1.2.3", "192.168.1.1", "169.254.169.254", "0.0.0.0", "fc00::1"} {
		if !private(h) {
			t.Error(h)
		}
	}
	for _, h := range []string{"example.com", "1.1.1.1", "2606:4700::1111"} {
		if private(h) {
			t.Error(h)
		}
	}
	st, _ := openStore(t.TempDir())
	w := newWebProxy(newApp(st, t.TempDir()), &tls.Certificate{})
	for _, c := range []struct {
		method, target, auth string
		want                 int
	}{{"GET", "/", "", 404}, {"GET", "/s/abc", "Basic eDp5", 404}, {"CONNECT", "example.com:443", "", 407}, {"GET", "http://example.com/", "", 407}, {"CONNECT", "example.com:443", "Basic dTEtZXh0Ondyb25n", 407}} {
		r, _ := http.NewRequest(c.method, "http://x/", nil)
		if r.URL, _ = url.Parse(c.target); c.method == "CONNECT" {
			r.URL, r.Host = &url.URL{Host: c.target}, c.target
		}
		r.Header.Set("Proxy-Authorization", c.auth)
		rec := &recorder{h: http.Header{}}
		w.ServeHTTP(rec, r)
		if rec.code != c.want {
			t.Error(c.method, c.target, c.auth, rec.code)
		}
	}
}

type recorder struct {
	h    http.Header
	code int
}

func (r *recorder) Header() http.Header         { return r.h }
func (r *recorder) Write(b []byte) (int, error) { return len(b), nil }
func (r *recorder) WriteHeader(c int)           { r.code = c }

// logged is a log that can be read while it is being written.
type logged struct {
	mu sync.Mutex
	b  strings.Builder
}

func (l *logged) Write(p []byte) (int, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.b.Write(p)
}

func (l *logged) String() string {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.b.String()
}

// extWorld is a panel with real Xray here and in one other location, two sites to visit and a running browser proxy.
type extWorld struct {
	a      *App
	st     *Store
	cert   tls.Certificate
	root   []byte
	site   string
	l1, l2 net.Listener
	said   *logged
	port   int
}

func newExtWorld(t *testing.T) *extWorld {
	bin, site := os.Getenv("TRAVERSE_REAL"), os.Getenv("TRAVERSE_SITE")
	if bin == "" {
		t.Skip("TRAVERSE_REAL is not set")
	}
	page := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		io.Copy(io.Discard, r.Body)
		w.Header().Set("X-Saw", r.Header.Get("Proxy-Authorization"))
		if r.URL.Path == "/204" {
			w.WriteHeader(204)
			return
		}
		w.Write([]byte(strings.Repeat("x", 100000)))
	})
	listen := func() net.Listener {
		l, err := net.Listen("tcp", net.JoinHostPort(site, "0"))
		if err != nil {
			t.Fatal(err)
		}
		return l
	}
	l1, l2 := listen(), listen()
	go http.Serve(l1, page)
	cert, root := testChain(t)
	go http.Serve(tls.NewListener(l2, &tls.Config{Certificates: []tls.Certificate{cert}}), page)

	l3, err := net.Listen("tcp", "127.0.0.1:0") // the site that REALITY borrows its look from
	if err != nil {
		t.Fatal(err)
	}
	go (&http.Server{Handler: page}).Serve(tls.NewListener(l3, &tls.Config{Certificates: []tls.Certificate{cert}, NextProtos: []string{"h2", "http/1.1"}}))
	_, camo, _ := net.SplitHostPort(l3.Addr().String())

	dir := t.TempDir()
	st, _ := openStore(dir)
	a := newApp(st, bin)
	t.Cleanup(a.xr.Stop)
	a.fixed.use(&cert)
	a.web = newWebProxy(a, &cert)
	st.edit(func(d *Data) error {
		d.Settings.ServerAddr, d.Settings.Country, d.Settings.SetupDone = "127.0.0.1", "DE", true
		d.NextID = 50
		d.Servers = append(d.Servers, &Server{ID: 7, Name: "NL", Country: "NL", Addr: "127.0.0.1", Enabled: true})
		d.Users = append(d.Users, &User{ID: 3, Name: "a", UUID: newUUID(), Token: randHex(16), Enabled: true})
		return nil
	})
	if r, err := a.addKinds(0, []string{"reality"}); err != nil {
		t.Fatal(r, err)
	}
	// it becomes the way into the other location, on a port of its own: both servers are this computer
	st.edit(func(d *Data) error {
		d.Inbounds[0].Server, d.Inbounds[0].Target, d.Inbounds[0].Port = 7, "localhost:"+camo, pickPort(false)
		return nil
	})
	if r, err := a.addKinds(0, []string{"vmess-tcp"}); err != nil {
		t.Fatal(r, err)
	}
	far, err := a.configFor(7)
	if err != nil {
		t.Fatal(err)
	}
	delete(far, "api")
	delete(far, "metrics")
	ins := []M{}
	for _, in := range far["inbounds"].([]M) {
		if strings.HasPrefix(in["tag"].(string), "in-") {
			ins = append(ins, in)
		}
	}
	far["inbounds"], far["routing"], far["log"] = ins, M{"rules": []any{}}, M{"loglevel": "info"}
	far["outbounds"] = []any{M{"protocol": "freedom", "tag": "direct", "settings": M{"finalRules": []M{{"action": "allow"}}}}}
	for k := range far {
		if strings.HasPrefix(k, "_") {
			delete(far, k)
		}
	}
	b, _ := json.Marshal(far)
	conf := filepath.Join(dir, "far.json")
	os.WriteFile(conf, b, 0o600)
	said := &logged{}
	x := exec.Command(filepath.Join(bin, "xray"), "run", "-c", conf)
	x.Stdout, x.Env = said, append(os.Environ(), "XRAY_LOCATION_ASSET="+bin)
	if err := x.Start(); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { x.Process.Kill(); x.Wait() })
	if err := a.Sync(); err != nil {
		t.Fatal(err, a.xr.log.all())
	}
	a.web.keep()
	time.Sleep(3 * time.Second)
	port := a.web.running()
	if port == 0 {
		t.Fatal("the proxy did not start")
	}
	t.Cleanup(func() { st.edit(func(d *Data) error { d.Settings.ExtOff = true; return nil }); a.web.keep() })
	return &extWorld{a, st, cert, root, site, l1, l2, said, port}
}

// With TRAVERSE_REAL and TRAVERSE_SITE: a browser's proxy, out of this server and out of another location.
func TestRealExt(t *testing.T) {
	w := newExtWorld(t)
	a, st, site, l1, l2, said, port := w.a, w.st, w.site, w.l1, w.l2, w.said, w.port
	started := func() int64 { _, s := a.xr.Running(); return s.UnixNano() }
	first := started()
	u, _ := st.User(3)
	client := func(name, pass string) *http.Client {
		p := &url.URL{Scheme: "https", Host: "127.0.0.1:" + strconv.Itoa(port), User: url.UserPassword(name, pass)}
		return &http.Client{Timeout: 15 * time.Second, Transport: &http.Transport{Proxy: http.ProxyURL(p), TLSClientConfig: &tls.Config{InsecureSkipVerify: true}, DisableKeepAlives: true}}
	}
	for _, name := range []string{"u3-ext", "u3-ext.7"} {
		for _, to := range []string{"http://" + l1.Addr().String() + "/", "https://" + l2.Addr().String() + "/"} {
			r, err := client(name, proxyPass(u)).Post(to, "text/plain", strings.NewReader(strings.Repeat("u", 5000)))
			if err != nil {
				t.Fatal(name, to, err, a.xr.log.all(), said.String())
			}
			n, err := io.Copy(io.Discard, r.Body)
			r.Body.Close()
			if r.StatusCode != 200 || n != 100000 || err != nil || r.Header.Get("X-Saw") != "" {
				t.Fatal(name, to, r.Status, n, err, r.Header.Get("X-Saw"), "\nFAR:", said.String(), "\nHERE:", strings.Join(a.xr.log.all(), "\n"))
			}
		}
	}
	if !strings.Contains(said.String(), site) {
		t.Fatal("did not go through the other location:", said.String())
	}
	time.Sleep(time.Second)
	us, ips := a.web.take()
	if c := us["u3-ext"]; c == nil || c.Down < 400000 || c.Down > 500000 || c.Up < 20000 || len(ips["u3-ext"]) != 1 {
		t.Fatal("counted", us["u3-ext"], ips)
	}
	a.account(0, time.Now(), 10, us, nil, ips, 0)
	if x, _ := st.User(3); x.Used < 420000 {
		t.Fatal("not booked", x.Used)
	}
	if _, err := client("u3-ext", "wrong").Get("http://" + l1.Addr().String()); err == nil {
		if r, _ := client("u3-ext", "wrong").Get("http://" + l1.Addr().String()); r.StatusCode != 407 {
			t.Fatal("wrong password", r.Status)
		}
	}
	if r, err := client("u3-ext.9", proxyPass(u)).Get("http://" + l1.Addr().String()); err != nil || r.StatusCode != 403 {
		t.Fatal("a location that is not there", err)
	}
	// a new plan needs no restart, and an ended one is cut off at once
	st.edit(func(d *Data) error {
		d.Users = append(d.Users, &User{ID: 4, Name: "b", UUID: newUUID(), Token: randHex(16), Enabled: true})
		return nil
	})
	a.Sync()
	n4, _ := st.User(4)
	c, err := tls.Dial("tcp", "127.0.0.1:"+strconv.Itoa(port), &tls.Config{InsecureSkipVerify: true})
	if err != nil {
		t.Fatal(err)
	}
	defer c.Close()
	req := &http.Request{Method: "CONNECT", URL: &url.URL{Opaque: l1.Addr().String()}, Host: l1.Addr().String(), Header: http.Header{}}
	req.Header.Set("Proxy-Authorization", "Basic "+basicOf("u4-ext", proxyPass(n4)))
	req.Write(c)
	head := make([]byte, 39)
	if _, err := io.ReadFull(c, head); err != nil || !strings.Contains(string(head), "200") {
		t.Fatal("new plan:", string(head), err)
	}
	st.edit(func(d *Data) error { d.Users[1].Enabled = false; return nil })
	a.web.keep()
	c.SetReadDeadline(time.Now().Add(3 * time.Second))
	if _, err := c.Read(head); err == nil || strings.Contains(err.Error(), "timeout") {
		t.Fatal("an ended plan stays connected", err)
	}
	if first != started() {
		t.Log("note: Xray restarted for the new plan")
	}
}

func basicOf(u, p string) string { return base64.StdEncoding.EncodeToString([]byte(u + ":" + p)) }

// With TRAVERSE_BROWSER too: the built extensions in real browsers (ext/test.mjs says which).
func TestRealExtBrowser(t *testing.T) {
	which := os.Getenv("TRAVERSE_BROWSER")
	if which == "" {
		t.Skip("TRAVERSE_BROWSER is not set")
	}
	w := newExtWorld(t)
	a, st := w.a, w.st
	panel, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	st.edit(func(d *Data) error {
		d.Settings.PanelPort, d.Settings.FixedLink = panel.Addr().(*net.TCPAddr).Port, true
		return nil
	})
	go http.Serve(tls.NewListener(panel, &tls.Config{Certificates: []tls.Certificate{w.cert}}), http.HandlerFunc(a.serveSub))
	// what the test in the browser cannot see or do by itself
	total := map[string]int64{}
	control := httptest.NewServer(http.HandlerFunc(func(rw http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/end", "/back":
			st.edit(func(d *Data) error { d.Users[0].Enabled = r.URL.Path == "/back"; return nil })
			a.web.keep()
		case "/stop", "/start":
			st.edit(func(d *Data) error { d.Settings.ExtOff = r.URL.Path == "/stop"; return nil })
			a.web.keep()
		}
		us, _ := a.web.take()
		if c := us["u3-ext"]; c != nil {
			total["bytes"] += c.Up + c.Down
		}
		reply(rw, 200, M{"bytes": total["bytes"], "far": strings.Count(w.said.String(), w.site)})
	}))
	defer control.Close()
	ca := filepath.Join(t.TempDir(), "root.pem")
	os.WriteFile(ca, w.root, 0o600)
	u, _ := st.User(3)
	cmd := exec.Command("node", "ext/test.mjs", which)
	cmd.Env = append(os.Environ(), "LINK=https://"+panel.Addr().String()+"/s/"+u.Token, "HTTP_SITE=http://"+w.l1.Addr().String(),
		"HTTPS_SITE=https://"+w.l2.Addr().String(), "CONTROL="+control.URL, "ROOT="+ca)
	out, err := cmd.CombinedOutput()
	t.Log(string(out))
	if err != nil {
		t.Fatal(err, "\nHERE\n", strings.Join(a.xr.log.all(), "\n"), "\nFAR\n", w.said.String())
	}
}

// testChain is a certificate for 127.0.0.1 signed by a root of its own: browsers do not accept a root as a site's certificate.
func testChain(t *testing.T) (tls.Certificate, []byte) {
	now := time.Now()
	key := func() *ecdsa.PrivateKey { k, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader); return k }
	rk, lk := key(), key()
	root := &x509.Certificate{SerialNumber: big.NewInt(1), Subject: pkix.Name{CommonName: "Test root"}, NotBefore: now.Add(-time.Hour), NotAfter: now.Add(48 * time.Hour), IsCA: true, BasicConstraintsValid: true, KeyUsage: x509.KeyUsageCertSign}
	rd, err := x509.CreateCertificate(rand.Reader, root, root, &rk.PublicKey, rk)
	if err != nil {
		t.Fatal(err)
	}
	leaf := &x509.Certificate{SerialNumber: big.NewInt(2), Subject: pkix.Name{CommonName: "127.0.0.1"}, NotBefore: now.Add(-time.Hour), NotAfter: now.Add(48 * time.Hour), IPAddresses: []net.IP{net.ParseIP("127.0.0.1"), net.ParseIP(os.Getenv("TRAVERSE_SITE"))}, DNSNames: []string{"localhost"}, KeyUsage: x509.KeyUsageDigitalSignature, ExtKeyUsage: []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth}}
	ld, err := x509.CreateCertificate(rand.Reader, leaf, root, &lk.PublicKey, rk)
	if err != nil {
		t.Fatal(err)
	}
	return tls.Certificate{Certificate: [][]byte{ld, rd}, PrivateKey: lk}, pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: rd})
}

// The customer's page is told of a store only by an address that really is one.
func TestExtStores(t *testing.T) {
	t.Setenv("TRAVERSE_APART", "off")
	st, _ := openStore(t.TempDir())
	bin := t.TempDir()
	fake, _ := os.ReadFile("testdata/xray")
	os.WriteFile(filepath.Join(bin, "xray"), fake, 0o755)
	a := newApp(st, bin)
	set := func(c, f string) error {
		_, err := a.changeSettings(func(n *Settings) error { n.ServerAddr, n.ExtChrome, n.ExtFirefox = "192.0.2.1", c, f; return nil })
		return err
	}
	if m := a.extStores(); m["chrome"] != nil || m["firefox"] != "acclinevpn.xpi" {
		t.Fatal(m)
	}
	st.edit(func(d *Data) error {
		d.Users = []*User{{ID: 1, Name: "a", UUID: newUUID(), Token: "0123456789abcdef", Enabled: true}}
		return nil
	})
	w := httptest.NewRecorder() // Firefox installs it only when it comes as this type, and not as a file to keep
	a.serveSub(w, httptest.NewRequest("GET", "/s/0123456789abcdef/acclinevpn.xpi", nil))
	if h := w.Header(); w.Code != 200 || h.Get("Content-Type") != "application/x-xpinstall" || h.Get("Content-Disposition") != "" || w.Body.Len() < 100000 {
		t.Fatal(w.Code, h, w.Body.Len())
	}
	if err := set("https://chromewebstore.google.com/detail/acclinevpn/abcdefghijklmnopabcdefghijklmnop?hl=en", "https://addons.mozilla.org/en-US/firefox/addon/acclinevpn/"); err != nil {
		t.Fatal(err)
	}
	if m := a.extStores(); m["chrome"] != "https://chromewebstore.google.com/detail/acclinevpn/abcdefghijklmnopabcdefghijklmnop?hl=en" || m["firefox"] != "https://addons.mozilla.org/firefox/downloads/latest/acclinevpn/latest.xpi" {
		t.Fatal(m)
	}
	for _, x := range [][2]string{{"javascript:alert(1)", ""}, {"https://evil.example/detail/x", ""}, {"", "https://addons.mozilla.org.evil.example/firefox/addon/x/"}, {"", "http://addons.mozilla.org/firefox/addon/x/"}, {"https://microsoftedge.microsoft.com/addons/detail/x", ""}} {
		if set(x[0], x[1]) == nil {
			t.Error("accepted", x)
		}
	}
	if err := set("", ""); err != nil {
		t.Fatal(err)
	}
}
