package main

import (
	"bufio"
	"bytes"
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"crypto/tls"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/json"
	"encoding/pem"
	"fmt"
	"io"
	"log"
	"maps"
	"math/big"
	"mime/multipart"
	"net"
	"net/http"
	"net/http/httputil"
	"net/netip"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"
)

type App struct {
	may       memo[map[int64]int] // how many users may use each connection
	month     memo[monthSum]
	sites     *siteStore
	st        *Store
	xr        *Xray
	tun       *Tunnel
	sys       Sys
	auth      throttle
	strangers strangers

	syncMu sync.Mutex
	synced lately // the last configuration of this server
	loginM sync.Mutex
	totpAt int64
	totpNw string // secret waiting for confirmation

	rmu   sync.RWMutex
	live  map[int64]live
	proxy http.Handler
	inner http.Handler // the panel's requests without sign-in, for the assistant
	ai    *assistant

	remMu sync.Mutex
	rem   map[int64]*remote

	apps   *appStore
	fixed  *fixedLink
	web    *webProxy
	pin    string // SHA-256 of the panel's own certificate
	phones phoneWatch
	place  where // how the internet sees this server
}

func notFound(w http.ResponseWriter) { http.Error(w, "404 page not found", 404) }

func newApp(st *Store, bin string) *App {
	a := &App{sites: &siteStore{dir: filepath.Join(st.dir, "sites")}, st: st, live: map[int64]live{}, rem: map[int64]*remote{}}
	a.apps = &appStore{dir: filepath.Join(st.dir, "apps"), fresh: func(v string) { a.st.Event("location", "App "+v+" is ready for users") }}
	a.apps.load()
	a.fixed = &fixedLink{dir: st.dir}
	a.fixed.load()
	a.xr = &Xray{bin: filepath.Join(bin, "xray"), dir: st.dir, apiPort: 30085}
	a.xr.onCrash = func() { a.notify("core", "Xray stopped unexpectedly and is being restarted") }
	a.tun = &Tunnel{bin: filepath.Join(bin, "cloudflared"), dir: st.dir, unit: "traverse-tunnel", metrics: 30081}
	a.tun.onHost = func(old, h string) {
		if last := a.st.lastHost(); last != h {
			a.st.setLastHost(h)
			if last != "" {
				if s := a.st.Settings(); s.FixedLink && a.fixed.ready(s.fixedHost()) {
					a.notify("tunnel", "The Cloudflare address changed to "+h+". Users keep their permanent link; there is nothing to do.")
				} else {
					a.notify("tunnel", "The Cloudflare address changed to "+h+". AcclineVPN apps find it by themselves. Send everyone else their new subscription link.")
				}
			} else {
				a.notify("tunnel", "Cloudflare tunnel connected at "+h)
			}
		}
	}
	return a
}

func (s *Store) lastHost() string {
	b, _ := os.ReadFile(filepath.Join(s.dir, "tunnel.host"))
	return string(b)
}
func (s *Store) setLastHost(h string) {
	os.WriteFile(filepath.Join(s.dir, "tunnel.host"), []byte(h), 0o600)
}

// Sync applies the current database to Xray on this server and asks the other locations to catch up.
func (a *App) Sync() error {
	a.syncMu.Lock()
	defer a.syncMu.Unlock()
	c, err := a.configFor(0)
	if err != nil {
		return err
	}
	a.kickRemotes()
	return a.xr.Apply(c)
}

// lately remembers for which state of things a configuration was made. Making one for thousands of users is work, so what runs
// every ten seconds makes a new one only when something that counts has changed, and once a minute in any case.
type lately struct {
	mark uint64
	at   time.Time
}

func (l *lately) still(mark uint64) bool { return l.mark == mark && time.Since(l.at) < time.Minute }

// mark is a number that changes with every setting and with everyone who may no longer, or may again, connect.
func (s *Store) mark(now int64) uint64 {
	s.mu.RLock()
	defer s.mu.RUnlock()
	h := s.gen*0x9E3779B97F4A7C15 + 1
	for _, u := range s.d.Users {
		if u.CanConnect(now) {
			h = (h ^ uint64(u.ID)) * 1099511628211
		}
	}
	return h
}

