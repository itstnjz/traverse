package main

import (
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"
)

func init() { sideURL = "http://127.0.0.1:1/" } // tests download nothing

// TestReal sends traffic through every protocol with the real programs. It needs TRAVERSE_REAL, a folder with xray and mihomo,
// and a public address on this machine's loopback for the website (Xray refuses private ones).
func TestReal(t *testing.T) {
	bin, site := os.Getenv("TRAVERSE_REAL"), os.Getenv("TRAVERSE_SITE")
	if bin == "" {
		t.Skip("TRAVERSE_REAL is not set")
	}
	web, err := net.Listen("tcp", net.JoinHostPort(site, "0"))
	if err != nil {
		t.Fatal(err)
	}
	go http.Serve(web, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.Write([]byte(strings.Repeat("x", 100000))) }))
	st, _ := openStore(t.TempDir())
	a := newApp(st, bin)
	defer a.xr.Stop()
	st.edit(func(d *Data) error {
		d.Settings.ServerAddr, d.Settings.Country = "127.0.0.1", "DE"
		for n := range 2 {
			d.NextID++
			d.Users = append(d.Users, &User{ID: d.NextID, Name: "u" + strconv.Itoa(n), UUID: newUUID(), Token: randHex(16), Enabled: true})
		}
		return nil
	})
	ks := []string{"wireguard", "ss", "vmess-tcp", "tuic", "anytls", "mieru", "proxy", "ss2022"}
	if r, err := a.addKinds(0, ks); err != nil || len(r["added"].([]M)) != len(ks) {
		t.Fatal(r, err, a.xr.log.all())
	}
	time.Sleep(3 * time.Second)
	started := func() int64 { _, s := a.xr.Running(); return s.UnixNano() }
	first := started()

	// The client is mihomo with the very configuration that the panel hands out.
	client := func(u *User) (get func(name string) error, stop func()) {
		dir := t.TempDir()
		c := strings.Replace(clashConfig(a.endpoints(u, false)), "mixed-port: 7890\nmode: rule", "mixed-port: 17890\nmode: global\nexternal-controller: 127.0.0.1:17891", 1)
		os.WriteFile(filepath.Join(dir, "c.yaml"), []byte(c), 0o600)
		cmd := exec.Command(filepath.Join(bin, "mihomo"), "-d", dir, "-f", filepath.Join(dir, "c.yaml"))
		var out strings.Builder
		cmd.Stdout = &out
		if err := cmd.Start(); err != nil {
			t.Fatal(err)
		}
		time.Sleep(2 * time.Second)
		return func(name string) error {
			q, _ := http.NewRequest("PUT", "http://127.0.0.1:17891/proxies/GLOBAL", strings.NewReader(fmt.Sprintf(`{"name":%q}`, name)))
			if r, err := http.DefaultClient.Do(q); err != nil || r.StatusCode != 204 {
				return fmt.Errorf("cannot choose %s: %v %v %s", name, r, err, out.String())
			}
			p, _ := url.Parse("http://127.0.0.1:17890")
			r, err := (&http.Client{Timeout: 12 * time.Second, Transport: &http.Transport{Proxy: http.ProxyURL(p), DisableKeepAlives: true}}).Get("http://" + web.Addr().String() + "/")
			if err != nil {
				return err
			}
			b, _ := io.ReadAll(r.Body)
			if r.StatusCode != 200 || len(b) != 100000 {
				return fmt.Errorf("status %d, %d bytes", r.StatusCode, len(b))
			}
			return nil
		}, func() { cmd.Process.Kill(); cmd.Wait() }
	}
	try := func(u *User, want bool) {
		t.Helper()
		get, stop := client(u)
		defer stop()
		for _, e := range a.endpoints(u, false) {
			if err := get(e.Name); (err == nil) != want {
				t.Errorf("%s: %v", e.In.Kind, err)
			} else {
				t.Log(e.In.Kind, "ok", err)
			}
		}
	}
	users := func() []*User {
		l := st.Users()
		slices.SortFunc(l, func(a, b *User) int { return int(a.ID - b.ID) })
		return l
	}
	us := users()
	try(us[0], true)
	if box := filepath.Join(bin, "sing-box"); fileExists(box) {
		f := filepath.Join(t.TempDir(), "b.json")
		os.WriteFile(f, singBoxConfig(a.endpoints(us[0], false)), 0o600)
		if b, err := exec.Command(box, "check", "-c", f).CombinedOutput(); err != nil {
			t.Error("sing-box", string(b))
		}
	}
	read, _, err := a.xr.Stats()
	if x := read[userKey(us[0].ID, "")]; err != nil || x == nil || x.Down < 700000 || read[userKey(us[1].ID, "")] != nil {
		t.Fatal("traffic", x, err)
	}
	// The proxy, as Telegram uses it.
	var in *Inbound
	for _, i := range st.Inbounds() {
		if i.Kind == "proxy" {
			in = i
		}
	}
	through := func(u *User, scheme string) error {
		p := &url.URL{Scheme: scheme, Host: fmt.Sprintf("127.0.0.1:%d", in.Port), User: url.UserPassword(userKey(u.ID, ""), proxyPass(u))}
		r, err := (&http.Client{Timeout: 5 * time.Second, Transport: &http.Transport{Proxy: http.ProxyURL(p), DisableKeepAlives: true}}).Get("http://" + web.Addr().String() + "/")
		if err == nil && r.StatusCode != 200 {
			err = fmt.Errorf("status %d", r.StatusCode)
		}
		return err
	}
	for _, s := range []string{"socks5", "http"} {
		if err := through(us[0], s); err != nil {
			t.Error("proxy", s, err)
		}
	}
	// One user's plan ends and a new one comes, all without a restart.
	st.edit(func(d *Data) error {
		d.Users[0].Enabled = false
		d.NextID++
		d.Users = append(d.Users, &User{ID: d.NextID, Name: "new", UUID: newUUID(), Token: randHex(16), Enabled: true})
		return nil
	})
	if err := a.Sync(); err != nil {
		t.Fatal(err)
	}
	time.Sleep(time.Second)
	if started() != first {
		t.Error("Xray was restarted", a.xr.log.all())
	}
	us = users()
	try(us[1], true)
	try(us[2], true)
	if through(us[0], "socks5") == nil || through(us[2], "socks5") != nil {
		t.Error("the proxy lets the wrong people in")
	}
	us[0].Enabled = true // its links, as they were
	try(us[0], false)
	if started() != first {
		t.Error("Xray was restarted", a.xr.log.all())
	}
}

