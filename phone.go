package main

// How people connect, and the iPhone app's locations.
//
// Every kind of app signs in under a name of its own, so traffic can be told apart: AcclineVPN on Android, Windows and Mac get
// identities derived from the user's, other apps use the user's own, and the devices' built-in VPN has a login.
//
// An iPhone has one VPN entry, to one server (its entry server), because only iOS itself may change which entry is used.
// The location is chosen on that server instead: it passes the phone's traffic on through the chosen location. Phones are
// recognised by the name that their profile carries, never by address, since mobile networks change addresses at will.

import (
	"bufio"
	"cmp"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"fmt"
	"maps"
	"net/http"
	"net/netip"
	"os/exec"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"
)

// AppUse is one way in which a user connects.
type AppUse struct {
	At    int64            `json:"at"`              // last time it asked for the subscription
	Seen  int64            `json:"seen"`            // last traffic
	Up    int64            `json:"up"`              // bytes ever
	Down  int64            `json:"down"`            //
	Since int64            `json:"since"`           // first seen, in nanoseconds
	Names map[string]int64 `json:"names,omitempty"` // other apps by name, and when each last asked
}

// Phone is an iPhone with the AcclineVPN profile.
type Phone struct {
	ID   string `json:"id"`
	Exit int64  `json:"exit"` // the chosen location, -1 for the entry server itself
	At   int64  `json:"at"`
	PhoneSet
	Ver  string   `json:"ver,omitempty"`  // the profile that it was given last, see profileVer
	Push *PushSub `json:"push,omitempty"` // where to tell it that the VPN ended
}

// PhoneSet is what a person chose in the app's settings. The iPhone's own VPN knows none of it, so its entry server does it.
type PhoneSet struct {
	DNS    string `json:"dns,omitempty"`    // a name server instead of the usual one
	NoQUIC bool   `json:"noquic,omitempty"` // apps use TCP at once
	Turbo  bool   `json:"turbo,omitempty"`  // several routes to the chosen location side by side
}

// ownKinds sign in with derived identities. "app" is an AcclineVPN app from before it said which one it is.
var ownKinds = []string{"android", "win", "mac", "app", "linux"} // only ever added at the end: a WireGuard key follows the place

const maxPhones = 12

func (u *User) copyUse() (map[string]*AppUse, []Phone) {
	m := map[string]*AppUse{}
	for k, v := range u.Apps {
		c := *v
		c.Names = maps.Clone(v.Names)
		m[k] = &c
	}
	return m, slices.Clone(u.Phones)
}

// kinds lists the derived identities that a user has.
func (u *User) kinds() (l []string) {
	for _, k := range ownKinds {
		if u.Apps[k] != nil {
			l = append(l, k)
		}
	}
	return
}

// as is the user as one kind of app signs in.
func (u *User) as(kind string) *User {
	m := hmac.New(sha256.New, []byte(u.UUID))
	m.Write([]byte("traverse-app-" + kind))
	b := m.Sum(nil)[:16]
	b[6], b[8] = b[6]&0x0f|0x40, b[8]&0x3f|0x80
	c := *u
	c.app, c.base = kind, cmp.Or(u.base, u.UUID)
	c.UUID = fmt.Sprintf("%x-%x-%x-%x-%x", b[:4], b[4:6], b[6:8], b[8:10], b[10:])
	return &c
}

func userKey(id int64, kind string) string {
	k := "u" + strconv.FormatInt(id, 10)
	if kind != "" {
		k += "-" + kind
	}
	return k
}

// clientsFor are all the identities of a user on one connection.
func clientsFor(i *Inbound, u *User) []M {
	if i.Kind == "wireguard" {
		l := []M{}
		for _, n := range []int{0, 5, 6, 7} {
			l = append(l, wgPeer(i, u, n, userKey(u.ID, "")))
		}
		for _, k := range u.kinds() {
			l = append(l, wgPeer(i, u.as(k), 0, userKey(u.ID, k)))
		}
		return l
	}
	if i.side() || i.Kind == "proxy" {
		return []M{clientFor(i, u)}
	}
	l := []M{clientFor(i, u)}
	for _, k := range u.kinds() {
		c := clientFor(i, u.as(k))
		c["email"] = userKey(u.ID, k)
		l = append(l, c)
	}
	return l
}