// keepUp is the Sync of the loop.
func (a *App) keepUp() error {
	a.syncMu.Lock()
	defer a.syncMu.Unlock()
	m := a.st.mark(time.Now().Unix())
	if a.synced.still(m) {
		return nil
	}
	a.synced = lately{}
	c, err := a.configFor(0)
	if err == nil {
		err = a.xr.Apply(c)
	}
	if err == nil {
		a.synced = lately{m, time.Now()}
	}
	return err
}

func (a *App) configFor(server int64) (M, error) {
	ins := slices.DeleteFunc(a.st.Inbounds(), func(i *Inbound) bool { return i.Server != server })
	here, _ := a.st.Server(server)
	bridge := here != nil && here.Bridge
	users, allow := supported(a.st.Settings(), bridge, ins, a.st.Users(), allower(a.st.Groups()))
	c, err := buildConfig(a.st.Settings(), ins, users, allow, a.relaysInto(server), a.xr.apiPort, time.Now().Unix())
	if err != nil {
		return nil, err
	}
	a.keepOpen(c)
	var ways []vpnExit
	if v, e := a.st.Server(server); e == nil && v.Bridge {
		a.addBridge(c, v)
	} else if e == nil {
		ext, ike := server == 0 && a.st.Settings().extOn(), a.hasIKE(server)
		if ext || ike {
			ways = a.addExits(c, server, ike)
		}
		if ext {
			doors := addExt(c, ways)
			if a.web != nil {
				a.web.mu.Lock()
				a.web.doors = doors
				a.web.mu.Unlock()
			}
		}
		if !ike {
			ways = nil
		}
	}
	v, _ := a.st.Server(server)
	c["log"] = siteLog(a.st.Settings(), v)
	if len(a.st.Servers()) > 1 && c["log"].(M)["loglevel"] == "info" {
		own := []any{}
		for _, ip := range slices.Sorted(maps.Keys(a.chained())) {
			own = append(own, ip)
		}
		c["_own"] = own
	}
	if v != nil && v.Onion && !v.Bridge && v.Enabled {
		addOnion(c)
	}
	port := a.st.Settings().EdgePort
	if server != 0 {
		port = 30080
	}
	inside(c, port)
	if !bridge {
		onlyInside(c, a.st.Settings())
	}
	if l := c["log"].(M); v != nil && !v.Bridge && l["loglevel"] == "info" && l["access"] == nil {
		lanes(c)
	}
	if s := sideConf(ins, a.st.Users(), allower(a.st.Groups())); s != nil {
		c["_side"] = normalize(s)
	}
	if v := a.vpnFor(server, ins, time.Now().Unix()); v != nil {
		if v.has("ikev2") {
			v.Exits, v.Phones = ways, a.phonesOn(server, a.st.Users(), time.Now().Unix())
		}
		b, _ := json.Marshal(v)
		var m M
		json.Unmarshal(b, &m)
		c["_vpn"] = m
	}
	return c, nil
}

func nextReset(kind string, from time.Time) int64 {
	switch kind {
	case "day":
		return from.AddDate(0, 0, 1).Unix()
	case "week":
		return from.AddDate(0, 0, 7).Unix()
	case "month":
		return from.AddDate(0, 1, 0).Unix()
	}
	return 0
}

type note struct{ kind, text string }

// live is the latest reading from one location.
type live struct {
	users map[int64]traffic
	ins   map[string]traffic
	ips   map[int64][]string
}

func addDay(m map[int64]map[int64]int64, day, key, n int64) {
	if m[day] == nil {
		m[day] = map[int64]int64{}
		for k := range m {
			if k < day-35*86400 {
				delete(m, k)
			}
		}
	}
	m[day][key] += n
}

// day is the day that a moment belongs to where the user lives, as the midnight of that date in UTC.
func (u *User) day(ts int64) int64 { return (ts + int64(u.Zone)*60) / 86400 * 86400 }

// zoned remembers the time zone that a user's app names in its requests.
func (a *App) zoned(u *User, r *http.Request) {
	z, err := strconv.Atoi(r.URL.Query().Get("tz"))
	if err != nil || z < -840 || z > 840 || z == u.Zone {
		return
	}
	u.Zone = z
	a.st.edit(func(d *Data) error {
		for _, x := range d.Users {
			if x.ID == u.ID {
				x.Zone = z
			}
		}
		return nil
	})
}

