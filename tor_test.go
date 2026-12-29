package main

import (
	"encoding/base64"
	"encoding/json"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"
)

const fakeTor = `#!/bin/sh
while [ $# -gt 1 ]; do shift; done
l=$(sed -n 's/^Log notice file //p' "$1"); grep -q '^SocksPort 127.0.0.1:9250 IsolateSOCKSAuth' "$1" && grep -q '^ExitRelay 0' "$1" || exit 1
echo 'Bootstrapped 45% (loading)' > "$l"; sleep 2; echo 'Bootstrapped 100% (done): Done' >> "$l"; exec sleep 600
`

func until(t *testing.T, what string, s int, f func() bool) {
	t.Helper()
	for range s * 10 {
		if f() {
			return
		}
		time.Sleep(100 * time.Millisecond)
	}
	t.Fatal(what)
}

// Tor starts, tells how far it is, comes back when it dies, is taken over by the next panel, and ends when it is switched off.
func TestTor(t *testing.T) {
	t.Setenv("TRAVERSE_APART", "1")
	d := t.TempDir()
	torPath = filepath.Join(d, "torbin")
	defer func() { torPath = "" }()
	os.WriteFile(torPath, []byte(fakeTor), 0o755)
	x := &Xray{dir: d}
	x.applyTor(false)
	if x.tor != nil || x.torStatus().State != "" {
		t.Fatal("nothing should run")
	}
	x.applyTor(true)
	defer x.applyTor(false)
	until(t, "starting", 5, func() bool { return x.torStatus() == TorStatus{State: "start", Done: 45} })
	until(t, "ready", 5, func() bool { return x.torStatus().State == "ready" })
	pid := x.tor.own.Pid
	x.applyTor(true)
	if x.tor.own.Pid != pid {
		t.Fatal("started twice")
	}
	y := &Xray{dir: d}
	y.applyTor(true)
	if y.tor.own.Pid != pid || y.torStatus().State != "ready" {
		t.Fatal("not taken over")
	}
	p, _ := os.FindProcess(pid)
	p.Kill()
	until(t, "started again", 12, func() bool { return x.torStatus().State == "ready" })
	x.applyTor(false)
	if fileExists(filepath.Join(d, "tor.json")) || x.torStatus().State != "" {
		t.Error("still there")
	}
	y.applyTor(false)
	z := &Xray{dir: d}
	z.applyTor(false)
	if z.tor != nil {
		t.Error("nothing was left to end")
	}
}

// A Tor that cannot start is shown with its own reason.
func TestTorFalls(t *testing.T) {
	t.Setenv("TRAVERSE_APART", "1")
	d := t.TempDir()
	torPath = filepath.Join(d, "torbin")
	defer func() { torPath = "" }()
	os.WriteFile(torPath, []byte("#!/bin/sh\necho 'Dec 28 [warn] first'; echo 'Dec 28 [err] Reading config failed'; sleep .2; exit 1\n"), 0o755)
	x := &Xray{dir: d}
	x.applyTor(true)
	defer x.applyTor(false)
	until(t, "no reason", 40, func() bool {
		s := x.torStatus()
		return s.State == "error" && strings.HasSuffix(s.Error, ": Reading config failed")
	})
}

// Without a program to install it from, the panel says so instead of waiting for ever.
func TestTorNotThere(t *testing.T) {
	old, run := sysHas, sysRun
	defer func() { sysHas, sysRun, torPath = old, run, "" }()
	sysHas = func(string) bool { return false }
	sysRun = func(string, ...string) (string, error) { return "", nil }
	m := &torMgr{x: &Xray{dir: t.TempDir()}}
	if m.bin() != "" {
		t.Skip("Tor is installed here")
	}
	m.apply(true)
	until(t, "no answer", 3, func() bool { return m.status().State == "error" })
	m.apply(false)
}