// byKind sorts readings like u12-mac by user and kind.
func byKind[T any](m map[string]T) map[int64]map[string]T {
	out := map[int64]map[string]T{}
	for k, v := range m {
		s, kind, _ := strings.Cut(strings.TrimPrefix(k, "u"), "-")
		id, err := strconv.ParseInt(s, 10, 64)
		if err != nil || !strings.HasPrefix(k, "u") {
			continue
		}
		if kind == "" {
			kind = "v2ray"
		}
		if out[id] == nil {
			out[id] = map[string]T{}
		}
		out[id][kind] = v
	}
	return out
}

func (u *User) use(kind string) *AppUse {
	if u.Apps == nil {
		u.Apps = map[string]*AppUse{}
	}
	if u.Apps[kind] == nil {
		u.Apps[kind] = &AppUse{Since: time.Now().UnixNano()}
	}
	return u.Apps[kind]
}

var appNames = []struct{ has, name string }{
	{"hiddify", "Hiddify"}, {"v2rayng", "v2rayNG"}, {"v2rayn", "v2rayN"}, {"happ/", "Happ"}, {"streisand", "Streisand"}, {"v2box", "V2Box"}, {"shadowrocket", "Shadowrocket"},
	{"nekobox", "NekoBox"}, {"nekoray", "NekoRay"}, {"throne", "Throne"}, {"foxray", "FoXray"}, {"karing", "Karing"}, {"stash", "Stash"}, {"flclash", "FlClash"}, {"clash-verge", "Clash Verge"}, {"clashmeta", "Clash Meta"}, {"mihomo", "mihomo"}, {"clash", "Clash"},
	{"sing-box", "sing-box"}, {"sfa/", "sing-box"}, {"sfi/", "sing-box"}, {"sfm/", "sing-box"}, {"loon", "Loon"}, {"quantumult", "Quantumult X"}, {"surge", "Surge"}, {"v2raytun", "v2RayTun"}, {"incy", "INCY"},
}
var platformRe = regexp.MustCompile(`^traverse/2\S* \((android|win|mac|linux)\)`)
var tokenRe = regexp.MustCompile(`^[a-z][a-z0-9 ._-]{1,23}`)

// whichApp reads an app's own introduction. An empty kind is a browser, a bot or something unknown that only looks.
func whichApp(ua string) (kind, name string) {
	ua = strings.ToLower(ua)
	if strings.HasPrefix(ua, "traverse/2") {
		if m := platformRe.FindStringSubmatch(ua); m != nil {
			return m[1], ""
		}
		return "app", ""
	}
	for _, x := range appNames {
		if strings.Contains(ua, x.has) {
			return "v2ray", x.name
		}
	}
	for _, x := range []string{"mozilla", "bot", "curl", "wget", "python", "go-http", "okhttp", "java/", "dalvik", "cfnetwork", "preview", "facebook", "whatsapp"} {
		if strings.Contains(ua, x) {
			return "", ""
		}
	}
	if n := tokenRe.FindString(ua); n != "" {
		return "v2ray", strings.TrimRight(n, " ._-")
	}
	return "", ""
}

// sawApp notes that an app asked for its subscription. A AcclineVPN app seen for the first time gets its identity on every
// server before it is told about it.
func (a *App) sawApp(id int64, kind, name string) {
	if kind == "" {
		return
	}
	fresh := false
	a.st.mu.Lock()
	for _, u := range a.st.d.Users {
		if u.ID != id {
			continue
		}
		fresh = u.Apps[kind] == nil && slices.Contains(ownKinds, kind)
		x := u.use(kind)
		x.At = time.Now().Unix()
		if name != "" {
			if x.Names == nil {
				x.Names = map[string]int64{}
			}
			x.Names[name] = x.At
			for len(x.Names) > 6 {
				old := name
				for n, t := range x.Names {
					if t < x.Names[old] {
						old = n
					}
				}
				delete(x.Names, old)
			}
		}
		a.st.dirty = true
	}
	a.st.mu.Unlock()
	if fresh {
		a.push(3 * time.Second)
	}
}