// dayList is what a user used on each of the last 35 days, on all devices together: the newest date, then the bytes, newest first.
func (a *App) dayList(u *User) string {
	day, l := u.day(time.Now().Unix()), []string{}
	a.st.mu.RLock()
	defer a.st.mu.RUnlock()
	for i := int64(0); i < 35; i++ {
		l = append(l, strconv.FormatInt(a.st.d.UserDays[day-i*86400][u.ID], 36))
	}
	for len(l) > 1 && l[len(l)-1] == "0" {
		l = l[:len(l)-1]
	}
	return time.Unix(day, 0).UTC().Format("2006-01-02") + ";" + strings.Join(l, ",")
}

// account books the traffic one location measured over the last secs seconds.
func (a *App) account(server int64, now time.Time, secs int64, us, is map[string]*traffic, ips map[string][]string, seq int64) {
	ts := now.Unix()
	day := ts / 86400 * 86400
	var notes []note
	lv := live{map[int64]traffic{}, map[string]traffic{}, map[int64][]string{}}
	read, addrs := byKind(us), byKind(ips)
	a.st.mu.Lock()
	d := &a.st.d
	sum := traffic{}
	for _, u := range d.Users {
		for _, l := range addrs[u.ID] {
			lv.ips[u.ID] = append(lv.ips[u.ID], l...)
		}
		t := traffic{}
		for kind, x := range read[u.ID] {
			if x == nil || x.Up+x.Down <= 0 {
				continue
			}
			t.Up, t.Down = t.Up+x.Up, t.Down+x.Down
			w := u.use(kind)
			w.Up, w.Down, w.Seen = w.Up+x.Up, w.Down+x.Down, ts
		}
		if t.Up+t.Down <= 0 {
			continue
		}
		was := u.StatusAt(ts)
		u.Used += t.Up + t.Down
		u.Lifetime += t.Up + t.Down
		u.LastSeen = ts
		sum.Up += t.Up
		sum.Down += t.Down
		lv.users[u.ID] = traffic{t.Up / secs, t.Down / secs}
		addDay(d.UserDays, u.day(ts), u.ID, t.Up+t.Down)
		if u.StartDays > 0 && u.ExpiresAt == 0 {
			u.ExpiresAt = ts + u.StartDays*86400
		}
		if u.StatusAt(ts) == "limited" && was != "limited" {
			notes = append(notes, note{"user", u.Name + " used all of their data"})
		}
	}
	if sum.Up+sum.Down > 0 {
		addDay(d.ServerDays, day, server, sum.Up+sum.Down)
		for _, p := range []struct {
			m    map[int64]*traffic
			k    int64
			keep int64
		}{{d.Hours, ts / 3600 * 3600, 35 * 86400}, {d.Days, day, 400 * 86400}} {
			if p.m[p.k] == nil {
				p.m[p.k] = &traffic{}
				for k := range p.m {
					if k < ts-p.keep {
						delete(p.m, k)
					}
				}
			}
			p.m[p.k].Up += sum.Up
			p.m[p.k].Down += sum.Down
		}
		a.st.dirty = true
	}
	for _, v := range d.Servers {
		if v.ID == server && seq != 0 {
			v.Seq, a.st.dirty = seq, true
		}
	}
	a.st.mu.Unlock()
	for k, t := range is {
		k = strings.TrimSuffix(strings.TrimSuffix(k, "-udp"), "-cf") // the doors of a Flux connection count as one
		lv.ins[k] = traffic{lv.ins[k].Up + t.Up/secs, lv.ins[k].Down + t.Down/secs}
	}
	a.rmu.Lock()
	a.live[server] = lv
	a.rmu.Unlock()
	a.notifyAll(notes)
}

func (a *App) notifyAll(l []note) {
	for _, n := range l {
		a.notify(n.kind, n.text)
	}
}