func TestMoreKinds(t *testing.T) {
	u := &User{ID: 700, Enabled: true, Name: "s", UUID: newUUID(), Apps: map[string]*AppUse{"mac": {}}}
	i := &Inbound{ID: 9, Kind: "wireguard", Port: 51820, Enabled: true}
	i.Private, i.Public = newWGKeys()
	seen := map[string]bool{}
	for _, p := range clientsFor(i, u) {
		for _, k := range append(p["allowedIPs"].([]string), p["publicKey"].(string)) {
			if seen[k] {
				t.Fatal("two devices share", k)
			}
			seen[k] = true
		}
		if ip, _, err := net.ParseCIDR(p["allowedIPs"].([]string)[1]); err != nil || ip.To4() != nil {
			t.Fatal(p, err)
		}
	}
	if len(seen) != 15 {
		t.Fatal(len(seen))
	}
	// What an app is told matches what the server expects of it.
	own := Endpoint{Name: "x", Addr: "9.9.9.9", Port: 51820, In: i, User: u.as("mac")}
	x, _ := url.Parse(own.Link())
	if a, _, _ := strings.Cut(x.Query().Get("address"), ","); !seen[a] || x.Query().Get("publickey") != i.Public {
		t.Fatal(own.Link())
	}
	for _, x := range []*User{{ID: 131071, UUID: "a"}, {ID: 1, UUID: "a"}} {
		if ip := net.ParseIP(wgFor(i, x, 7).v4); ip == nil || ip.To4()[1] < 80 || ip.To4()[1] > 95 {
			t.Fatal(ip)
		}
	}
	if f := string(wgFile(i, u, 5, "9.9.9.9", true)); !strings.Contains(f, "Jc = 5\n") || !strings.Contains(f, "Endpoint = 9.9.9.9:51820\n") {
		t.Fatal(f)
	}
	// An AcclineVPN app signs in there like any other app: the second program knows one login per person.
	n1, p1 := sideLogin(u)
	if n2, p2 := sideLogin(u.as("win")); n1 != n2 || p1 != p2 {
		t.Fatal("a link for our app carries a login that nobody knows")
	}
	// The second program knows everyone, and sends each to a door of Xray under their own name.
	in := []*Inbound{{ID: 3, Kind: "tuic", Port: 443, Enabled: true, Cert: "c", CertKey: "k"}, {ID: 4, Kind: "mieru", Port: 2053, Enabled: true}, {ID: 5, Kind: "anytls", Port: 2083}}
	c := normalize(sideConf(in, []*User{u}, func(*User, int64) bool { return true }))
	name, pass := sideLogin(u)
	if l := c["listeners"].([]any); len(l) != 2 || l[0].(M)["users"].(M)[name] != pass || l[1].(M)["users"].(M)["u700"] != pass {
		t.Fatal(l)
	}
	if r := c["rules"].([]any); len(r) != 3 || r[0] != "AND,((IN-NAME,in-3),(IN-USER,"+name+")),3-700" || r[2] != "MATCH,REJECT" {
		t.Fatal(r)
	}
	b, _ := json.Marshal(c)
	if m := sideRule.FindAllStringSubmatch(string(b), -1); len(m) != 2 || m[0][1] != name || m[1][2] != "700" {
		t.Fatal(m)
	}
	if p := publicPorts(M{"_side": c, "inbounds": []M{}}); !slices.Equal(p, []portUse{{443, true, false}, {2053, false, false}}) {
		t.Fatal(p)
	}
	if sideConf(in[2:], []*User{u}, func(*User, int64) bool { return true }) != nil {
		t.Fatal("a connection that is off was opened")
	}
	ss := Endpoint{Name: "x", Addr: "9.9.9.9", Port: 8880, In: &Inbound{Kind: "ss"}, User: u}.Link()
	if x, _ := url.Parse(ss); x.User.Username() != base64.RawURLEncoding.EncodeToString([]byte(ssClassic+":"+vpnPass(u))) {
		t.Fatal(ss)
	}
	if atLeast("2.17.0", 2, 18) || !atLeast("2.18.0", 2, 18) || !atLeast("3.0", 2, 18) || atLeast("", 2, 18) {
		t.Fatal("versions")
	}
}