// push brings this server up to date at once, and waits a moment for the others.
func (a *App) push(wait time.Duration) {
	if err := a.Sync(); err != nil {
		a.xr.log.add("[AcclineVPN] " + err.Error())
	}
	a.remMu.Lock()
	ids := slices.Collect(maps.Keys(a.rem))
	a.remMu.Unlock()
	var g sync.WaitGroup
	for _, id := range ids {
		g.Add(1)
		go func() { defer g.Done(); a.syncRemote(id, false, false, true) }()
	}
	done := make(chan struct{})
	go func() { g.Wait(); close(done) }()
	select {
	case <-done:
	case <-time.After(wait):
	}
}

// knows says whether a server has already heard of something that was new at since.
func (a *App) knows(server, since int64) bool {
	if server == 0 {
		return true
	}
	r := a.remote(server)
	if r == nil {
		return false
	}
	r.smu.RLock()
	defer r.smu.RUnlock()
	return r.synced.UnixNano() > since
}

/* ---------- iPhones ---------- */

var phoneRe = regexp.MustCompile(`^iphone-[0-9a-f]{10}$`)

func (a *App) hasIKE(server int64) bool {
	return slices.ContainsFunc(a.st.Inbounds(), func(i *Inbound) bool { return i.Server == server && i.Enabled && i.Kind == "ikev2" })
}

// entry is the server that a user's iPhones connect to: this one if it can be, or else the first location that offers IKEv2.
func (a *App) entry(u *User) *Server {
	allow, ins := allower(a.st.Groups()), a.st.Inbounds()
	var best *Server
	for _, v := range a.st.Servers() {
		if !v.Enabled || v.Bridge || best != nil && best.ID < v.ID {
			continue
		}
		if slices.ContainsFunc(ins, func(i *Inbound) bool {
			return i.Server == v.ID && i.Enabled && i.Kind == "ikev2" && allow(u, i.ID)
		}) {
			best = v
		}
	}
	return best
}

// exit is a location that an entry server can pass traffic on to.
type exitTo struct {
	srv *Server
	in  *Inbound
}

func (i *Inbound) relays() bool { return i.Enabled && (i.Kind == "flux" || i.Kind == "reality") }

func (a *App) exits(from int64) (l []exitTo) {
	for _, v := range a.st.Servers() {
		if v.ID == from || !v.Enabled || v.Bridge {
			continue
		}
		var in *Inbound
		for _, i := range a.st.Inbounds() {
			if i.Server == v.ID && i.relays() && (in == nil || i.Kind == "flux" && in.Kind != "flux") {
				in = i
			}
		}
		if in != nil {
			l = append(l, exitTo{v, in})
		}
	}
	slices.SortFunc(l, func(a, b exitTo) int { return int(a.srv.ID - b.srv.ID) })
	return
}

const turboShift = 50
const exitBase = 30200 // the first of the local ports through which an entry server sends phones to other locations
const exitMark = "0x7a76"

type vpnExit struct {
	Server int64 `json:"server"`
	Port   int   `json:"port"`
	Turbo  int   `json:"turbo,omitempty"` // the same place over all routes at once
}
type vpnPhone struct {
	ID   string `json:"id"`
	Exit int64  `json:"exit"` // -1 for the entry server itself
	PhoneSet
}