// enforce renews periods, reports expiries and pauses users who are over their device limit.
func (a *App) enforce(ts, secs int64) {
	var notes []note
	own := a.chained()
	a.rmu.RLock()
	seen := map[int64]map[string]bool{}
	for _, l := range a.live {
		for u, ips := range l.ips {
			for _, ip := range ips {
				if own[ip] { // on the way from one of our servers to the next
					continue
				}
				if seen[u] == nil {
					seen[u] = map[string]bool{}
				}
				seen[u][ip] = true
			}
		}
	}
	a.rmu.RUnlock()
	a.st.mu.Lock()
	for _, u := range a.st.d.Users {
		if u.StatusAt(ts) == "expired" && u.StatusAt(ts-secs) != "expired" && u.ExpiresAt > ts-secs {
			notes = append(notes, note{"user", u.Name + "'s access has expired"})
		}
		for u.Reset != "" && u.ResetAt > 0 && ts >= u.ResetAt {
			u.Used, a.st.dirty = 0, true
			u.ResetAt = nextReset(u.Reset, time.Unix(u.ResetAt, 0))
		}
		if n := devices(seen[u.ID]); u.IPLimit > 0 && int64(n) > u.IPLimit && u.CanConnect(ts) {
			u.PauseUntil, a.st.dirty = ts+300, true
			notes = append(notes, note{"user", fmt.Sprintf("%s connected from %d devices (limit %d) and is paused for 5 minutes", u.Name, n, u.IPLimit)})
		}
	}
	a.st.mu.Unlock()
	a.notifyAll(notes)
}

var wgInner = netip.MustParsePrefix("10.80.0.0/12")

// devices counts the devices behind a customer's addresses. WireGuard's connections show the address inside the tunnel, so a
// device that uses it next to another protocol appears twice and must count once.
func devices(ips map[string]bool) int {
	real, inner := 0, 0
	for s := range ips {
		if ip, err := netip.ParseAddr(s); err == nil && wgInner.Contains(ip.Unmap()) {
			inner++
		} else {
			real++
		}
	}
	return max(real, inner)
}

// limited lists the users whose addresses must be counted.
func (a *App) limited() []string {
	l, now := []string{}, time.Now().Unix()
	for _, u := range a.st.Users() {
		if u.IPLimit > 0 && u.CanConnect(now) {
			for _, k := range append(u.kinds(), "") {
				l = append(l, userKey(u.ID, k))
			}
		}
	}
	return l
}

// readIPs asks for the addresses of limited users who moved traffic just now.
func (x *Xray) readIPs(limited []string, us map[string]*traffic) map[string][]string {
	l := []string{}
	for _, k := range limited {
		if t := us[k]; t != nil && t.Up+t.Down > 0 {
			l = append(l, k)
		}
	}
	return x.IPs(l)
}

func (a *App) loop(ctx context.Context) {
	t, last, lastBackup := time.NewTicker(10*time.Second), time.Now(), time.Now().YearDay()
	defer t.Stop()
	n := 0
	for {
		select {
		case <-ctx.Done():
			return
		case now := <-t.C:
			n++
			var us, is map[string]*traffic
			if on, _ := a.xr.Running(); on {
				us, is, _ = a.xr.Stats()
			}
			secs := max(int64(now.Sub(last).Seconds()+.5), 1)
			last = now
			ips := a.xr.readIPs(a.limited(), us)
			if a.web != nil {
				eu, ei := a.web.take()
				if us == nil {
					us = map[string]*traffic{}
				}
				maps.Copy(us, eu)
				if ips == nil {
					ips = map[string][]string{}
				}
				maps.Copy(ips, ei)
			}
			a.account(0, now, secs, us, is, ips, 0)
			a.sites.book(a.xr.sites.take(), now, a.st.Settings().Sites == "users")
			a.enforce(now.Unix(), secs)
			if a.web != nil {
				a.web.keep()
			}
			if err := a.keepUp(); err != nil {
				a.xr.log.add("[AcclineVPN] " + err.Error())
			}
			if n%18 == 0 {
				a.sites.flush()
			}
			if n%3 == 0 {
				if err := a.st.Flush(); err != nil {
					log.Print("save: ", err)
				}
			}
			if now.YearDay() != lastBackup {
				lastBackup = now.YearDay()
				a.dailyBackup(now)
			}
		}
	}
}

func (a *App) dailyBackup(now time.Time) {
	dir := filepath.Join(a.st.dir, "backups")
	os.MkdirAll(dir, 0o700)
	b, name := a.st.Snapshot(), "acclinevpn-"+now.Format("2006-01-02")+".json"
	os.WriteFile(filepath.Join(dir, name), b, 0o600)
	l, _ := filepath.Glob(filepath.Join(dir, "*-????-??-??.json"))
	slices.SortFunc(l, func(a, b string) int { return strings.Compare(a[len(a)-15:], b[len(b)-15:]) }) // by date; older ones carry the old name
	for len(l) > 14 {
		os.Remove(l[0])
		l = l[1:]
	}
	if s := a.st.Settings(); s.TGBackup {
		if err := sendTelegram(s, "", name, b); err != nil {
			a.st.Event("telegram", err.Error())
		}
	}
}