func TestArvan(t *testing.T) {
	st, _ := openStore(t.TempDir())
	a := newApp(st, t.TempDir())
	i := &Inbound{Kind: "vless-ws", Name: "WS", Enabled: true, Path: "/abc123"}
	st.PutInbound(i)
	u := &User{ID: 77, Name: "s", UUID: newUUID(), Token: randHex(16), Enabled: true}
	st.edit(func(d *Data) error {
		d.Settings.ServerAddr, d.Settings.Country, d.Settings.BasePath, d.Settings.DirectSub, d.Settings.PanelPort = "9.9.9.9", "DE", "secretpath", false, 8443
		d.Users = []*User{u}
		d.Inbounds = append(d.Inbounds, &Inbound{ID: 90, Kind: "flux", Name: "F", Enabled: true, Path: "/fff123", Target: "a.com", TCP: []int{443}, UDP: []int{443}, Port: 443})
		return nil
	})
	// Their interface, as documented.
	var calls []string
	records := `[]`
	api := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		calls = append(calls, r.Method+" "+r.URL.Path+" "+string(b))
		switch {
		case r.Header.Get("Authorization") != "Apikey good":
			w.WriteHeader(401)
		case strings.HasSuffix(r.URL.Path, "/domains/cdn.example.com"):
			w.WriteHeader(404)
			w.Write([]byte(`{"message":"no such domain"}`))
		case strings.HasSuffix(r.URL.Path, "/dns-records") && r.Method == "GET":
			w.Write([]byte(`{"data":` + records + `}`))
		default:
			w.Write([]byte(`{"data":{}}`))
		}
	}))
	defer api.Close()
	old := arvanAPI
	arvanAPI = api.URL
	defer func() { arvanAPI = old }()
	save := func(b string) error {
		r := httptest.NewRequest("POST", "/x", strings.NewReader(b))
		r.SetPathValue("id", "0")
		_, err := a.saveArvan(r)
		if err != nil && strings.Contains(err.Error(), "Xray") { // it does not run here, so what was saved is taken back
			err = nil
		}
		return err
	}
	if err := save(`{"host":"cdn.example.com","key":"bad"}`); err == nil || !strings.Contains(err.Error(), "API key") {
		t.Fatal(err)
	}
	if err := save(`{"host":"9.9.9.9"}`); err == nil {
		t.Fatal("an address was accepted")
	}
	calls = nil
	if err := save(`{"host":"CDN.example.com","key":"good"}`); err != nil {
		t.Fatal(err)
	}
	if last := calls[len(calls)-1]; !strings.HasPrefix(last, "POST /domains/example.com/dns-records {") || !strings.Contains(last, `"ip":"9.9.9.9"`) || !strings.Contains(last, `"port":8443`) || !strings.Contains(last, `"name":"cdn"`) || !strings.Contains(last, `"upstream_https":"https"`) {
		t.Fatal(calls)
	}
	records = `[{"id":"r1","type":"a","name":"cdn"}]`
	if err := save(`{"host":"cdn.example.com","key":"good"}`); err != nil || !strings.HasPrefix(calls[len(calls)-1], "PUT /domains/example.com/dns-records/r1 {") {
		t.Fatal(err, calls)
	}
	records = `[{"id":"r1","type":"cname","name":"cdn"}]`
	if err := save(`{"host":"cdn.example.com","key":"good"}`); err == nil {
		t.Fatal("another record was overwritten")
	}

	st.edit(func(d *Data) error { d.Settings.ArvanHost, d.Settings.ArvanKey = "cdn.example.com", "good"; return nil })
	if b, _ := json.Marshal(a.settingsView()); strings.Contains(string(b), "good") {
		t.Fatal("the key is shown")
	}
	// Every connection that goes through a CDN has a second way in, also inside a Flux link.
	n := 0
	for _, e := range a.endpoints(u, true) {
		if l := e.Link(); e.In.Kind == "flux" {
			if x, _ := url.Parse(e.fluxLink(nil)); x.Query().Get("arvan") != "cdn.example.com" || x.Query().Get("path") != "/fff123" || x.Query().Get("host") != "" {
				t.Fatal(x)
			}
		} else if strings.Contains(l, "@cdn.example.com:443?") && strings.Contains(l, "host=cdn.example.com") {
			n++
		}
	}
	if n != 1 {
		t.Fatal(n)
	}
	// What arrives under the name reaches the connection and the subscription, and nothing of the panel.
	var saw *http.Request
	x, err := net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", i.LocalPort()))
	if err != nil {
		t.Fatal(err)
	}
	go http.Serve(x, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { saw = r; w.Write([]byte("xray")) }))
	defer x.Close()
	a.buildPanel()
	get := func(host, path string) (int, string) {
		r := httptest.NewRequest("GET", path, nil)
		r.Host = host
		r.Header.Set("X-Forwarded-For", "5.6.7.8, 1.1.1.1")
		w := httptest.NewRecorder()
		a.public().ServeHTTP(w, r)
		return w.Code, w.Body.String()
	}
	if c, b := get("cdn.example.com", "/abc123"); c != 200 || b != "xray" || saw.Header.Get("X-Forwarded-For") != "5.6.7.8" || saw.Header.Get("CF-Connecting-IP") != "5.6.7.8" {
		t.Fatal(c, b, saw)
	}
	if c, _ := get("cdn.example.com:8443", "/s/"+u.Token); c != 200 {
		t.Fatal(c)
	}
	if c, _ := get("9.9.9.9:8443", "/abc123"); c != 404 {
		t.Fatal(c)
	}
	for _, p := range []string{"/secretpath/", "/secretpath/api/state", "/", "/xyz"} {
		if c, _ := get("cdn.example.com", p); c != 404 {
			t.Fatal(p, c)
		}
	}
	v, _ := st.Server(0)
	proof := arvanProof(v, "secretpath")
	if c, b := get("cdn.example.com", proof); c != 200 || b != proof[1:] {
		t.Fatal(c, b)
	}
}