// addExits gives an entry server one way to every other location, and returns them. They are always there, so that choosing a
// location never restarts anything.
func (a *App) addExits(c M, from int64, phones bool) (l []vpnExit) {
	outs, inb := c["outbounds"].([]any), c["inbounds"].([]M)
	rules, r := c["routing"].(M)["rules"].([]any), []any{}
	bal := []M{}
	for n, x := range a.exits(from) {
		tag, port := fmt.Sprintf("to%d", x.srv.ID), exitBase+n
		first := ""
		for _, d := range x.in.doors() {
			if len(d.TCP) == 0 && d.Kind == "reality" {
				e := *d
				e.TCP = []int{d.Port}
				d = &e
			}
			t, names := d.outbounds(x.srv.Addr, "", &User{UUID: relayID(x.in, from)}, a.st.Settings().Fingerprint)
			for k := range min(len(t), 2) { // two doors of each kind are enough between servers
				t[k]["tag"] = tag + "-" + names[k]
				if d.Kind == "reality" { // otherwise Xray drops QUIC without a word, and apps wait for it
					t[k]["settings"].(M)["vnext"].([]M)[0]["users"].([]M)[0]["flow"] = vision + "-udp443"
				}
				if first == "" {
					first = tag + "-" + names[k]
				}
				outs = append(outs, t[k])
			}
		}
		if first == "" {
			continue
		}
		way := vpnExit{x.srv.ID, port, 0}
		if n < turboShift {
			way.Turbo = port + turboShift
		}
		l = append(l, way)
		for _, w := range []struct {
			tag, by string
			port    int
		}{{tag, "leastPing", way.Port}, {tag + "x", "roundRobin", way.Turbo}} {
			if w.port == 0 {
				continue
			}
			bal = append(bal, M{"tag": w.tag, "selector": []string{tag + "-"}, "strategy": M{"type": w.by}, "fallbackTag": first})
			if !phones {
				continue
			}
			inb = append(inb, M{"tag": w.tag, "listen": "127.0.0.1", "port": w.port, "protocol": "dokodemo-door", "settings": M{"network": "tcp,udp", "followRedirect": true}, "streamSettings": M{"sockopt": M{"tproxy": "tproxy"}}})
			r = append(r, M{"type": "field", "inboundTag": []string{w.tag}, "balancerTag": w.tag})
		}
	}
	if len(l) == 0 {
		return
	}
	c["outbounds"], c["inbounds"] = outs, inb
	c["routing"].(M)["rules"] = slices.Concat(rules[:1:1], r, rules[1:]) // after the one that keeps private networks closed
	c["routing"].(M)["balancers"] = bal
	sel := []string{}
	for _, x := range l {
		sel = append(sel, fmt.Sprintf("to%d-", x.Server))
	}
	c["observatory"] = M{"subjectSelector": sel, "probeURL": "https://www.gstatic.com/generate_204", "probeInterval": "60s", "enableConcurrency": true}
	return
}

// phonesOn lists the phones on an entry server that go on to another location or have settings of their own.
func (a *App) phonesOn(server int64, users []*User, now int64) (l []vpnPhone) {
	for _, u := range users {
		if len(u.Phones) == 0 || !u.CanConnect(now) {
			continue
		}
		e := a.entry(u)
		if e == nil || e.ID != server {
			continue
		}
		for _, p := range u.Phones {
			x := vpnPhone{p.ID, -1, p.PhoneSet}
			if v := a.exitOf(u, e, p); v.ID != e.ID {
				x.Exit = v.ID
			}
			if x != (vpnPhone{ID: p.ID, Exit: -1}) {
				l = append(l, x)
			}
		}
	}
	return
}

// places are the locations an iPhone can choose, its entry server first.
func (a *App) phonePlaces(u *User, e *Server) []*Server {
	if e == nil {
		return nil
	}
	l, allow, ins := []*Server{e}, allower(a.st.Groups()), a.st.Inbounds()
	for _, x := range a.exits(e.ID) {
		if slices.ContainsFunc(ins, func(i *Inbound) bool { return i.Server == x.srv.ID && i.Enabled && allow(u, i.ID) }) {
			l = append(l, x.srv)
		}
	}
	return l
}

func (a *App) exitOf(u *User, e *Server, p Phone) *Server {
	for _, v := range a.phonePlaces(u, e) {
		if v.ID == p.Exit {
			return v
		}
	}
	return e
}

