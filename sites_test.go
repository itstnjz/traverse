package main

import (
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
	"sync"
	"testing"
	"time"
)

func TestSites(t *testing.T) {
	for in, want := range map[string]string{"rr3.sn-4g5e6nsz.googlevideo.com": "googlevideo.com", "www.bbc.co.uk": "bbc.co.uk", "x.com": "x.com", "a.b.sahibinden.com.tr": "sahibinden.com.tr", "digikala.ir": "digikala.ir", "t.co": "t.co",
		"149.154.167.51": "telegram.org", "8.8.8.8": "ip", "[2001:b28:f23d:f001::a]": "telegram.org", "localhost": "ip", "bad\"name.com": "ip", "WWW.Example.COM.": "example.com"} {
		if got := siteOf(in); got != want {
			t.Error(in, got)
		}
	}
	w := siteWatch{runs: true}
	stamp := func(d time.Duration) string { return time.Now().Add(d).Format("2006/01/02 15:04:05.000000 ") }
	at, later := stamp(-2700*time.Millisecond), stamp(-1500*time.Millisecond)
	open := func(id, dest, name string, port int) {
		if name != "" {
			w.line(at + "[Info] [" + id + "] app/dispatcher: sniffed domain: " + name)
		}
		w.line(at + "[Info] [" + id + "] proxy/freedom: connection opened to tcp:" + dest + ", local endpoint 10.0.0.2:" + strconv.Itoa(port) + ", remote endpoint 1.2.3.4:443")
	}
	key := func(port uint16) sockKey {
		return sockKey{netip.AddrPortFrom(netip.MustParseAddr("10.0.0.2"), port), netip.MustParseAddrPort("1.2.3.4:443")}
	}
	w.line(at + "from 9.9.9.9:555 accepted tcp:www.a.com:443 [in-1 >> direct] email: u7-win")
	w.line(later + "from 9.9.9.8:555 accepted tcp:www.a.com:443 [in-1 >> direct] email: u8")
	open("1", "www.a.com:443", "", 1001)
	at = later
	open("2", "www.a.com:443", "", 1002)
	w.moved(key(1001), 10, 1000, false)
	w.moved(key(1001), 15, 4000, true)
	w.moved(key(1002), 1, 2, true)
	w.moved(key(1003), 5, 50, true) // over before the log tells about it
	open("3", "1.2.3.4:443", "cdn.b.org", 1003)
	w.moved(key(1004), 9, 9, true) // not one of Xray's
	// two people ask for the same thing in the same moment: nobody is blamed
	w.line(at + "from 9.9.9.9:556 accepted tcp:same.com:443 [in-1 >> direct] email: u7")
	w.line(at + "from 9.9.9.8:556 accepted tcp:same.com:443 [in-1 >> direct] email: u8")
	open("4", "same.com:443", "", 1005)
	w.moved(key(1005), 3, 30, true)
	// unless each has a lane
	for _, x := range []string{"7", "8"} {
		w.line(at + "from 9.9.9.9:557 accepted tcp:lane.com:443 [in-1 -> user0" + x + "] email: u" + x)
		w.line(at + "[Info] [5" + x + "] app/dispatcher: taking detour [user0" + x + "] for [tcp:lane.com:443]")
	}
	open("58", "lane.com:443", "", 1008)
	open("57", "lane.com:443", "", 1007)
	w.moved(key(1007), 7, 70, true)
	w.moved(key(1008), 8, 80, true)
	if !w.line(at+"[Info] app/dns: returning 1 IP(s)") || !w.line(at+"from 1.1.1.1:5 rejected  proxy/vless/encoding: failed") || w.line(at+"[Warning] core: started") || w.line("Xray 26") {
		t.Error("the wrong lines are kept")
	}
	o := w.take()
	if o["u7-win"]["a.com"] != (siteUse{15, 4000, 1}) || o["u8"]["a.com"] != (siteUse{1, 2, 1}) || o[""]["b.org"] != (siteUse{5, 50, 1}) || o[""]["same.com"] != (siteUse{3, 30, 1}) || o["u7"]["lane.com"] != (siteUse{7, 70, 1}) || o["u8"]["lane.com"] != (siteUse{8, 80, 1}) || len(w.conns)+len(w.wait)+len(w.names)+len(w.dials) != 0 || w.take() != nil {
		t.Fatal(o, w.conns, w.who)
	}

	s := &siteStore{dir: filepath.Join(t.TempDir(), "sites")}
	now := time.Now()
	s.book(o, now.AddDate(0, 0, -40), true)
	s.book(o, now.AddDate(0, 0, -3), true)
	s.book(o, now, true)
	s.book(siteMap{"u7": {"a.com": {1, 1, 1}}}, now, false)
	if m, n := s.sum(1, 0); m["a.com"] != (siteUse{17, 4003, 3}) || n["a.com"] != 2 {
		t.Fatal(m, n)
	}
	if m, _ := s.sum(7, 7); m["a.com"] != (siteUse{30, 8000, 2}) || len(m) != 2 {
		t.Fatal(m)
	}
	if l, _ := filepath.Glob(filepath.Join(s.dir, "*.json")); len(l) != 1 { // today's comes with the flush, the oldest is gone
		t.Fatal(l)
	}
	s.flush()
	s = &siteStore{dir: s.dir}
	s.forget(7)
	if m, _ := s.sum(30, 7); len(m) != 0 {
		t.Fatal(m)
	}
	if m, _ := s.sum(30, 8); m["a.com"][2] != 2 {
		t.Fatal(m)
	}
	s.forget(0)
	if m, _ := s.sum(30, 8); len(m) != 0 {
		t.Fatal(m)
	}
	if m, _ := s.sum(30, 0); m["a.com"][1] != 8005 {
		t.Fatal(m)
	}
	big := map[string]siteUse{}
	for i := range 200 {
		big[strconv.Itoa(i)] = siteUse{0, int64(i), 1}
	}
	if trim(big, 80); len(big) != 81 || big["other"][1] != 119*60 || big["199"][1] != 199 {
		t.Fatal(len(big), big["other"])
	}
}