func TestCountry(t *testing.T) {
	bit := func(ip string, bits int) []byte {
		a := netip.MustParseAddr(ip).AsSlice()
		return pb(2, append(pb(1, a), 2<<3, byte(bits)))
	}
	b := append(pb(1, slices.Concat(pb(1, []byte("DE")), bit("5.9.0.0", 16), bit("2a01:4f8::", 32))), pb(1, slices.Concat(pb(1, []byte("CLOUDFLARE")), bit("5.9.1.0", 24)))...)
	b = append(b, pb(1, slices.Concat(pb(1, []byte("IR")), bit("5.9.2.0", 23)))...)
	for ip, want := range map[string]string{"5.9.1.7": "DE", "5.9.3.255": "IR", "5.9.4.0": "DE", "2a01:4f8:1::9": "DE", "5.10.0.1": "", "2a01:4f9::1": ""} {
		if c := geoFind(b, netip.MustParseAddr(ip)); c != want {
			t.Error(ip, c, want)
		}
	}
}

func TestMoreFiles(t *testing.T) {
	st, _ := openStore(t.TempDir())
	a := newApp(st, t.TempDir())
	u := &User{ID: 7, Name: "s", UUID: newUUID(), Token: "tok", Enabled: true}
	st.edit(func(d *Data) error {
		d.Settings.ServerAddr, d.Settings.Country, d.Settings.City, d.Settings.DirectSub = "9.9.9.9", "DE", "Frankfurt am Main", true
		d.Users = []*User{u}
		return nil
	})
	for _, k := range []string{"wireguard", "proxy"} {
		i := &Inbound{Kind: k, Name: k, Enabled: true}
		if err := a.prepare(i); err != nil {
			t.Fatal(err)
		}
		st.PutInbound(i)
	}
	l, keys := a.vpnFiles(u), map[string]int{}
	if len(l) != 2 {
		t.Fatal(l)
	}
	for _, f := range l {
		if f["kind"] == "SOCKS5 and HTTP" {
			if x, _ := url.Parse(f["link"].(string)); x.Query().Get("pass") != proxyPass(u) || x.Query().Get("server") != "9.9.9.9" {
				t.Fatal(f)
			}
			continue
		}
		for _, x := range f["files"].([]M) {
			n, _, b, ok := a.vpnFile(u, x["file"].(string))
			if !ok || n != "frankfurt-am.conf" || strings.Contains(string(b), "\nJc") != (x["label"] == "AmneziaWG") {
				t.Fatal(x, n, string(b))
			}
			keys[strings.Fields(string(b))[3]]++
		}
	}
	if len(keys) != 4 {
		t.Fatal("devices share a key", keys)
	}
	if _, _, _, ok := a.vpnFile(u, "0-999-1.conf"); ok {
		t.Fatal("a file that does not exist")
	}
	if n, _ := a.nativeLinks(u, "win"); len(n) != 0 {
		t.Fatal(n)
	}
	r := httptest.NewRequest("GET", "/s/tok", nil)
	w := httptest.NewRecorder()
	a.serveSub(w, r)
	b, _ := base64.StdEncoding.DecodeString(w.Body.String())
	if s := string(b); !strings.HasPrefix(s, "wireguard://") || strings.Contains(s, "socks") {
		t.Fatal(s)
	}
}

