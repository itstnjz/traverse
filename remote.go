package main

import (
	"bytes"
	"context"
	"crypto/sha256"
	"crypto/subtle"
	"crypto/tls"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"
)

// A location is a second server running "traverse agent". This panel sends it a finished
// Xray configuration and collects its traffic. The agent keeps running when the panel is away.

type syncReq struct {
	Ack     int64      `json:"ack"`  // last traffic batch that was booked
	Hash    string     `json:"hash"` // of the desired state
	State   *nodeState `json:"state,omitempty"`
	Limited []string   `json:"limited"`
	Renew   bool       `json:"renew"`
	Restart bool       `json:"restart"`
}
type nodeState struct {
	Hash   string     `json:"hash"`
	Config M          `json:"config"`
	Routes []route    `json:"routes"`
	Tunnel TunnelConf `json:"tunnel"`
	Home   home       `json:"home"`
}
type syncRes struct {
	NeedState bool                `json:"needState"`
	Error     string              `json:"error"`
	Seq       int64               `json:"seq"`
	Secs      int64               `json:"secs"`
	Users     map[string]*traffic `json:"users"`
	Inbounds  map[string]*traffic `json:"inbounds"`
	Sites     siteMap             `json:"sites,omitempty"`
	IPs       map[string][]string `json:"ips"`
	Running   bool                `json:"running"`
	Uptime    int64               `json:"uptime"`
	Version   string              `json:"version"`
	App       string              `json:"app"` // AcclineVPN version, empty before 2.2
	Tunnel    TunnelStatus        `json:"tunnel"`
	Sys       M                   `json:"sys"`
	Tor       TorStatus           `json:"tor"`
	IP        string              `json:"ip"` // how the internet sees that server, empty before 2.18
}

// joinCode carries what the panel needs to trust and reach an agent.
type joinCode struct {
	Host    string `json:"h"`
	Port    int    `json:"p"`
	Print   string `json:"f"`
	Token   string `json:"t"`
	Country string `json:"c"`
}

const joinPrefix = "acclinevpn1-"

func (j joinCode) String() string {
	b, _ := json.Marshal(j)
	return joinPrefix + base64.RawURLEncoding.EncodeToString(b)
}
func parseJoin(s string) (j joinCode, err error) {
	s, ok := strings.CutPrefix(strings.Join(strings.Fields(s), ""), joinPrefix)
	if !ok { // from a location older than 2.22
		s, ok = strings.CutPrefix(s, "traverse1-")
	}
	b, e := base64.RawURLEncoding.DecodeString(s)
	if !ok || e != nil || json.Unmarshal(b, &j) != nil || !validAddr(j.Host) || j.Port < 1 || j.Port > 65535 || len(j.Print) != 64 || len(j.Token) < 32 {
		return j, bad("that join code is not complete; copy all of it from the new server")
	}
	return j, nil
}

/* ---------- panel side ---------- */

type remote struct {
	mu   sync.Mutex // one exchange at a time
	kick chan struct{}
	stop context.CancelFunc
	http *http.Client

	smu    sync.RWMutex
	last   syncRes
	seen   time.Time
	errMsg string
	warned bool
	synced time.Time // when the last exchange that went well began
	made   lately    // the state that hash belongs to
	hash   string
}

func pinnedClient(print string) *http.Client {
	return &http.Client{Timeout: 25 * time.Second, Transport: &http.Transport{MaxIdleConns: 2, IdleConnTimeout: time.Minute, TLSClientConfig: &tls.Config{
		MinVersion: tls.VersionTLS13,
		// Agents use their own certificate. It is accepted only when it matches the fingerprint from the join code.
		InsecureSkipVerify: true,
		VerifyConnection: func(c tls.ConnectionState) error {
			h := sha256.Sum256(c.PeerCertificates[0].Raw)
			if subtle.ConstantTimeCompare([]byte(hex.EncodeToString(h[:])), []byte(print)) != 1 {
				return errors.New("the server's certificate does not match its join code")
			}
			return nil
		}}}}
}