// phoneOf finds a user's phone, and adds it when it is new. The oldest gives way when there are too many.
func (a *App) phoneOf(id int64, dev string, set func(*Phone)) (out Phone) {
	a.st.mu.Lock()
	defer a.st.mu.Unlock()
	for _, u := range a.st.d.Users {
		if u.ID != id {
			continue
		}
		n := slices.IndexFunc(u.Phones, func(p Phone) bool { return p.ID == dev })
		if n < 0 {
			if len(u.Phones) >= maxPhones {
				slices.SortFunc(u.Phones, func(a, b Phone) int { return int(a.At - b.At) })
				u.Phones = u.Phones[1:]
			}
			u.Phones = append(u.Phones, Phone{ID: dev, Exit: -1})
			n = len(u.Phones) - 1
		}
		p := &u.Phones[n]
		if now := time.Now().Unix(); now-p.At > 3600 || set != nil {
			p.At, a.st.dirty = now, true
		}
		if set != nil {
			set(p)
		}
		u.use("ios").At = time.Now().Unix()
		return *p
	}
	return
}

// phoneGo sends a phone to another location. A connection that is up stays up: only where its traffic leaves changes.
func (a *App) phoneGo(u *User, dev, addr string) error {
	e := a.entry(u)
	for _, v := range a.phonePlaces(u, e) {
		if v.Addr != addr {
			continue
		}
		to := v.ID
		if to == e.ID {
			to = -1
		}
		if a.phoneOf(u.ID, dev, nil).Exit == to {
			return nil
		}
		a.phoneOf(u.ID, dev, func(p *Phone) { p.Exit = to })
		if e.ID == 0 {
			return a.Sync()
		}
		return a.syncRemote(e.ID, false, false, true)
	}
	return bad("that location is not part of this plan any more")
}

// phoneSet stores a phone's settings and puts them to work on its entry server.
func (a *App) phoneSet(u *User, dev string, s PhoneSet) error {
	if s.DNS != "" {
		ip, err := netip.ParseAddr(s.DNS)
		if err != nil || !ip.Is4() || !ip.IsGlobalUnicast() || ip.IsPrivate() || slices.ContainsFunc(privateNets, func(n string) bool { return netip.MustParsePrefix(n).Contains(ip) }) {
			return bad("the name server must be a public IPv4 address such as 1.1.1.1")
		}
		s.DNS = ip.String()
	}
	if a.phoneOf(u.ID, dev, nil).PhoneSet == s {
		return nil
	}
	a.phoneOf(u.ID, dev, func(p *Phone) { p.PhoneSet = s })
	e := a.entry(u)
	if e == nil {
		return nil
	}
	if e.ID == 0 {
		return a.Sync()
	}
	return a.syncRemote(e.ID, false, false, true)
}

// phoneUse asks the entry server about a phone's session.
func (a *App) phoneUse(e *Server, dev, from string) (n vpnUse) {
	q := vpnOff{Dev: dev, From: from}
	if e.ID == 0 {
		return a.xr.vpnUse(q)
	}
	r := a.remote(e.ID)
	if r == nil || r.post(e, "/agent/vpn-use", q, &n) != nil {
		n = vpnUse{Lost: true}
	}
	return
}

// phoneOuts are the addresses that other sites see of phones at each location. With them the page can tell by itself whether
// the VPN is on while the panel is out of reach.
func (a *App) phoneOuts(u *User) []M {
	l := []M{}
	for _, v := range a.phonePlaces(u, a.entry(u)) {
		if ip := a.outIP(v); ip != "" {
			l = append(l, M{"out": ip, "addr": v.Addr, "cc": strings.ToUpper(v.Country), "city": v.City})
		}
	}
	return l
}

func (a *App) phoneState(out M, u *User, dev, ip, exit string) M {
	e := a.entry(u)
	if e == nil {
		return out
	}
	v, s := a.exitOf(u, e, a.phoneOf(u.ID, dev, nil)), a.phoneUse(e, dev, ip)
	out["exit"] = v.Addr
	if s.Lost {
		out["unsure"] = true
		return out
	}
	if !s.Up {
		if s.Try {
			out["try"] = true
		}
		return out
	}
	// A phone that dropped off without a word leaves its session behind for a while. What counts is that the session carried
	// something just now, which the page makes sure of before it asks, or that the phone's traffic comes through a server. The
	// address that a site saw proves nothing by itself: iOS goes on using connections from before the VPN.
	through := s.Idle <= 3
	for _, x := range []string{ip, exit} {
		through = through || x != "" && (x == e.Addr || x == v.Addr)
	}
	if through {
		out["on"], out["cc"], out["city"], out["id"], out["addr"] = true, strings.ToUpper(v.Country), v.City, v.ID, v.Addr
		out["out"], out["loc"] = a.seenAs(v)
		out["up"], out["down"], out["secs"] = s.In, s.Out, max(1, s.Secs)
	} else {
		out["held"] = true // there is a session, but nothing has come through it lately
	}
	return out
}