// What a user used is counted for all of their devices together, by the days of the place they live in.
func TestDays(t *testing.T) {
	st, err := openStore(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	if err := st.AddUsers([]*User{{Name: "a", Enabled: true}, {Name: "b", Enabled: true}}); err != nil {
		t.Fatal(err)
	}
	a := &App{st: st, live: map[int64]live{}}
	u := st.Users()[0]
	r := httptest.NewRequest("GET", "/s/x?tz=210&usage", nil)
	a.zoned(u, r)
	a.zoned(st.Users()[1], httptest.NewRequest("GET", "/s/x?tz=9999", nil))
	if l := st.Users(); l[0].Zone != 210 || l[1].Zone != 0 {
		t.Fatal(l[0].Zone, l[1].Zone)
	}
	at := time.Date(2026, 12, 25, 21, 0, 0, 0, time.UTC).Unix() // half past midnight in Tehran
	if d := time.Unix(st.Users()[0].day(at), 0).UTC().Format("01-02"); d != "12-26" {
		t.Error(d)
	}
	u = st.Users()[0]
	day, other := u.day(time.Now().Unix()), st.Users()[1].ID
	st.edit(func(d *Data) error {
		d.UserDays[day] = map[int64]int64{u.ID: 360, other: 5}
		d.UserDays[day-2*86400] = map[int64]int64{u.ID: 36}
		return nil
	})
	if got, want := a.subHeaders(u)["Traverse-Days"], time.Unix(day, 0).UTC().Format("2006-01-02")+";a0,0,10"; got != want {
		t.Error(got, want)
	}
}

// A sleeping phone keeps its VPN; what is left behind goes.
func TestStaleSessions(t *testing.T) {
	l := []session{
		{kind: "ikev2", kill: "1", secs: 40000, idle: 3000},                // screen off for 50 minutes
		{kind: "ikev2", kill: "2", secs: 90000, idle: 44000},               // gone since yesterday
		{kind: "ikev2", kill: "3", dev: "iphone-1", secs: 9000, idle: 900}, // before the phone changed networks
		{kind: "ikev2", kill: "4", dev: "iphone-1", secs: 700, idle: 600},  // its session now
		{kind: "ikev2", kill: "5", secs: 30, idle: 1 << 30},                // new, nothing sent yet
		{kind: "openvpn-udp", kill: "kill x", secs: 90000, idle: 90000},    // OpenVPN looks after its own
	}
	if got := strings.Join(stale(l), ","); got != "2,3" {
		t.Fatal(got)
	}
}

// The support sign-in reaches this panel through the main server, and nothing else.
func TestSupport(t *testing.T) {
	st, _ := openStore(t.TempDir())
	a := newApp(st, t.TempDir())
	st.edit(func(d *Data) error {
		d.Settings.ServerAddr, d.Settings.SupportID = "192.0.2.9", newUUID()
		d.Servers = []*Server{{ID: 3, Name: "B", Country: "de", Addr: "192.0.2.10", Enabled: true}}
		d.Users = []*User{{ID: 7, Name: "sara", UUID: newUUID(), Token: "tok", Enabled: true}}
		for i, x := range []struct {
			srv  int64
			kind string
		}{{0, "reality"}, {3, "reality"}, {0, "wireguard"}, {0, "ss"}} {
			d.Inbounds = append(d.Inbounds, &Inbound{ID: int64(20 + i), Server: x.srv, Kind: x.kind, Name: "x", Enabled: true, Port: 4000 + i, Target: "example.com", Private: "k", Public: "p", ShortID: "ab"})
		}
		return nil
	})
	id := st.Settings().SupportID
	c, err := a.configFor(0)
	if err != nil {
		t.Fatal(err)
	}
	b, _ := json.Marshal(c["inbounds"])
	if n := strings.Count(string(b), id); n != 1 {
		t.Fatal("signed in on", n, "connections")
	}
	r := c["routing"].(M)["rules"].([]any)
	if x, y := r[0].(M), r[1].(M); x["outboundTag"] != "inside" || y["outboundTag"] != "block" || y["user"].([]string)[0] != "u0" {
		t.Fatal(x, y)
	}
	c, _ = a.configFor(3)
	b, _ = json.Marshal(c["inbounds"])
	if y := c["routing"].(M)["rules"].([]any)[1].(M); strings.Count(string(b), id) != 1 || y["outboundTag"] != "block" || y["user"].([]string)[0] != "u0" {
		t.Fatal("another location does not carry it, or lets it go anywhere", y)
	}
	get := func() (l struct{ Links []string }) {
		w := httptest.NewRecorder()
		a.serveSub(w, httptest.NewRequest("GET", "/s/support.json", nil))
		json.Unmarshal(w.Body.Bytes(), &l)
		return
	}
	if l := get().Links; len(l) != 2 || !strings.Contains(l[0], id+"@192.0.2.9:4000") || !strings.Contains(l[1], id+"@192.0.2.10:4001") {
		t.Fatal(l)
	}
	if v, _ := json.Marshal(a.settingsView()); strings.Contains(string(v), id) {
		t.Fatal("shown in the settings")
	}
	st.edit(func(d *Data) error { d.Settings.NoSupport = true; return nil })
	c, _ = a.configFor(0)
	b, _ = json.Marshal(c)
	if strings.Contains(string(b), id) || len(get().Links) != 0 {
		t.Fatal("still there after it was turned off")
	}
}
