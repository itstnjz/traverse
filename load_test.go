package main

import (
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"syscall"
	"testing"
	"time"
)

// many gives a panel n customers of an ordinary kind.
func many(t testing.TB, n int) *App {
	st, err := openStore(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	a := newApp(st, t.TempDir())
	now := time.Now().Unix()
	st.edit(func(d *Data) error {
		d.Settings.ServerAddr, d.Settings.Country, d.NextID = "203.0.113.9", "DE", int64(n+10)
		for i := range n {
			u := &User{ID: int64(i + 1), Name: fmt.Sprint("user", i), Token: fmt.Sprintf("tok%020d", i), UUID: fmt.Sprintf("bbe44117-15ee-4d33-a6ff-%012d", i), Enabled: true, IPLimit: 2, Quota: 50 << 30, ExpiresAt: now + 1e6}
			d.Users = append(d.Users, u)
		}
		return nil
	})
	return a
}

func someKinds(b testing.TB, a *App) {
	port := 20000
	a.st.edit(func(d *Data) error {
		for _, k := range []string{"flux", "reality", "hysteria2", "vless-ws", "ss2022", "vmess-tcp", "trojan", "wireguard"} {
			port++
			d.NextID++
			d.Inbounds = append(d.Inbounds, &Inbound{ID: d.NextID, Kind: k, Port: port, Enabled: true, SNI: "www.example.com", Private: randHex(32), Public: randHex(32), ServerKey: randHex(16)})
		}
		return nil
	})
}

func BenchmarkConfig(b *testing.B) {
	a := many(b, 2000)
	someKinds(b, a)
	b.ReportAllocs()
	for b.Loop() {
		c, err := a.configFor(0)
		if err != nil {
			b.Fatal(err)
		}
		normalize(c)
	}
}
func BenchmarkSave(b *testing.B) {
	a := many(b, 2000)
	b.ReportAllocs()
	for b.Loop() {
		a.st.dirty = true
		a.st.Flush()
	}
}

// What the loop does when nothing has changed.
func BenchmarkMark(b *testing.B) {
	a := many(b, 2000)
	b.ReportAllocs()
	for b.Loop() {
		a.st.mark(time.Now().Unix())
	}
}
func BenchmarkAccount(b *testing.B) {
	a := many(b, 2000)
	us := map[string]*traffic{}
	for i := range 500 {
		us[userKey(int64(i+1), "")] = &traffic{1e6, 1e7}
	}
	b.ReportAllocs()
	for b.Loop() {
		a.account(0, time.Now(), 10, us, nil, nil, 0)
		a.enforce(time.Now().Unix(), 10)
		a.limited()
	}
}

// The loop makes a new configuration only for changes that count, and Xray is asked in one go.
func TestLight(t *testing.T) {
	a := many(t, 5)
	now := time.Now().Unix()
	m := a.st.mark(now)
	a.account(0, time.Now(), 10, map[string]*traffic{userKey(1, ""): {1, 2}}, nil, nil, 0)
	if a.st.mark(now) != m {
		t.Error("traffic alone changes nothing")
	}
	if a.st.mark(now+2e6) == m {
		t.Error("everyone has expired by then")
	}
	a.account(0, time.Now(), 10, map[string]*traffic{userKey(1, ""): {60 << 30, 0}}, nil, nil, 0)
	n := a.st.mark(now)
	if n == m {
		t.Error("someone used up their data")
	}
	a.st.edit(func(d *Data) error { d.Users[1].Enabled = false; return nil })
	if a.st.mark(now) == n {
		t.Error("an edit")
	}
	l := lately{n, time.Now()}
	if !l.still(n) || l.still(n+1) || (&lately{n, time.Now().Add(-2 * time.Minute)}).still(n) || (&lately{}).still(n) {
		t.Error("still")
	}
	for mem, want := range map[int64]int{0: 0, 512 << 20: 32, 2 << 30: 64, 4 << 30: 128, 16 << 30: 0} {
		if bufferFor(mem) != want {
			t.Error(mem, bufferFor(mem))
		}
	}
	c := normalize(M{"policy": M{"levels": M{"0": M{"statsUserOnline": true}}}})
	lean(c, 1<<30)
	if c["policy"].(M)["levels"].(M)["0"].(M)["bufferSize"] != 32 {
		t.Error(c)
	}
	if string(squeezed([]byte("aaa"))) != string(squeezed([]byte("aaa"))) {
		t.Error("squeezed")
	}
}

// With TRAVERSE_REAL: the direct answers equal those of Xray's own command line.
func TestAsk(t *testing.T) {
	bin, at := os.Getenv("TRAVERSE_REAL"), os.Getenv("TRAVERSE_SITE") // Xray does not count addresses of the machine itself, so a public one on the loopback is needed
	if bin == "" || at == "" {
		t.Skip("TRAVERSE_REAL is not set")
	}
	t.Setenv("TRAVERSE_APART", "1") // systemd would hide this folder from it
	a := many(t, 1)
	a.xr.bin, a.xr.apiPort = filepath.Join(bin, "xray"), 30985
	c := M{"api": M{"tag": "api", "listen": "127.0.0.1:30985", "services": []string{"StatsService"}}, "stats": M{}, "policy": M{"levels": M{"0": M{"statsUserUplink": true, "statsUserDownlink": true, "statsUserOnline": true}}},
		"inbounds":  []M{{"tag": "in", "listen": at, "port": 20111, "protocol": "socks", "settings": M{"auth": "password", "accounts": []M{{"user": "u7", "pass": "x"}, {"user": "u8", "pass": "x"}}}}},
		"outbounds": []M{{"protocol": "freedom", "settings": M{"finalRules": []M{{"action": "allow"}}}}}}
	if err := a.xr.Apply(c); err != nil {
		t.Fatal(err)
	}
	defer a.xr.Stop()
	time.Sleep(time.Second)
	hold := make(chan bool)
	defer close(hold)
	web := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Write(make([]byte, 50000))
		w.(http.Flusher).Flush()
		<-hold
	}))
	for _, u := range []string{"u7", "u8"} {
		h := &http.Client{Transport: &http.Transport{Proxy: http.ProxyURL(&url.URL{Scheme: "socks5", User: url.UserPassword(u, "x"), Host: at + ":20111"})}}
		r, err := h.Get(web.URL)
		if err != nil {
			t.Fatal(err, a.xr.log.all())
		}
		io.ReadFull(r.Body, make([]byte, 50000))
	}
	old, err := a.xr.run("api", "statsquery", a.xr.server())
	if err != nil {
		t.Fatal(err)
	}
	wu, _ := parseStats(old)
	us, _, err := a.xr.counters()
	if err != nil || len(us) != 2 || *us["u7"] != *wu["u7"] || us["u7"].Up == 0 {
		t.Fatal(us, err, old)
	}
	if again, _, _ := a.xr.counters(); again["u7"].Up != 0 {
		t.Error("not reset")
	}
	on, err := a.xr.online()
	one, _ := a.xr.run("api", "statsonlineiplist", a.xr.server(), "-email", "u7")
	if err != nil || len(on["u7"]) != 1 || on["u7"][0] != at || fmt.Sprint(on["u7"]) != fmt.Sprint(parseIPs(one)) {
		t.Error(on, one, err)
	}
	if l := a.xr.IPs([]string{"u7", "u9"}); len(l["u9"]) != 0 || len(l["u7"]) != 1 {
		t.Error(l)
	}
}