func (a *App) startRemote(v *Server) {
	ctx, stop := context.WithCancel(context.Background())
	r := &remote{kick: make(chan struct{}, 1), stop: stop, http: pinnedClient(v.Fingerprint)}
	a.remMu.Lock()
	if o := a.rem[v.ID]; o != nil {
		o.stop()
	}
	a.rem[v.ID] = r
	a.remMu.Unlock()
	go func() {
		t := time.NewTicker(10 * time.Second)
		defer t.Stop()
		for whole := true; ; {
			a.syncRemote(v.ID, false, false, whole)
			select {
			case <-ctx.Done():
				return
			case <-t.C:
				whole = false
			case <-r.kick:
				whole = true
			}
		}
	}()
}
func (a *App) stopRemote(id int64) {
	a.remMu.Lock()
	if r := a.rem[id]; r != nil {
		r.stop()
		delete(a.rem, id)
	}
	a.remMu.Unlock()
	a.rmu.Lock()
	delete(a.live, id)
	a.rmu.Unlock()
}
func (a *App) remote(id int64) *remote { a.remMu.Lock(); defer a.remMu.Unlock(); return a.rem[id] }
func (a *App) kickRemotes() {
	a.remMu.Lock()
	defer a.remMu.Unlock()
	for _, r := range a.rem {
		select {
		case r.kick <- struct{}{}:
		default:
		}
	}
}

func (r *remote) call(v *Server, q syncReq) (res syncRes, err error) {
	return res, r.post(v, "/agent/sync", q, &res)
}
func (r *remote) post(v *Server, path string, q, res any) error {
	b, err := json.Marshal(q)
	if err != nil {
		return err
	}
	h, _ := http.NewRequest("POST", "https://"+net.JoinHostPort(v.Host, strconv.Itoa(v.Port))+path, bytes.NewReader(b))
	h.Header.Set("Authorization", "Bearer "+v.Token)
	p, err := r.http.Do(h)
	if err != nil {
		var op *net.OpError
		if errors.As(err, &op) {
			err = op.Err
		}
		return err
	}
	defer p.Body.Close()
	if p.StatusCode != 200 {
		return fmt.Errorf("it answered with status %d", p.StatusCode)
	}
	return json.NewDecoder(io.LimitReader(p.Body, 32<<20)).Decode(res)
}

