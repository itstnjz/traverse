package main

import (
	"context"
	"errors"
	"fmt"
	"maps"
	"net"
	"net/netip"
	"os"
	"os/user"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"
)

// Onion over VPN: a location can run the Tor program next to Xray. AcclineVPN apps reach it by a name that only Xray knows, so
// nobody without a subscription can use it. It is only a client of the Tor network: nothing of other people's traffic ever
// passes through or leaves from this server.

const (
	onionHost = "onion.accline"
	torPort   = 9250
)

var torPath = os.Getenv("TRAVERSE_TOR") // set by tests; otherwise the installed one

// addOnion leads the name to Tor's door on this server, before the rule that keeps local addresses closed.
func addOnion(c M) {
	c["outbounds"] = append(c["outbounds"].([]any), M{"tag": "onion", "protocol": "freedom", "settings": M{"redirect": fmt.Sprintf("127.0.0.1:%d", torPort),
		"finalRules": []M{{"action": "allow", "network": "tcp", "ip": []string{"127.0.0.1"}, "port": strconv.Itoa(torPort)}}}})
	r := c["routing"].(M)
	r["rules"] = append([]any{M{"type": "field", "domain": []string{"full:" + onionHost}, "network": "tcp", "outboundTag": "onion"}}, r["rules"].([]any)...)
	c["_tor"] = M{"port": torPort}
}

// TorStatus is what the panel shows about it.
type TorStatus struct {
	State string `json:"state"` // "" when off, install, start, ready, error
	Done  int    `json:"done"`  // percent, while it starts
	Error string `json:"error,omitempty"`
}

type torMgr struct {
	mu      sync.Mutex
	x       *Xray
	want    bool
	tried   bool
	busy    bool // installing
	retry   time.Time
	err     string
	own     *proc
	falls   int // how often in a row it ended at once
	started time.Time
	cancel  context.CancelFunc
	done    chan struct{}
}

func (m *torMgr) dir() string {
	if hasSystemd() && os.Getenv("TRAVERSE_APART") == "" {
		return "/var/lib/traverse-tor" // its own user has to reach it
	}
	return filepath.Join(m.x.dir, "tor")
}
func (m *torMgr) procFile() string { return filepath.Join(m.x.dir, "tor.json") }
func (m *torMgr) logFile() string  { return filepath.Join(m.dir(), "notices.log") }
func (m *torMgr) outFile() string  { return filepath.Join(m.dir(), "out.log") }
func (m *torMgr) say(s string)     { m.x.log.add("[onion] " + s) }
func (m *torMgr) bin() string {
	if torPath != "" {
		return torPath
	}
	for _, p := range []string{"/usr/bin/tor", "/usr/sbin/tor", "/usr/local/bin/tor"} {
		if fileExists(p) {
			return p
		}
	}
	return ""
}

func (m *torMgr) conf() string {
	s := fmt.Sprintf(`SocksPort 127.0.0.1:%d IsolateSOCKSAuth
SocksPolicy accept 127.0.0.1
SocksPolicy reject *
ClientOnly 1
ExitRelay 0
AvoidDiskWrites 1
MaxMemInQueues 128 MB
DataDirectory %s/data
Log notice file %s
`, torPort, m.dir(), m.logFile())
	if u := m.user(); u != nil {
		s += "User " + u.Username + "\n"
	}
	return s
}

// user is whom Tor runs as, where it has a folder that this user can reach.
func (m *torMgr) user() *user.User {
	if os.Geteuid() != 0 || !strings.HasPrefix(m.dir(), "/var/lib/") {
		return nil
	}
	for _, n := range []string{"debian-tor", "toranon", "tor"} {
		if u, err := user.Lookup(n); err == nil {
			return u
		}
	}
	return nil
}

func (m *torMgr) apply(on bool) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.want = on
	if !m.tried {
		m.tried = true
		if p := loadProc(m.procFile()); p != nil {
			if on && detached() && p.Conf == sha(m.conf()) && p.Bin == sumFile(m.bin()) {
				m.started = time.Unix(p.Since, 0)
				m.watch(p)
			} else {
				p.end()
			}
		}
	}
	if !on {
		m.stop()
		m.err, m.falls = "", 0
		return
	}
	if m.cancel != nil {
		return
	}
	if m.busy { // the program is there before the package has made its user, and it must not run as root
		return
	}
	if m.bin() == "" {
		if time.Now().After(m.retry) {
			m.busy = true
			go m.install()
		}
		return
	}
	m.start()
}