// seenAs is what other sites see of people who come out at a location.
func (a *App) seenAs(v *Server) (ip, country string) {
	ip = a.outIP(v)
	return ip, cmp.Or(a.countryOf(ip), strings.ToUpper(v.Country))
}

func (a *App) phoneOff(u *User, dev string) (n int) {
	e, q := a.entry(u), vpnOff{Dev: dev}
	if e == nil {
		return 0
	}
	if e.ID == 0 {
		return a.xr.vpnOff(q)
	}
	if r := a.remote(e.ID); r != nil {
		r.post(e, "/agent/vpn-off", q, &n)
	}
	return
}

func devOf(r *http.Request) string {
	if d := r.URL.Query().Get("d"); phoneRe.MatchString(d) {
		return d
	}
	return ""
}

/* ---------- on the entry server ---------- */

// hangUp ends a session and makes sure that the phone hears of it. A phone that missed the message would go on sending into
// a VPN that is no longer there, and look offline.
func hangUp(id string) {
	if _, err := sysRun("swanctl", "--terminate", "--ike-id", id, "--timeout", "8"); err != nil {
		sysRun("swanctl", "--terminate", "--ike-id", id, "--force")
	}
}

func (m *vpnMgr) ensure(table string, rule ...string) {
	if _, err := sysRun("iptables", append([]string{"-t", table, "-C"}, rule...)...); err != nil {
		sysRun("iptables", append([]string{"-t", table, "-I"}, rule...)...)
	}
}

// phoneNet makes room for the rules of single phones, before the rules for everyone.
func (m *vpnMgr) phoneNet() {
	for _, x := range [][3]string{{"nat", "PREROUTING", "TRAVERSE-DNS"}, {"filter", "FORWARD", "TRAVERSE-PHONE"}} {
		sysRun("iptables", "-t", x[0], "-N", x[2])
		m.ensure(x[0], x[1], "-s", vpnPool["ikev2"], "-j", x[2])
	}
}

// exitNet prepares the way from phones to the local ports of Xray.
func (m *vpnMgr) exitNet() {
	if out, _ := sysRun("ip", "rule", "list"); !strings.Contains(out, exitMark) {
		sysRun("ip", "rule", "add", "fwmark", exitMark, "lookup", "7676", "priority", "90")
	}
	sysRun("ip", "route", "replace", "local", "0.0.0.0/0", "dev", "lo", "table", "7676")
	sysRun("iptables", "-t", "mangle", "-N", "TRAVERSE-EXIT")
	m.ensure("mangle", "PREROUTING", "-s", vpnPool["ikev2"], "-j", "TRAVERSE-EXIT")
	m.ensure("mangle", "OUTPUT", "-d", vpnPool["ikev2"], "-p", "tcp", "--tcp-flags", "SYN,RST", "SYN", "-j", "TCPMSS", "--set-mss", "1340")
	m.ensure("filter", "INPUT", "-s", vpnPool["ikev2"], "-m", "mark", "--mark", exitMark, "-j", "ACCEPT")
}