// syncRemote brings one location up to date and books its traffic. Unless whole is set, its configuration is made only when
// something has changed; the location compares it by its hash anyway.
func (a *App) syncRemote(id int64, renew, restart, whole bool) error {
	r := a.remote(id)
	v, err := a.st.Server(id)
	if err != nil || r == nil {
		return errNotFound
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	if v, err = a.st.Server(id); err != nil {
		return err
	}
	began := time.Now()
	mark := a.st.mark(began.Unix())
	q := syncReq{Ack: v.Seq, Hash: r.hash, Limited: a.limited(), Renew: renew, Restart: restart}
	var res syncRes
	if whole = whole || !r.made.still(mark); !whole {
		if res, err = r.call(v, q); err == nil && res.NeedState {
			whole = true
		}
	}
	if whole {
		st, e := a.stateFor(v)
		if e != nil {
			return e
		}
		r.made, r.hash, q.Hash = lately{mark, began}, st.Hash, st.Hash
		res, err = r.call(v, q)
		if err == nil && res.NeedState {
			q.State = st
			res, err = r.call(v, q)
		}
	}
	r.smu.Lock()
	since := r.seen
	if err != nil {
		r.errMsg = err.Error()
		down := !since.IsZero() && time.Since(since) > 90*time.Second && !r.warned
		if down {
			r.warned = true
		}
		r.smu.Unlock()
		if down {
			a.notify("location", v.Name+" cannot be reached: "+err.Error())
		}
		return fmt.Errorf("%s cannot be reached: %w", v.Name, err)
	}
	was := r.warned
	r.last, r.seen, r.errMsg, r.warned = res, time.Now(), res.Error, false
	if res.Error == "" && whole {
		r.synced = began
	}
	r.smu.Unlock()
	if was {
		a.notify("location", v.Name+" is back online")
	}
	if res.Seq != v.Seq { // each batch is booked exactly once
		a.account(id, time.Now(), max(res.Secs, 1), res.Users, res.Inbounds, res.IPs, res.Seq)
		if s := a.st.Settings().Sites; s != "off" {
			a.sites.book(res.Sites, time.Now(), s == "users")
		}
	}
	if res.App != "" && res.App != v.App {
		a.st.EditServer(id, func(x *Server) error { x.App = res.App; return nil })
	}
	if h := res.Tunnel.Host; h != "" && h != v.LastHost {
		a.st.EditServer(id, func(x *Server) error { x.LastHost = h; return nil })
		if v.LastHost != "" {
			a.notify("tunnel", "The Cloudflare address of "+v.Name+" changed. Users get it with their next subscription update.")
		}
	}
	if res.Error != "" {
		return errors.New(res.Error)
	}
	return nil
}

// stateFor is everything that a location has to do.
func (a *App) stateFor(v *Server) (*nodeState, error) {
	ps := a.st.Settings()
	st := &nodeState{Routes: []route{}, Tunnel: TunnelConf{TunnelMode: "off"}, Home: home{net.JoinHostPort(ps.ServerAddr, strconv.Itoa(ps.PanelPort)), a.pin}}
	var err error
	if v.Enabled {
		if st.Config, err = a.configFor(v.ID); err != nil {
			return nil, err
		}
		st.Routes, st.Tunnel = a.routesFor(v.ID), v.TunnelConf
		st.Tunnel.ArvanKey = "" // only the panel needs it
	} else if st.Config, err = buildConfig(ps, nil, nil, nil, nil, a.xr.apiPort, 0); err != nil {
		return nil, err
	}
	b, _ := json.Marshal(st)
	st.Hash = sha(string(b))
	return st, nil
}

func (a *App) tunnelStatus(v *Server) TunnelStatus {
	if v.ID == 0 {
		return a.tun.Status(a.st.Settings())
	}
	t := TunnelStatus{Mode: v.TunnelMode}
	if r := a.remote(v.ID); r != nil && v.TunnelMode != "off" {
		r.smu.RLock()
		if r.last.Tunnel.Mode == v.TunnelMode {
			t = r.last.Tunnel
		}
		r.smu.RUnlock()
		if t.Host == "" && v.TunnelMode == "quick" && !r.online() {
			t.Host = v.LastHost // keep subscriptions complete while the location is briefly away
		}
	}
	if v.TunnelMode == "token" {
		t.Host = v.TunnelHost
	}
	return t
}
func (a *App) tunnelHost(v *Server) string { return a.tunnelStatus(v).Host }
func (r *remote) online() bool {
	r.smu.RLock()
	defer r.smu.RUnlock()
	return time.Since(r.seen) < 45*time.Second
}

func (a *App) serversView() []M {
	users := map[int64]int{}
	rate := map[int64]traffic{}
	a.rmu.RLock()
	for id, l := range a.live {
		t := traffic{}
		for _, x := range l.ins {
			t.Up += x.Up
			t.Down += x.Down
		}
		users[id], rate[id] = len(l.users), t
	}
	a.rmu.RUnlock()
	conns := map[int64]int{}
	for _, i := range a.st.Inbounds() {
		conns[i.Server]++
	}
	out := []M{}
	for _, v := range a.st.Servers() {
		m := M{"id": v.ID, "name": v.Name, "country": strings.ToUpper(v.Country), "city": v.City, "addr": v.Addr, "enabled": v.Enabled, "bridge": v.Bridge, "exit": v.Exit, "connections": conns[v.ID],
			"activeUsers": users[v.ID], "up": rate[v.ID].Up, "down": rate[v.ID].Down, "tunnel": a.tunnelStatus(v),
			"tunnelMode": v.TunnelMode, "tunnelHost": v.TunnelHost, "tunnelProto": v.TunnelProto, "hasTunnelToken": v.TunnelToken != "", "arvanHost": v.ArvanHost, "hasArvanKey": v.ArvanKey != "", "port": v.Port, "onion": v.Onion && !v.Bridge, "tor": a.torOf(v)}
		if v.ID == 0 {
			on, since := a.xr.Running()
			up := int64(0)
			if on {
				up = int64(time.Since(since).Seconds())
			}
			m["online"], m["running"], m["uptime"], m["version"], m["sys"], m["error"] = true, on, up, a.xr.Version(), a.sys.view(), ""
		} else if r := a.remote(v.ID); r != nil {
			on := r.online()
			r.smu.RLock()
			m["online"], m["running"], m["uptime"], m["version"], m["sys"], m["error"] = on, on && r.last.Running, r.last.Uptime, r.last.Version, r.last.Sys, r.errMsg
			r.smu.RUnlock()
			if !on {
				m["up"], m["down"], m["activeUsers"] = 0, 0, 0
			}
		}
		out = append(out, m)
	}
	return out
}

/* ---------- agent side ---------- */

type agentConf struct {
	Join joinCode `json:"join"`
}

type Agent struct {
	dir  string
	base int // loopback port for the tunnel; the next one serves cloudflared's status
	conf agentConf
	xr   *Xray
	tun  *Tunnel
	sys  Sys
	here where

	mu     sync.Mutex
	state  nodeState
	seq    int64
	sent   *batch
	acc    *batch
	limit  []string
	ips    map[string][]string
	errMsg string
}
type batch struct {
	Users, Inbounds map[string]*traffic
	Sites           siteMap
	From            time.Time
	reads           int
}

func newBatch() *batch {
	return &batch{map[string]*traffic{}, map[string]*traffic{}, siteMap{}, time.Now(), 0}
}

func (g *Agent) file(n string) string { return filepath.Join(g.dir, n) }

func (g *Agent) collect() {
	if on, _ := g.xr.Running(); !on {
		return
	}
	us, is, err := g.xr.Stats()
	if err != nil {
		return
	}
	g.mu.Lock()
	limit := g.limit
	g.mu.Unlock()
	ips := g.xr.readIPs(limit, us)
	g.mu.Lock()
	defer g.mu.Unlock()
	g.ips = ips
	g.acc.reads++
	g.acc.Sites.join(g.xr.sites.take())
	for _, p := range []struct{ to, from map[string]*traffic }{{g.acc.Users, us}, {g.acc.Inbounds, is}} {
		for k, t := range p.from {
			if t.Up+t.Down == 0 {
				continue
			}
			if p.to[k] == nil {
				p.to[k] = &traffic{}
			}
			p.to[k].Up += t.Up
			p.to[k].Down += t.Down
		}
	}
}

func (g *Agent) tunnelSettings() Settings {
	return Settings{EdgePort: g.base, TunnelConf: g.state.Tunnel}
}

// adopt makes a new state live, or explains why it cannot.
func (g *Agent) adopt(n nodeState) error {
	old := publicPorts(g.state.Config)
	for _, p := range publicPorts(n.Config) {
		if !p.Spare && !slices.Contains(old, p) && !portFree(p.Port, p.UDP) {
			return fmt.Errorf("port %d is already used by another program on that server", p.Port)
		}
	}
	if err := g.xr.Apply(n.Config); err != nil {
		return err
	}
	g.state = n
	if err := g.tun.Apply(g.tunnelSettings(), false); err != nil {
		return err
	}
	return writeJSON(g.file("agent-state.json"), n)
}

func (g *Agent) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if r.TLS == nil || r.Method != "POST" || !slices.Contains([]string{"/agent/sync", "/agent/probe", "/agent/vpn-off", "/agent/vpn-use", "/agent/vpn-devs", "/agent/update", "/agent/repair", "/agent/logs"}, r.URL.Path) ||
		subtle.ConstantTimeCompare([]byte(r.Header.Get("Authorization")), []byte("Bearer "+g.conf.Join.Token)) != 1 {
		notFound(w)
		return
	}
	if r.URL.Path == "/agent/update" || r.URL.Path == "/agent/repair" || r.URL.Path == "/agent/logs" {
		g.serveMaintenance(w, r)
		return
	}
	if r.URL.Path == "/agent/probe" {
		var hosts []string
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<16)).Decode(&hosts); err != nil || len(hosts) > 40 {
			http.Error(w, "bad request", 400)
			return
		}
		reply(w, 200, probeTargets(hosts))
		return
	}
	if r.URL.Path == "/agent/vpn-devs" {
		l, ok := g.xr.devs()
		if !ok {
			http.Error(w, "not known", http.StatusServiceUnavailable)
			return
		}
		reply(w, 200, l)
		return
	}
	if r.URL.Path == "/agent/vpn-off" || r.URL.Path == "/agent/vpn-use" {
		var q vpnOff
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<12)).Decode(&q); err != nil {
			http.Error(w, "bad request", 400)
			return
		}
		if r.URL.Path == "/agent/vpn-use" {
			reply(w, 200, g.xr.vpnUse(q))
			return
		}
		reply(w, 200, g.xr.vpnOff(q))
		return
	}
	var q syncReq
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 64<<20)).Decode(&q); err != nil {
		http.Error(w, "bad request", 400)
		return
	}
	g.mu.Lock()
	defer g.mu.Unlock()
	if q.State == nil && q.Hash != g.state.Hash {
		reply(w, 200, syncRes{NeedState: true, Seq: q.Ack})
		return
	}
	g.limit, g.errMsg = q.Limited, ""
	if q.State != nil {
		if err := g.adopt(*q.State); err != nil {
			g.errMsg = err.Error()
		}
	}
	if q.Restart {
		g.xr.Restart()
	}
	if q.Renew {
		if err := g.tun.Apply(g.tunnelSettings(), true); err != nil {
			g.errMsg = err.Error()
		}
	}
	// A batch is kept until the panel confirms it, so a lost answer loses no traffic.
	if g.sent != nil && q.Ack == g.seq {
		g.sent = nil
	}
	if g.sent == nil && g.acc.reads > 0 {
		g.sent, g.acc = g.acc, newBatch()
		g.seq = time.Now().UnixNano()
	}
	out, seq := g.sent, g.seq
	if out == nil { // nothing measured since the last confirmed batch
		out, seq = newBatch(), q.Ack
	}
	on, since := g.xr.Running()
	up := int64(0)
	if on {
		up = int64(time.Since(since).Seconds())
	}
	reply(w, 200, syncRes{Error: g.errMsg, Seq: seq, Secs: max(int64(out.reads)*10, 1), Users: out.Users, Inbounds: out.Inbounds, Sites: out.Sites, IPs: g.ips,
		Running: on, Uptime: up, Version: g.xr.Version(), App: version, Tunnel: g.tun.Status(g.tunnelSettings()), Sys: g.sys.view(), Tor: g.xr.torStatus(), IP: g.here.get()})
}