func (a *App) notify(kind, text string) {
	a.st.Event(kind, text)
	if s := a.st.Settings(); s.TGToken != "" && s.TGChat != "" {
		go func() {
			if err := sendTelegram(s, s.ServerName+": "+text, "", nil); err != nil {
				a.st.Event("telegram", err.Error())
			}
		}()
	}
}

func sendTelegram(s Settings, text, file string, data []byte) error {
	if s.TGToken == "" || s.TGChat == "" {
		return fmt.Errorf("add a bot token and chat ID first")
	}
	var b bytes.Buffer
	m, method := multipart.NewWriter(&b), "sendMessage"
	m.WriteField("chat_id", s.TGChat)
	if file != "" {
		method = "sendDocument"
		p, _ := m.CreateFormFile("document", file)
		p.Write(data)
	} else {
		m.WriteField("text", text)
	}
	m.Close()
	c := http.Client{Timeout: 20 * time.Second}
	res, err := c.Post("https://api.telegram.org/bot"+s.TGToken+"/"+method, m.FormDataContentType(), &b)
	if err != nil {
		if ue, ok := err.(*url.Error); ok { // the URL holds the bot token
			err = ue.Err
		}
		return fmt.Errorf("Telegram could not be reached: %w", err)
	}
	defer res.Body.Close()
	if res.StatusCode != 200 {
		var r struct{ Description string }
		json.NewDecoder(io.LimitReader(res.Body, 4096)).Decode(&r)
		return fmt.Errorf("Telegram refused the message: %s", r.Description)
	}
	return nil
}

type ctxKey int

const viaTunnel ctxKey = 1

func clientIP(r *http.Request) string {
	if r.Context().Value(viaTunnel) != nil {
		if ip := r.Header.Get("CF-Connecting-IP"); ip != "" {
			return ip
		}
	}
	h, _, _ := net.SplitHostPort(r.RemoteAddr)
	return h
}

type route struct {
	Path string `json:"path"`
	Port int    `json:"port"`
}

func (a *App) routesFor(server int64) []route {
	l := []route{}
	for _, i := range a.st.Inbounds() {
		if i.Enabled && i.Server == server && (i.Info().Tunnel || i.Kind == "flux") {
			l = append(l, route{i.Path, i.LocalPort()})
		}
	}
	return l
}

// edgeRouter receives everything that arrives through Cloudflare and routes it to Xray by path.
func edgeRouter(routes func() []route, next http.Handler) http.Handler {
	type targetKey struct{}
	rp := &httputil.ReverseProxy{
		FlushInterval: -1,
		Transport:     &http.Transport{MaxIdleConnsPerHost: 64, IdleConnTimeout: 90 * time.Second, DisableCompression: true},
		ErrorLog:      log.New(io.Discard, "", 0),
		ErrorHandler:  func(w http.ResponseWriter, _ *http.Request, _ error) { w.WriteHeader(502) },
		Rewrite: func(p *httputil.ProxyRequest) {
			p.SetURL(p.In.Context().Value(targetKey{}).(*url.URL))
			p.Out.Host = p.In.Host
			p.Out.Header.Set("X-Forwarded-For", clientIP(p.In))
		},
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		r = r.WithContext(context.WithValue(r.Context(), viaTunnel, true))
		for _, i := range routes() {
			if r.URL.Path == i.Path || strings.HasPrefix(r.URL.Path, i.Path+"/") {
				u := &url.URL{Scheme: "http", Host: fmt.Sprintf("127.0.0.1:%d", i.Port)}
				rp.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), targetKey{}, u)))
				return
			}
		}
		next.ServeHTTP(w, r)
	})
}

func (a *App) edge() http.Handler {
	return edgeRouter(func() []route { return a.routesFor(0) }, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasPrefix(r.URL.Path, "/s/") {
			a.serveSub(w, r)
			return
		}
		if s := a.st.Settings(); s.PanelViaTunnel && strings.HasPrefix(r.URL.Path, "/"+s.BasePath) {
			a.panel().ServeHTTP(w, r)
			return
		}
		notFound(w)
	}))
}