// Nobody is counted by name unless it was chosen, and then the users are told.
func TestSitesChoice(t *testing.T) {
	st, _ := openStore(t.TempDir())
	a := newApp(st, t.TempDir())
	st.edit(func(d *Data) error {
		d.Settings.ServerAddr, d.Settings.Country = "9.9.9.9", "DE"
		d.Users = []*User{{ID: 7, Name: "sara", UUID: newUUID(), Token: "tok", Enabled: true}}
		d.Servers = append(d.Servers, &Server{ID: 50, Name: "Old", Country: "US", Addr: "8.8.8.8", Enabled: true, App: "2.19.1"}, &Server{ID: 51, Name: "New", Country: "NL", Addr: "7.7.7.7", Enabled: true, App: "2.20.0"})
		return nil
	})
	page := func() string {
		w := httptest.NewRecorder()
		r := httptest.NewRequest("GET", "/s/tok", nil)
		r.Header.Set("Accept", "text/html")
		a.serveSub(w, r)
		return w.Body.String()
	}
	for _, x := range []struct{ mode, here, old, fresh, access string }{{"", "info", "warning", "info", "none"}, {"off", "warning", "warning", "warning", "none"}, {"users", "info", "warning", "info", ""}} {
		st.edit(func(d *Data) error { d.Settings.Sites = x.mode; return nil })
		for id, want := range map[int64]string{0: x.here, 50: x.old, 51: x.fresh} {
			c, err := a.configFor(id)
			if err != nil {
				t.Fatal(err)
			}
			l := c["log"].(M)
			if v, _ := l["access"].(string); l["loglevel"] != want || id != 50 && v != x.access || id == 50 && v != "none" {
				t.Error(x.mode, id, l)
			}
		}
		if told := a.subHeaders(st.Users()[0])["Traverse-Notes"] == "sites"; told != (x.mode == "users") || strings.Contains(page(), `"sites":true`) != told {
			t.Error(x.mode, "the user is not told")
		}
	}
	if l := a.oldPlaces(); len(l) != 1 || l[0] != "Old" {
		t.Error(l)
	}
}