// What one round of asking costs with many people online, the old way and now. For numbers only: TRAVERSE_COST=1.
func TestCost(t *testing.T) {
	bin := os.Getenv("TRAVERSE_REAL")
	if os.Getenv("TRAVERSE_COST") == "" {
		t.Skip()
	}
	t.Setenv("TRAVERSE_APART", "1") // systemd would hide this folder from it
	a := many(t, 1)
	a.xr.bin, a.xr.apiPort = filepath.Join(bin, "xray"), 30985
	acc := []M{}
	for i := range 100 {
		acc = append(acc, M{"user": fmt.Sprint("u", i), "pass": "x"})
	}
	if err := a.xr.Apply(M{"api": M{"tag": "api", "listen": "127.0.0.1:30985", "services": []string{"StatsService"}}, "stats": M{}, "policy": M{"levels": M{"0": M{"statsUserUplink": true, "statsUserDownlink": true, "statsUserOnline": true}}},
		"inbounds":  []M{{"tag": "in", "listen": "127.0.0.1", "port": 20111, "protocol": "socks", "settings": M{"auth": "password", "accounts": acc}}},
		"outbounds": []M{{"protocol": "freedom", "settings": M{"finalRules": []M{{"action": "allow"}}}}}}); err != nil {
		t.Fatal(err)
	}
	defer a.xr.Stop()
	time.Sleep(time.Second)
	hold := make(chan bool)
	defer close(hold)
	web := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.(http.Flusher).Flush(); <-hold }))
	l := []string{}
	for i := range 100 {
		u := fmt.Sprint("u", i)
		l = append(l, u)
		if _, err := (&http.Client{Transport: &http.Transport{Proxy: http.ProxyURL(&url.URL{Scheme: "socks5", User: url.UserPassword(u, "x"), Host: "127.0.0.1:20111"})}}).Get(web.URL); err != nil {
			t.Fatal(err)
		}
	}
	cpu := func() time.Duration {
		var s, c syscall.Rusage
		syscall.Getrusage(syscall.RUSAGE_SELF, &s)
		syscall.Getrusage(syscall.RUSAGE_CHILDREN, &c)
		return time.Duration(s.Utime.Nano() + s.Stime.Nano() + c.Utime.Nano() + c.Stime.Nano())
	}
	at, c := time.Now(), cpu()
	for _, u := range l {
		a.xr.run("api", "statsonlineiplist", a.xr.server(), "-email", u)
	}
	t.Log("before:", time.Since(at), "cpu", cpu()-c)
	at, c = time.Now(), cpu()
	if n := len(a.xr.IPs(l)); n != 100 {
		t.Fatal(n)
	}
	t.Log("now:", time.Since(at), "cpu", cpu()-c)
}