// install gets Tor from the server's own package source, and leaves out the service that would come with it.
func (m *torMgr) install() {
	m.say("installing Tor")
	had := fileExists("/usr/lib/systemd/system/tor.service") || fileExists("/lib/systemd/system/tor.service")
	var out string
	var err error
	switch {
	case sysHas("apt-get"):
		out, err = sysRun("sh", "-c", "export DEBIAN_FRONTEND=noninteractive; apt-get -o DPkg::Lock::Timeout=300 update -qq; apt-get -o DPkg::Lock::Timeout=300 install -y -qq --no-install-recommends tor tor-geoipdb || apt-get -o DPkg::Lock::Timeout=300 install -y -qq --no-install-recommends tor")
	case sysHas("dnf"):
		out, err = sysRun("sh", "-c", "dnf install -y -q tor || { dnf install -y -q epel-release && dnf install -y -q tor; }")
	default:
		err = errors.New("no package program")
	}
	if !had && sysHas("systemctl") {
		sysRun("systemctl", "disable", "--now", "tor", "tor@default")
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	m.busy = false
	if m.bin() == "" {
		m.err = "Tor could not be installed: " + lastLine(out)
		if err == nil || lastLine(out) == "" {
			m.err = "Tor could not be installed"
		}
		m.retry = time.Now().Add(5 * time.Minute)
		m.say(m.err)
		time.AfterFunc(5*time.Minute+time.Second, func() {
			m.mu.Lock()
			again := m.want
			m.mu.Unlock()
			if again {
				m.apply(true)
			}
		})
		return
	}
	m.err = ""
	if m.want && m.cancel == nil {
		m.start()
	}
}

func (m *torMgr) launch() (*proc, error) {
	d, c := m.dir(), m.conf()
	os.MkdirAll(filepath.Join(d, "data"), 0o700)
	os.Remove(m.logFile())
	os.WriteFile(m.outFile(), nil, 0o600)
	rc := filepath.Join(d, "torrc")
	if err := os.WriteFile(rc, []byte(c), 0o644); err != nil {
		return nil, err
	}
	if u := m.user(); u != nil {
		uid, _ := strconv.Atoi(u.Uid)
		gid, _ := strconv.Atoi(u.Gid)
		filepath.Walk(d, func(p string, _ os.FileInfo, err error) error {
			if err == nil {
				os.Lchown(p, uid, gid)
			}
			return nil
		})
	}
	m.started = time.Now()
	p, err := launch("traverse-tor", "AcclineVPN Onion over VPN", m.outFile(), nil, m.bin(), "--defaults-torrc", filepath.Join(d, "none"), "--ignore-missing-torrc", "-f", rc)
	if p != nil {
		p.Conf = sha(c)
	}
	return p, err
}

func (m *torMgr) start() {
	p, err := m.launch()
	if p == nil {
		m.err = err.Error()
		m.say(m.err)
		return
	}
	m.err = ""
	p.save(m.procFile())
	m.watch(p)
}

func (m *torMgr) stop() {
	if m.cancel != nil {
		m.cancel()
		m.cancel, m.own = nil, nil
		m.mu.Unlock()
		<-m.done
		m.mu.Lock()
	}
}

func (m *torMgr) watch(p *proc) {
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	m.cancel, m.done, m.own = cancel, done, p
	go func() {
		defer close(done)
		for wait := time.Second; ; {
			select {
			case <-ctx.Done():
				p.end()
				os.Remove(m.procFile())
				return
			case <-time.After(wait):
			}
			if p.alive() {
				wait = time.Second
				if time.Since(time.Unix(p.Since, 0)) > time.Minute {
					m.mu.Lock()
					m.falls = 0
					m.mu.Unlock()
				}
				continue
			}
			time.Sleep(1500 * time.Millisecond)
			if ctx.Err() != nil {
				continue
			}
			m.say("Tor stopped and is started again")
			m.mu.Lock()
			m.falls++
			if !p.again() {
				if q, err := m.launch(); err == nil {
					*p = *q
				}
			}
			m.mu.Unlock()
			p.save(m.procFile())
			wait = min(2*wait, 30*time.Second)
		}
	}()
}

var bootRe = regexp.MustCompile(`Bootstrapped (\d+)%`)

func (m *torMgr) status() TorStatus {
	m.mu.Lock()
	defer m.mu.Unlock()
	switch {
	case !m.want:
		return TorStatus{}
	case m.busy:
		return TorStatus{State: "install"}
	case m.err != "":
		return TorStatus{State: "error", Error: m.err}
	case m.falls > 2:
		return TorStatus{State: "error", Error: "Tor does not start on this server" + m.reason()}
	case m.own == nil || !m.own.alive():
		return TorStatus{State: "start"}
	}
	s, n := tailOf(m.logFile(), 64<<10), 0
	if l := bootRe.FindAllStringSubmatch(s, -1); l != nil {
		n, _ = strconv.Atoi(l[len(l)-1][1])
	}
	if n == 100 {
		return TorStatus{State: "ready", Done: 100}
	}
	if time.Since(m.started) > 4*time.Minute {
		return TorStatus{State: "error", Done: n, Error: "Tor does not reach its network. This server's provider or country may block it."}
	}
	return TorStatus{State: "start", Done: n}
}

// reason is what Tor said before it gave up.
func (m *torMgr) reason() string {
	l := strings.Split(tailOf(m.outFile(), 8<<10)+"\n"+tailOf(m.logFile(), 8<<10), "\n")
	for i := len(l) - 1; i >= 0; i-- {
		if _, w, ok := strings.Cut(l[i], "[err] "); ok {
			return ": " + w
		}
	}
	for i := len(l) - 1; i >= 0; i-- {
		if _, w, ok := strings.Cut(l[i], "[warn] "); ok {
			return ": " + w
		}
	}
	return ""
}

// tailOf reads the end of a file.
func tailOf(p string, n int64) string {
	f, err := os.Open(p)
	if err != nil {
		return ""
	}
	defer f.Close()
	if i, err := f.Stat(); err == nil && i.Size() > n {
		f.Seek(-n, 2)
	}
	b := make([]byte, n)
	k, _ := f.Read(b)
	return string(b[:k])
}

func (x *Xray) torStatus() TorStatus {
	x.pmu.Lock()
	m := x.tor
	x.pmu.Unlock()
	if m == nil {
		return TorStatus{}
	}
	return m.status()
}

func (x *Xray) applyTor(on bool) {
	x.pmu.Lock()
	if x.tor == nil {
		if !on && !fileExists(filepath.Join(x.dir, "tor.json")) {
			x.pmu.Unlock()
			return
		}
		x.tor = &torMgr{x: x}
	}
	m := x.tor
	x.pmu.Unlock()
	m.apply(on)
}

func (a *App) torOf(v *Server) TorStatus {
	if !v.Onion || v.Bridge || !v.Enabled {
		return TorStatus{}
	}
	if v.ID == 0 {
		return a.xr.torStatus()
	}
	if r := a.remote(v.ID); r != nil {
		if v.App != "" && !atLeast(v.App, 2, 27) {
			return TorStatus{State: "error", Error: "Update AcclineVPN on this server first."}
		}
		on := r.online()
		r.smu.RLock()
		defer r.smu.RUnlock()
		if t := r.last.Tor; on && t.State != "" {
			return t
		}
	}
	return TorStatus{State: "start"}
}

// keepOpen lets people go on from one of our servers to another, whatever else is blocked: with a blocked country, a list of
// advertising sites or a rule of the owner's own, the second server of a Double VPN could otherwise be out of reach.
func (a *App) keepOpen(c M) {
	s := a.st.Settings()
	if len(s.BlockCountries) == 0 && !s.BlockAds && len(s.ExtraRules) < 3 || len(a.st.Servers()) < 2 {
		return
	}
	m := map[string]bool{}
	for _, v := range a.st.Servers() {
		for _, h := range []string{v.Addr, v.Host} {
			l := []string{h}
			if _, err := netip.ParseAddr(h); err != nil && h != "" {
				l = lookupKept(h)
			}
			for _, x := range l {
				if ip, err := netip.ParseAddr(x); err == nil && ip.Unmap().IsGlobalUnicast() && !ip.Unmap().IsPrivate() {
					m[ip.Unmap().String()] = true
				}
			}
		}
	}
	if r := c["routing"].(M); len(m) > 0 {
		r["rules"] = slices.Insert(r["rules"].([]any), 1, any(M{"type": "field", "ip": slices.Sorted(maps.Keys(m)), "outboundTag": "direct"}))
	}
}

// chained are the addresses of our own servers. With Double VPN a customer reaches the second server from the first, which must
// not count as one more device.
func (a *App) chained() map[string]bool {
	m := map[string]bool{}
	add := func(l ...string) {
		for _, s := range l {
			if ip, err := netip.ParseAddr(strings.Trim(s, "[]")); err == nil {
				m[ip.Unmap().String()] = true
			}
		}
	}
	for _, v := range a.st.Servers() {
		add(v.Addr, v.Host)
		add(a.outIP(v))
		for _, h := range []string{v.Addr, v.Host} {
			if _, err := netip.ParseAddr(h); err != nil && h != "" {
				add(lookupKept(h)...)
			}
		}
	}
	return m
}

var kept = struct {
	sync.Mutex
	m map[string][]string
	t map[string]time.Time
}{m: map[string][]string{}, t: map[string]time.Time{}}

// lookupKept looks a name up in the background and returns what is known so far.
func lookupKept(h string) []string {
	kept.Lock()
	defer kept.Unlock()
	if time.Since(kept.t[h]) > 10*time.Minute {
		kept.t[h] = time.Now()
		go func() {
			ctx, c := context.WithTimeout(context.Background(), 10*time.Second)
			defer c()
			if l, err := net.DefaultResolver.LookupHost(ctx, h); err == nil {
				kept.Lock()
				kept.m[h] = l
				kept.Unlock()
			}
		}()
	}
	return kept.m[h]
}