// TestSitesReal counts a real download through a real Xray. It needs what TestReal needs.
func TestSitesReal(t *testing.T) {
	bin, site := os.Getenv("TRAVERSE_REAL"), os.Getenv("TRAVERSE_SITE")
	if bin == "" {
		t.Skip("TRAVERSE_REAL is not set")
	}
	web, err := net.Listen("tcp", net.JoinHostPort(site, "0"))
	if err != nil {
		t.Fatal(err)
	}
	const size, small = 5 << 20, 100 << 10
	hold := make(chan bool)
	go http.Serve(web, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/small" {
			w.Write(make([]byte, small))
			return
		}
		w.Write(make([]byte, size))
		if r.URL.Path == "/long" {
			w.(http.Flusher).Flush()
			<-hold
		}
	}))
	st, _ := openStore(t.TempDir())
	a := newApp(st, bin)
	defer a.xr.Stop()
	st.edit(func(d *Data) error {
		d.Settings.ServerAddr, d.Settings.Country, d.Settings.Sites = "127.0.0.1", "DE", "users"
		d.Users = []*User{{ID: 7, Name: "sara", UUID: newUUID(), Token: "tok", Enabled: true}, {ID: 8, Name: "reza", UUID: newUUID(), Token: "tik", Enabled: true}}
		return nil
	})
	if _, err := a.addKinds(0, []string{"ss"}); err != nil {
		t.Fatal(err)
	}
	time.Sleep(2 * time.Second)
	port := 0
	for _, i := range st.Inbounds() {
		if i.Kind == "ss" {
			port = i.Port
		}
	}
	us := st.Users()
	slices.SortFunc(us, func(a, b *User) int { return int(a.ID - b.ID) })
	// A client for each of them: SOCKS on this computer, Shadowsocks to the panel.
	in, out, rules := []M{}, []M{}, []M{}
	for n, u := range us {
		tag := userKey(u.ID, "")
		in = append(in, M{"tag": tag, "listen": "127.0.0.1", "port": 17900 + n, "protocol": "socks", "settings": M{}})
		out = append(out, M{"tag": tag, "protocol": "shadowsocks", "settings": M{"servers": []M{{"address": "127.0.0.1", "port": port, "method": ssClassic, "password": vpnPass(u)}}}})
		rules = append(rules, M{"type": "field", "inboundTag": []string{tag}, "outboundTag": tag})
	}
	f := filepath.Join(t.TempDir(), "client.json")
	writeJSON(f, M{"inbounds": in, "outbounds": out, "routing": M{"rules": rules}})
	cl := exec.Command(filepath.Join(bin, "xray"), "run", "-c", f)
	if err := cl.Start(); err != nil {
		t.Fatal(err)
	}
	defer cl.Process.Kill()
	time.Sleep(time.Second)
	get := func(u *User, host, path string) io.ReadCloser {
		p := &url.URL{Scheme: "socks5", Host: "127.0.0.1:" + strconv.Itoa(17900+slices.Index(us, u))}
		q, _ := http.NewRequest("GET", "http://"+web.Addr().String()+path, nil)
		q.Host = host
		r, err := (&http.Client{Transport: &http.Transport{Proxy: http.ProxyURL(p), DisableKeepAlives: true}}).Do(q)
		if err != nil {
			t.Fatal(err)
		}
		return r.Body
	}
	for range 3 {
		b := get(us[0], "video.example.com", "/")
		io.Copy(io.Discard, b)
		b.Close()
	}
	b := get(us[1], "www.other.co.uk", "/")
	io.Copy(io.Discard, b)
	b.Close()
	long := get(us[1], "files.long.org", "/long")
	io.ReadFull(long, make([]byte, size))
	time.Sleep(33 * time.Second) // an open connection is looked at every half minute
	a.sites.book(a.xr.sites.take(), time.Now(), true)
	near := func(n, want int64) bool { return n >= want && n < want+want/50 }
	sara, _ := a.sites.sum(1, 7)
	reza, _ := a.sites.sum(1, 8)
	if n := sara["example.com"]; !near(n[1], 3*size) || n[2] != 3 || len(sara) != 1 {
		t.Error("sara", sara)
	}
	if n := reza["other.co.uk"]; !near(n[1], size) || n[2] != 1 {
		t.Error("reza", reza)
	}
	if n := reza["long.org"]; !near(n[1], size) || n[2] != 1 {
		t.Error("the open connection", reza)
	}
	close(hold)
	long.Close()
	time.Sleep(time.Second)
	a.sites.book(a.xr.sites.take(), time.Now(), true)
	if reza, _ = a.sites.sum(1, 8); !near(reza["long.org"][1], size) {
		t.Error("counted twice", reza)
	}
	// Many at once, to the same address: a site may stay without a user, but it is never put under the wrong one.
	var wg sync.WaitGroup
	for n := range 240 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			time.Sleep(time.Duration(n) * 3 * time.Millisecond)
			b := get(us[n%2], []string{"only-sara.com", "only-reza.com"}[n%2], "/small")
			io.Copy(io.Discard, b)
			b.Close()
		}()
	}
	wg.Wait()
	time.Sleep(3 * time.Second)
	a.sites.book(a.xr.sites.take(), time.Now(), true)
	sara, _ = a.sites.sum(1, 7)
	reza, _ = a.sites.sum(1, 8)
	all, _ := a.sites.sum(1, 0)
	t.Log("at once:", sara["only-sara.com"], reza["only-reza.com"], "in all", all["only-sara.com"], all["only-reza.com"])
	if !near(sara["only-sara.com"][1], 120*small) || !near(reza["only-reza.com"][1], 120*small) || sara["only-reza.com"][2]+reza["only-sara.com"][2] > 0 || sara["ip"][2]+reza["ip"][2] > 0 {
		t.Error("at once", sara, reza, all)
	}
	for _, l := range a.xr.log.all() {
		if strings.Contains(l, "example.com") {
			t.Error("a name in the panel's log", l)
		}
	}
	t.Log(sara, reza)
}