// public is the panel port. It speaks HTTPS; plain HTTP is only answered for subscription links, and only when enabled.
func (a *App) public() http.Handler {
	return arvanDoor(func() (string, string) {
		s := a.st.Settings()
		if s.ArvanHost == "" {
			return "", ""
		}
		return s.ArvanHost, arvanProof(&Server{TunnelConf: s.TunnelConf}, s.BasePath)
	}, func() []route { return a.routesFor(0) }, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasPrefix(r.URL.Path, "/s/") {
			a.serveSub(w, r)
			return
		}
		notFound(w)
	}), http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		s := a.st.Settings()
		if strings.HasPrefix(r.URL.Path, "/s/") {
			if r.TLS == nil && !s.DirectSub {
				a.secureSub(w, r)
				return
			}
			a.serveSub(w, r)
			return
		}
		if !strings.HasPrefix(r.URL.Path, "/"+s.BasePath) {
			notFound(w)
			return
		}
		if r.TLS == nil {
			http.Redirect(w, r, "https://"+r.Host+r.URL.Path, http.StatusTemporaryRedirect)
			return
		}
		a.panel().ServeHTTP(w, r)
	}))
}

// muxListener accepts TLS and plain HTTP on one port by looking at the first byte.
type muxListener struct {
	net.Listener
	conf *tls.Config
	ch   chan net.Conn
	done chan struct{}
}
type peeked struct {
	net.Conn
	r *bufio.Reader
}

func (p peeked) Read(b []byte) (int, error) { return p.r.Read(b) }

func newMux(l net.Listener, c *tls.Config) *muxListener {
	m := &muxListener{l, c, make(chan net.Conn), make(chan struct{})}
	go func() {
		defer close(m.done)
		for {
			c, err := l.Accept()
			if err != nil {
				if ne, ok := err.(net.Error); ok && ne.Timeout() || strings.Contains(err.Error(), "too many open files") {
					time.Sleep(100 * time.Millisecond)
					continue
				}
				return
			}
			go func() {
				c.SetReadDeadline(time.Now().Add(10 * time.Second))
				r := bufio.NewReader(c)
				b, err := r.Peek(1)
				if err != nil {
					c.Close()
					return
				}
				c.SetReadDeadline(time.Time{})
				var out net.Conn = peeked{c, r}
				if b[0] == 0x16 {
					out = tls.Server(out, m.conf)
				}
				select {
				case m.ch <- out:
				case <-m.done:
					c.Close()
				}
			}()
		}
	}()
	return m
}
func (m *muxListener) Accept() (net.Conn, error) {
	select {
	case c := <-m.ch:
		return c, nil
	case <-m.done:
		return nil, net.ErrClosed
	}
}

func loadCert(dir, addr string) (tls.Certificate, error) {
	cf, kf := filepath.Join(dir, "panel.crt"), filepath.Join(dir, "panel.key")
	if c, err := tls.LoadX509KeyPair(cf, kf); err == nil {
		return c, nil
	}
	k, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return tls.Certificate{}, err
	}
	sn, _ := rand.Int(rand.Reader, big.NewInt(1<<62))
	t := &x509.Certificate{SerialNumber: sn, Subject: pkix.Name{CommonName: "localhost"}, NotBefore: time.Now().Add(-time.Hour),
		NotAfter: time.Now().AddDate(10, 0, 0), KeyUsage: x509.KeyUsageDigitalSignature, ExtKeyUsage: []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth}}
	if ip := net.ParseIP(addr); ip != nil {
		t.IPAddresses = []net.IP{ip}
	} else if addr != "" {
		t.DNSNames = []string{addr}
	}
	der, err := x509.CreateCertificate(rand.Reader, t, t, &k.PublicKey, k)
	if err != nil {
		return tls.Certificate{}, err
	}
	kb, _ := x509.MarshalECPrivateKey(k)
	os.WriteFile(kf, pem.EncodeToMemory(&pem.Block{Type: "EC PRIVATE KEY", Bytes: kb}), 0o600)
	os.WriteFile(cf, pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der}), 0o600)
	return tls.LoadX509KeyPair(cf, kf)
}

func fingerprint(c tls.Certificate) string {
	h := sha256.Sum256(c.Certificate[0])
	p := make([]string, 32)
	for i, b := range h {
		p[i] = fmt.Sprintf("%02X", b)
	}
	return strings.Join(p, ":")
}