func TestOnionConfig(t *testing.T) {
	st, err := openStore(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	a := newApp(st, t.TempDir())
	st.edit(func(d *Data) error {
		d.Settings.ServerAddr, d.Settings.Country = "9.9.9.9", "DE"
		d.Users = []*User{{ID: 7, Name: "sara", UUID: newUUID(), Token: "tok", Enabled: true, IPLimit: 1}}
		d.Servers = append(d.Servers, &Server{ID: 50, Name: "New", Country: "US", Addr: "8.8.8.8", Enabled: true, App: "2.27.0", Onion: true}, &Server{ID: 51, Name: "Old", Country: "NL", Addr: "7.7.7.7", Enabled: true, App: "2.26.0", Onion: true},
			&Server{ID: 52, Name: "Bridge", Country: "IR", Addr: "6.6.6.6", Enabled: true, App: "2.27.0", Onion: true, Bridge: true, Exit: 50})
		return nil
	})
	has := func(id int64) bool {
		c, err := a.configFor(id)
		if err != nil {
			t.Fatal(err)
		}
		_, tor := c["_tor"]
		b, _ := json.Marshal(c)
		if rules := c["routing"].(M)["rules"].([]any); tor {
			// the name has to be known before the rule that keeps local addresses closed
			o, p := slices.IndexFunc(rules, func(r any) bool { return r.(M)["outboundTag"] == "onion" }), slices.IndexFunc(rules, func(r any) bool { return r.(M)["ip"] != nil })
			if o < 0 || p < o {
				t.Error("order", o, p)
			}
		}
		if strings.Contains(string(b), onionHost) != tor {
			t.Error("half of it", id)
		}
		return tor
	}
	if has(0) || !has(50) || has(52) {
		t.Error("the wrong ones have it")
	}
	srv := func(id int64) *Server { v, _ := st.Server(id); return v }
	a.rem[50], a.rem[51] = &remote{}, &remote{}
	if s := a.torOf(srv(51)); s.State != "error" {
		t.Error("an old server cannot do it", s)
	}
	told := func() string {
		b, _ := base64.StdEncoding.DecodeString(a.places([]int64{0, 50, 52, 51}))
		return string(b)
	}
	if s := told(); strings.Contains(s, `"o"`) {
		t.Error("told before it works", s)
	}
	a.rem[50].last.Tor, a.rem[50].seen = TorStatus{State: "ready", Done: 100}, time.Now()
	if s := told(); !strings.Contains(s, `"o":[1,2]`) { // the bridge ends at that server too
		t.Error(s)
	}
	// Double VPN: the second server sees the first one as the customer's address
	now := time.Now().Unix()
	a.live[0], a.live[50] = live{ips: map[int64][]string{7: {"5.5.5.5"}}}, live{ips: map[int64][]string{7: {"9.9.9.9"}}}
	a.enforce(now, 10)
	if st.Users()[0].PauseUntil != 0 {
		t.Error("paused for using two servers")
	}
	a.live[50] = live{ips: map[int64][]string{7: {"10.80.0.8"}}}
	a.enforce(now, 10)
	if st.Users()[0].PauseUntil != 0 {
		t.Error("WireGuard's inner address counted as a device")
	}
	a.live[50] = live{ips: map[int64][]string{7: {"5.5.5.6"}}}
	a.enforce(now, 10)
	if st.Users()[0].PauseUntil == 0 {
		t.Error("two real devices must count")
	}
}

// Whatever the owner blocks, people can still go on from one of the servers to the next one.
func TestKeepOpen(t *testing.T) {
	a := &App{st: &Store{d: Data{Settings: Settings{ServerAddr: "45.77.13.1"}, Servers: []*Server{{ID: 1, Addr: "45.77.13.3", Host: "10.0.0.9", Enabled: true}}}}}
	make := func() []any {
		c := M{"routing": M{"rules": []any{M{"ip": privateNets}, M{"ip": []string{"geoip:ru"}}}}}
		a.keepOpen(c)
		return c["routing"].(M)["rules"].([]any)
	}
	if l := make(); len(l) != 2 {
		t.Fatal("nothing is blocked, so no rule is needed:", l)
	}
	a.st.d.Settings.BlockCountries = []string{"ru"}
	l := make()
	if len(l) != 3 || !slices.Equal(l[1].(M)["ip"].([]string), []string{"45.77.13.1", "45.77.13.3"}) || l[1].(M)["outboundTag"] != "direct" {
		t.Fatal(l)
	}
	a.st.d.Servers = nil
	if l := make(); len(l) != 2 {
		t.Fatal("one server alone needs none:", l)
	}
}

// While the package is still being installed, its program can be there already.
func TestTorWaitsForPackage(t *testing.T) {
	t.Setenv("TRAVERSE_APART", "1")
	d := t.TempDir()
	torPath = filepath.Join(d, "torbin")
	defer func() { torPath = "" }()
	os.WriteFile(torPath, []byte(fakeTor), 0o755)
	x := &Xray{dir: d}
	x.tor = &torMgr{x: x, busy: true}
	x.tor.apply(true)
	if x.tor.own != nil || x.tor.cancel != nil {
		t.Fatal("started too early")
	}
	x.tor.busy = false
	x.tor.apply(true)
	defer x.tor.apply(false)
	if x.tor.cancel == nil {
		t.Fatal("not started afterwards")
	}
}