func initAgent(dir, addr string, port int) (joinCode, error) {
	var c agentConf
	os.MkdirAll(dir, 0o700)
	f := filepath.Join(dir, "agent.json")
	if b, err := os.ReadFile(f); err == nil {
		err = json.Unmarshal(b, &c)
		return c.Join, err
	}
	ip, cc := whereAmI()
	if addr == "" {
		addr = ip
	}
	if port == 0 {
		port = pickPort(false, 8443, 2087, 2096)
	}
	cert, err := loadCert(dir, addr)
	if err != nil {
		return c.Join, err
	}
	c.Join = joinCode{addr, port, strings.ToLower(strings.ReplaceAll(fingerprint(cert), ":", "")), randHex(32), cc}
	return c.Join, writeJSON(f, c)
}

func serveAgent(dir, bin string) error {
	shift, _ := strconv.Atoi(os.Getenv("TRAVERSE_PORT_SHIFT")) // lets a panel and an agent share one machine
	g := &Agent{dir: dir, base: 30080 + shift, acc: newBatch(), seq: time.Now().UnixNano()}
	b, err := os.ReadFile(g.file("agent.json"))
	if err != nil || json.Unmarshal(b, &g.conf) != nil {
		return fmt.Errorf("run `acclinevpn init-location` first")
	}
	g.xr = &Xray{bin: filepath.Join(bin, "xray"), dir: dir, apiPort: 30085}
	g.tun = &Tunnel{bin: filepath.Join(bin, "cloudflared"), dir: dir, unit: "traverse-tunnel", metrics: g.base + 1}
	cert, err := loadCert(dir, g.conf.Join.Host)
	if err != nil {
		return err
	}
	ln, err := net.Listen("tcp", fmt.Sprintf(":%d", g.conf.Join.Port))
	if err != nil {
		return err
	}
	edge, err := net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", g.base))
	if err != nil {
		return err
	}
	if b, err := os.ReadFile(g.file("agent-state.json")); err == nil && json.Unmarshal(b, &g.state) == nil {
		if err := g.xr.Apply(g.state.Config); err != nil {
			log.Print(err)
		}
		if err := g.tun.Apply(g.tunnelSettings(), false); err != nil {
			log.Print(err)
		}
	}
	fail := make(chan error, 2)
	routes := func() []route { g.mu.Lock(); defer g.mu.Unlock(); return g.state.Routes }
	go func() {
		fail <- newServer(arvanDoor(func() (string, string) {
			g.mu.Lock()
			defer g.mu.Unlock()
			t := g.state.Tunnel
			if t.ArvanHost == "" {
				return "", ""
			}
			return t.ArvanHost, arvanProof(&Server{Token: g.conf.Join.Token, TunnelConf: t}, "")
		}, routes, http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { notFound(w) }), g)).Serve(newMux(ln, &tls.Config{Certificates: []tls.Certificate{cert}, MinVersion: tls.VersionTLS12, NextProtos: []string{"http/1.1"}}))
	}()
	go func() {
		where := func() home { g.mu.Lock(); defer g.mu.Unlock(); return g.state.Home }
		fail <- newServer(passHome(where, edgeRouter(routes, http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { notFound(w) })))).Serve(edge)
	}()
	log.Printf("AcclineVPN %s location agent listening on port %d", version, g.conf.Join.Port)
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGTERM, os.Interrupt)
	defer stop()
	go every(ctx, 10*time.Second, g.collect)
	go every(ctx, 2*time.Second, g.sys.sample)
	go every(ctx, 30*time.Minute, g.here.look)
	go every(ctx, 5*time.Second, func() { g.mu.Lock(); s := g.tunnelSettings(); g.mu.Unlock(); g.tun.Poll(s) })
	select {
	case err = <-fail:
	case <-ctx.Done():
		err = nil
	}
	g.xr.Leave()
	return err
}

// whereAmI asks Cloudflare for this server's public address and country.
func whereAmI() (ip, country string) {
	ip = outboundIP()
	d := &net.Dialer{Timeout: 4 * time.Second}
	c := http.Client{Timeout: 6 * time.Second, Transport: &http.Transport{DialContext: func(ctx context.Context, _, a string) (net.Conn, error) { return d.DialContext(ctx, "tcp4", a) }}}
	res, err := c.Get("https://www.cloudflare.com/cdn-cgi/trace")
	if err != nil {
		return
	}
	defer res.Body.Close()
	b, _ := io.ReadAll(io.LimitReader(res.Body, 4096))
	for _, l := range strings.Split(string(b), "\n") {
		if v, ok := strings.CutPrefix(l, "ip="); ok && net.ParseIP(v) != nil {
			ip = v
		} else if v, ok := strings.CutPrefix(l, "loc="); ok && len(v) == 2 && v != "XX" {
			country = v
		}
	}
	return
}