// steer writes which phone goes where, and what else it asked for. The caller holds the lock.
func (m *vpnMgr) steer(l []session) {
	if m.last == nil || !m.last.has("ikev2") {
		return
	}
	way, want, to, set := map[int64]vpnExit{}, map[string]vpnPhone{}, map[string]int{}, map[string]PhoneSet{}
	for _, x := range m.last.Exits {
		way[x.Server] = x
	}
	for _, p := range m.last.Phones {
		want[p.ID] = p
	}
	for _, s := range l {
		p, ok := want[s.dev]
		if !ok || s.dev == "" || s.vip == "" {
			continue
		}
		set[s.vip] = p.PhoneSet
		if x := way[p.Exit]; p.Exit >= 0 && x.Port > 0 {
			to[s.vip] = x.Port
			if p.Turbo && x.Turbo > 0 {
				to[s.vip] = x.Turbo
			}
		}
	}
	var b strings.Builder
	if len(m.last.Exits) > 0 {
		b.WriteString("*mangle\n:TRAVERSE-EXIT - [0:0]\n-A TRAVERSE-EXIT -d 10.0.0.0/8 -j RETURN\n") // names are looked up here
		for _, v := range slices.Sorted(maps.Keys(to)) {
			if set[v].NoQUIC { // refused below
				fmt.Fprintf(&b, "-A TRAVERSE-EXIT -s %s/32 -p udp --dport 443 -j RETURN\n", v)
			}
			for _, p := range []string{"tcp", "udp"} {
				fmt.Fprintf(&b, "-A TRAVERSE-EXIT -s %s/32 -p %s -j TPROXY --on-port %d --on-ip 127.0.0.1 --tproxy-mark %s/0xffffffff\n", v, p, to[v], exitMark)
			}
		}
		b.WriteString("COMMIT\n")
	}
	vips := slices.Sorted(maps.Keys(set))
	b.WriteString("*nat\n:TRAVERSE-DNS - [0:0]\n")
	for _, v := range vips {
		if set[v].DNS == "" {
			continue
		}
		for _, d := range vpnDNS {
			for _, p := range []string{"udp", "tcp"} {
				fmt.Fprintf(&b, "-A TRAVERSE-DNS -s %s/32 -d %s/32 -p %s --dport 53 -j DNAT --to-destination %s\n", v, d[0], p, set[v].DNS)
			}
		}
	}
	b.WriteString("COMMIT\n*filter\n:TRAVERSE-PHONE - [0:0]\n")
	for _, v := range vips {
		if set[v].NoQUIC {
			fmt.Fprintf(&b, "-A TRAVERSE-PHONE -s %s/32 -p udp --dport 443 -j REJECT\n", v)
		}
	}
	b.WriteString("COMMIT\n")
	f := filepath.Join(m.dir, "exits.rules")
	m.write(f, b.String(), 0o600)
	if out, err := sysRun("sh", "-c", "iptables-restore -n < '"+f+"'"); err != nil {
		m.log("the phones' own rules were not accepted: " + lastLine(out))
		return
	}
	for v, p := range m.steered {
		if to[v] != p { // what is still open through the old location ends, so that apps open it again through the new one
			sysRun("ss", "-K", "dst", v)
		}
	}
	m.steered = to
}

// sysWatch calls f for every line that a long-running command prints, until the context ends.
var sysWatch = func(ctx context.Context, f func(string), name string, args ...string) {
	c := exec.CommandContext(ctx, name, args...)
	out, err := c.StdoutPipe()
	if err != nil || c.Start() != nil {
		return
	}
	for s := bufio.NewScanner(out); s.Scan(); {
		f(s.Text())
	}
	c.Wait()
}

// watch steers a phone the moment it connects, and keeps the last count of a session that ends.
func (m *vpnMgr) watch() {
	if m.watching {
		return
	}
	m.watching = true
	go func() {
		for {
			sysWatch(context.Background(), func(s string) {
				if !strings.Contains(s, "updown") {
					return
				}
				m.mu.Lock()
				defer m.mu.Unlock()
				if !strings.Contains(s, "{up=yes") {
					for _, x := range parseSAs(s) {
						if x.in+x.out > 0 {
							if m.gone == nil {
								m.gone = map[string]session{}
							}
							m.gone[x.key] = x
						}
					}
				}
				if m.last != nil && len(m.last.Phones) > 0 {
					m.steer(m.sessions())
				}
			}, "stdbuf", "-oL", "swanctl", "--monitor-sa", "--raw")
			time.Sleep(3 * time.Second)
		}
	}()
}
