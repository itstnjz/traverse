package main

// WireGuard, a plain SOCKS5/HTTP proxy, and the protocols that Xray does not speak: TUIC, AnyTLS and Mieru. Those three are
// taken in by a second program, mihomo, which is downloaded the first time one of them is added. It only opens the wrapping:
// every user goes on to a local door of Xray under their own identity, so limits, blocking and statistics stay in one place.

import (
	"bufio"
	"bytes"
	"cmp"
	"compress/gzip"
	"context"
	"crypto/ecdh"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"regexp"
	"runtime"
	"slices"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"
)

// side says whether the second program takes this connection in.
func (i *Inbound) side() bool { return i.Kind == "tuic" || i.Kind == "anytls" || i.Kind == "mieru" }

// recent lists what a location older than 2.18 cannot run.
func (i *Inbound) recent() bool {
	return i.side() || slices.Contains([]string{"wireguard", "proxy", "ss", "ss-ws", "ss-reality", "vmess-tcp"}, i.Kind)
}

func atLeast(v string, major, minor int) bool {
	var a, b int
	fmt.Sscanf(v, "%d.%d", &a, &b)
	return a > major || a == major && b >= minor
}

func derive32(uuid, what string) []byte {
	m := hmac.New(sha256.New, []byte(uuid))
	m.Write([]byte(what))
	return m.Sum(nil)
}

/* ---------- WireGuard ---------- */

// A WireGuard key works on one device at a time, so everyone has several: one for app links and the first file, one for each
// kind of AcclineVPN app, two more files, and one for AmneziaWG.
const wgSlots, wgMTU = 8, 1280

type wgKey struct{ priv, pub, v4, v6 string }

var wgKeys sync.Map // making a key takes a while, and they are asked for every few seconds

func wgFor(i *Inbound, u *User, slot int) wgKey {
	if n := slices.Index(ownKinds, u.app); n >= 0 {
		slot = 1 + n
	}
	id := fmt.Sprintf("%s/%d/%d/%d", u.UUID, u.ID, i.ID, slot)
	if k, ok := wgKeys.Load(id); ok {
		return k.(wgKey)
	}
	p, err := ecdh.X25519().NewPrivateKey(derive32(u.UUID, fmt.Sprintf("traverse-wg-%d-%d", i.ID, slot)))
	if err != nil {
		panic(err)
	}
	n := (u.ID*wgSlots + int64(slot)) % (1 << 20) // 10.80.0.0/12
	e := base64.StdEncoding
	k := wgKey{e.EncodeToString(p.Bytes()), e.EncodeToString(p.PublicKey().Bytes()), fmt.Sprintf("10.%d.%d.%d", 80+n>>16, n>>8&255, n&255), fmt.Sprintf("fd7a:76::%x:%x", n>>16+1, n&0xffff)}
	wgKeys.Store(id, k)
	return k
}

func wgPeer(i *Inbound, u *User, slot int, email string) M {
	k := wgFor(i, u, slot)
	return M{"email": email, "level": 0, "publicKey": k.pub, "allowedIPs": []string{k.v4 + "/32", k.v6 + "/128"}}
}

// wgHidden gives a WireGuard connection its second door, on a port that nothing else there uses.
func (a *App) wgHidden(i *Inbound, srv *Server) {
	if i.ServerKey == "" {
		i.ServerKey = randHex(12)
	}
	used := map[int]bool{i.Port: true, srv.Port: true, 500: true, 4500: true, 443: true, 53: true}
	for _, o := range a.st.Inbounds() {
		if o.ID != i.ID && o.Server == i.Server {
			_, u := o.ports()
			for _, p := range u {
				used[p] = true
			}
		}
	}
	if len(i.UDP) == 1 && !used[i.UDP[0]] {
		return
	}
	i.UDP = nil
	for _, p := range []int{2408, 8443, 3478, 2083, 1701, 20000 + int(randBytes(1)[0])*39, 20001 + int(randBytes(1)[0])*39} {
		if !used[p] && (i.Server != 0 || portFree(p, true)) {
			i.UDP = []int{p}
			return
		}
	}
}

// hideWG does that for connections made by an older version.
func (a *App) hideWG() {
	for _, i := range a.st.Inbounds() {
		if i.Kind != "wireguard" || len(i.UDP) > 0 && i.ServerKey != "" {
			continue
		}
		if srv, err := a.st.Server(i.Server); err == nil {
			a.wgHidden(i, srv)
			a.st.PutInbound(i)
			if len(i.UDP) > 0 {
				a.notify("core", fmt.Sprintf("%s now has a hidden way for AcclineVPN apps. Open port %d (UDP) in the firewall of %s's hosting provider.", i.Name, i.UDP[0], srv.Name))
			}
		}
	}
}

func newWGKeys() (priv, pub string) {
	a, b := newRealityKeys()
	x, _ := base64.RawURLEncoding.DecodeString(a)
	y, _ := base64.RawURLEncoding.DecodeString(b)
	return base64.StdEncoding.EncodeToString(x), base64.StdEncoding.EncodeToString(y)
}

// wgFile is a configuration for the WireGuard app. With junk it is for AmneziaWG, which sends a few meaningless packets before
// the handshake. Filters look for that handshake at the start; an ordinary server simply drops the junk.
func wgFile(i *Inbound, u *User, slot int, addr string, junk bool) []byte {
	k, x := wgFor(i, u, slot), ""
	if junk {
		x = "Jc = 5\nJmin = 50\nJmax = 700\nS1 = 0\nS2 = 0\nH1 = 1\nH2 = 2\nH3 = 3\nH4 = 4\n" +
			"I1 = <b 0xc00000000108><r 8><b 0x0000449e><r 600><r 582>\n" // looks like the first packet of a visit to a website over QUIC
	}
	return []byte(fmt.Sprintf("[Interface]\nPrivateKey = %s\nAddress = %s/32, %s/128\nDNS = 1.1.1.1, 8.8.8.8\nMTU = %d\n%s\n[Peer]\nPublicKey = %s\nAllowedIPs = 0.0.0.0/0, ::/0\nEndpoint = %s\nPersistentKeepalive = 25\n",
		k.priv, k.v4, k.v6, wgMTU, x, i.Public, net.JoinHostPort(addr, strconv.Itoa(i.Port))))
}

// Xray's own command line cannot change the users of a WireGuard connection, but its programming interface can. This is the
// little of gRPC that it takes: one call with one message.
func pb(field int, b []byte) []byte {
	return append(binary.AppendUvarint(binary.AppendUvarint(nil, uint64(field)<<3|2), uint64(len(b))), b...)
}

var h2c = &http.Client{Timeout: 10 * time.Second, Transport: &http.Transport{Protocols: func() *http.Protocols { p := new(http.Protocols); p.SetUnencryptedHTTP2(true); return p }()}}

func (x *Xray) alter(tag, kind string, op []byte) error {
	typed := func(name string, b []byte) []byte { return append(pb(1, []byte(name)), pb(2, b)...) }
	msg := append(pb(1, []byte(tag)), pb(2, typed("xray.app.proxyman.command."+kind, op))...)
	b := binary.BigEndian.AppendUint32([]byte{0}, uint32(len(msg)))
	q, err := http.NewRequest("POST", fmt.Sprintf("http://127.0.0.1:%d/xray.app.proxyman.command.HandlerService/AlterInbound", x.port()), bytes.NewReader(append(b, msg...)))
	if err != nil {
		return err
	}
	q.Header.Set("Content-Type", "application/grpc")
	q.Header.Set("Te", "trailers")
	r, err := h2c.Do(q)
	if err != nil {
		return err
	}
	defer r.Body.Close()
	io.Copy(io.Discard, r.Body)
	s, m := r.Trailer.Get("Grpc-Status"), r.Trailer.Get("Grpc-Message")
	if s == "" {
		s, m = r.Header.Get("Grpc-Status"), r.Header.Get("Grpc-Message")
	}
	if s != "0" {
		return fmt.Errorf("Xray refused the change: %s", m)
	}
	return nil
}

// livePeers changes who may use a WireGuard connection while it runs. Someone's keys are always replaced together, because
// Xray removes them by name and a person has several.
func (x *Xray) livePeers(tag string, old, new []M) bool {
	by := func(l []M) map[string][]M {
		m := map[string][]M{}
		for _, p := range l {
			e := p["email"].(string)
			m[e] = append(m[e], p)
		}
		return m
	}
	o, n := by(old), by(new)
	for e, l := range o {
		if reflect.DeepEqual(l, n[e]) {
			continue
		}
		for range l {
			if x.alter(tag, "RemoveUserOperation", pb(1, []byte(e))) != nil {
				return false
			}
		}
	}
	for e, l := range n {
		if reflect.DeepEqual(l, o[e]) {
			continue
		}
		for _, p := range l {
			key, _ := base64.StdEncoding.DecodeString(p["publicKey"].(string))
			c := pb(1, []byte(hex.EncodeToString(key)))
			for _, a := range p["allowedIPs"].([]any) {
				c = append(c, pb(5, []byte(a.(string)))...)
			}
			acc := append(pb(1, []byte("xray.proxy.wireguard.PeerConfig")), pb(2, c)...)
			if x.alter(tag, "AddUserOperation", pb(1, append(pb(2, []byte(e)), pb(3, acc)...))) != nil {
				return false
			}
		}
	}
	return true
}

// swapInbound replaces a whole connection while the others go on. It is for kinds whose users cannot be changed one by one.
func (x *Xray) swapInbound(in M) bool {
	f := filepath.Join(x.dir, "xray.add.json")
	if writeJSON(f, M{"inbounds": []M{in}}) != nil {
		return false
	}
	defer os.Remove(f)
	if _, err := x.run("api", "rmi", x.server(), in["tag"].(string)); err != nil {
		return false
	}
	_, err := x.run("api", "adi", x.server(), f)
	return err == nil
}

/* ---------- the second program ---------- */

const sideVersion, sidePort = "v1.19.36", 30086

var sideURL = "https://github.com/MetaCubeX/mihomo/releases/download/"

var sideSums = map[string][2]string{
	"amd64": {"amd64-compatible", "fd5dffb1d8b3a9428fc63b42dc31c7620165cb46a76e0fe313eb1d41ef4d0f69"},
	"arm64": {"arm64", "8ded8c0519e8c10cecdc0e41f1317e798c47947f7337c91a562600ab3ce60925"},
}

func sideLogin(u *User) (name, pass string) { // the same for every app: the second program knows one login per person
	b := &User{UUID: cmp.Or(u.base, u.UUID)}
	return b.as("side").UUID, hex.EncodeToString(derive32(b.UUID, "traverse-side"))[:24]
}

// sideConf is its configuration. It lists everyone who has the connection, also those whose plan has ended: Xray turns them
// away, and the program is left alone when a plan ends or starts again.
func sideConf(ins []*Inbound, users []*User, allow allowFunc) M {
	lis, px, rules := []M{}, []M{}, []string{}
	for _, i := range ins {
		if !i.Enabled || !i.side() {
			continue
		}
		who := map[string]string{}
		for _, u := range users {
			if !allow(u, i.ID) {
				continue
			}
			key, pass := userKey(u.ID, ""), ""
			if name, p := sideLogin(u); i.Kind == "tuic" {
				key, pass = name, p
			} else {
				pass = p
			}
			who[key] = pass
			to := fmt.Sprintf("%d-%d", i.ID, u.ID)
			px = append(px, M{"name": to, "type": "vless", "server": "127.0.0.1", "port": i.LocalPort(), "uuid": u.UUID, "udp": true, "network": "tcp", "encryption": ""})
			rules = append(rules, fmt.Sprintf("AND,((IN-NAME,%s),(IN-USER,%s)),%s", i.Tag(), key, to))
		}
		if len(who) == 0 { // nobody to let in
			continue
		}
		l := M{"name": i.Tag(), "type": i.Kind, "listen": "0.0.0.0", "port": i.Port, "users": who}
		switch i.Kind {
		case "mieru":
			l["transport"] = "TCP"
		case "tuic":
			l["alpn"], l["congestion-controller"], l["max-idle-time"], l["authentication-timeout"] = []string{"h3"}, "bbr", 30000, 3000
			fallthrough
		default:
			l["certificate"], l["private-key"] = i.Cert, i.CertKey
		}
		lis = append(lis, l)
	}
	if len(lis) == 0 {
		return nil
	}
	return M{"mode": "rule", "log-level": "error", "ipv6": true, "external-controller": fmt.Sprintf("127.0.0.1:%d", sidePort), "geo-auto-update": false, "find-process-mode": "off",
		"profile": M{"store-selected": false, "store-fake-ip": false}, "dns": M{"enable": false}, "listeners": lis, "proxies": px, "rules": append(rules, "MATCH,REJECT")}
}

type sideMgr struct {
	own    *proc // when it runs on its own
	tried  bool
	mu     sync.Mutex
	x      *Xray
	secret string
	cur    string
	cancel context.CancelFunc
	done   chan struct{}
	busy   bool // downloading
	retry  time.Time
}

func (m *sideMgr) say(s string) {
	m.x.log.add(time.Now().Format("2006/01/02 15:04:05") + " [AcclineVPN] " + s)
}

func (m *sideMgr) binary() string {
	for _, p := range []string{filepath.Join(filepath.Dir(m.x.bin), "mihomo"), filepath.Join(m.x.dir, "mihomo-"+sideVersion)} {
		if s, err := os.Stat(p); err == nil && !s.IsDir() {
			return p
		}
	}
	return ""
}

// fetch downloads the program and accepts it only if it is exactly the one this version was tested with.
func (m *sideMgr) fetch() error {
	a, ok := sideSums[runtime.GOARCH]
	if !ok {
		return fmt.Errorf("there is no build for this kind of processor")
	}
	c := http.Client{Timeout: 5 * time.Minute}
	r, err := c.Get(sideURL + sideVersion + "/mihomo-linux-" + a[0] + "-" + sideVersion + ".gz")
	if err != nil {
		return err
	}
	defer r.Body.Close()
	b, err := io.ReadAll(io.LimitReader(r.Body, 100<<20))
	if err != nil {
		return err
	}
	if s := sha256.Sum256(b); r.StatusCode != 200 || hex.EncodeToString(s[:]) != a[1] {
		return fmt.Errorf("the download was not complete (status %d)", r.StatusCode)
	}
	z, err := gzip.NewReader(bytes.NewReader(b))
	if err != nil {
		return err
	}
	if b, err = io.ReadAll(z); err != nil {
		return err
	}
	p := filepath.Join(m.x.dir, "mihomo-"+sideVersion)
	if err := os.WriteFile(p+".new", b, 0o755); err != nil {
		return err
	}
	if old, _ := filepath.Glob(filepath.Join(m.x.dir, "mihomo-v*")); len(old) > 0 {
		for _, o := range old {
			if o != p+".new" {
				os.Remove(o)
			}
		}
	}
	return os.Rename(p+".new", p)
}

func (m *sideMgr) apply(c M) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if c == nil {
		m.stop()
		return
	}
	if m.binary() == "" {
		if m.busy || time.Now().Before(m.retry) {
			return
		}
		m.busy = true
		m.say("downloading the program for TUIC, AnyTLS and Mieru")
		go func() {
			err := m.fetch()
			m.mu.Lock()
			m.busy = false
			if err != nil {
				m.retry = time.Now().Add(3 * time.Minute)
				m.say("TUIC, AnyTLS and Mieru do not work yet, because their program could not be downloaded: " + err.Error())
			}
			m.mu.Unlock()
			if err == nil {
				m.apply(c)
			}
		}()
		return
	}
	if !m.tried && detached() {
		m.tried = true
		m.adopt()
	}
	if m.secret == "" {
		m.secret = randHex(16)
	}
	c = normalize(c)
	c["secret"] = m.secret
	b, _ := json.Marshal(c) // JSON is valid YAML
	if string(b) == m.cur && m.cancel != nil {
		return
	}
	dir := filepath.Join(m.x.dir, "side")
	os.MkdirAll(dir, 0o700)
	f := filepath.Join(dir, "config.yaml")
	if err := os.WriteFile(f, b, 0o600); err != nil {
		m.say(err.Error())
		return
	}
	if m.cancel != nil && reflect.DeepEqual(mieruOf([]byte(m.cur)), mieruOf(b)) {
		p, _ := json.Marshal(M{"payload": string(b)})
		if r, err := m.api("PUT", "/configs", p); err == nil {
			r.Body.Close()
			if r.StatusCode == 204 {
				m.cur = string(b)
				if m.own != nil {
					m.own.Conf = sha(m.cur)
					m.own.save(m.procFile())
				}
				return
			}
		}
	}
	m.stop()
	m.cur = string(b)
	m.start(dir, f)
}

// mieruOf picks out the Mieru connection. After a change to it in place, the program sometimes leaves its port dead, so then it
// is started anew; the other two can change while it runs.
func mieruOf(b []byte) (l []M) {
	var c struct{ Listeners []M }
	json.Unmarshal(b, &c)
	return slices.DeleteFunc(c.Listeners, func(x M) bool { return x["type"] != "mieru" })
}

func (m *sideMgr) api(method, path string, b []byte) (*http.Response, error) {
	q, err := http.NewRequest(method, fmt.Sprintf("http://127.0.0.1:%d%s", sidePort, path), bytes.NewReader(b))
	if err != nil {
		return nil, err
	}
	q.Header.Set("Authorization", "Bearer "+m.secret)
	q.Header.Set("Content-Type", "application/json")
	return (&http.Client{Timeout: 10 * time.Second}).Do(q)
}

func (m *sideMgr) stop() {
	if m.cancel != nil {
		m.cancel()
		<-m.done
		m.cancel, m.cur, m.own = nil, "", nil
	}
}

func (m *sideMgr) procFile() string { return filepath.Join(m.x.dir, "side.json") }

// adopt takes over the program that an earlier process of this one left running, unless there is a newer one to start.
func (m *sideMgr) adopt() {
	p := loadProc(m.procFile())
	if p == nil {
		return
	}
	b, _ := os.ReadFile(filepath.Join(m.x.dir, "side", "config.yaml"))
	c, err := fromJSON(b)
	secret, _ := c["secret"].(string)
	if err != nil || secret == "" || p.Conf != sha(string(b)) || p.Bin != sumFile(m.binary()) {
		p.end()
		return
	}
	m.secret, m.cur = secret, string(b)
	m.watch(p)
}

// watch follows a program that runs on its own, and starts it again when it ends and nobody else does.
func (m *sideMgr) watch(p *proc) {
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
				continue
			}
			m.say("the program for TUIC, AnyTLS and Mieru stopped")
			time.Sleep(1500 * time.Millisecond)
			if !p.again() {
				if q, err := m.launch(); err == nil {
					q.Conf = p.Conf
					*p = *q
				}
			}
			p.save(m.procFile())
			wait = min(2*wait, 30*time.Second)
		}
	}()
}

func (m *sideMgr) launch() (*proc, error) {
	dir := filepath.Join(m.x.dir, "side")
	return launch("traverse-side", "AcclineVPN TUIC, AnyTLS and Mieru", "/dev/null", memEnv(.3), m.binary(), "-d", dir, "-f", filepath.Join(dir, "config.yaml"))
}

func (m *sideMgr) start(dir, f string) {
	if detached() {
		p, err := m.launch()
		if err != nil {
			m.say("the program for TUIC, AnyTLS and Mieru did not start: " + err.Error())
		}
		if p == nil {
			m.cur = ""
			return
		}
		p.Conf = sha(m.cur)
		p.save(m.procFile())
		m.watch(p)
		return
	}
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	m.cancel, m.done = cancel, done
	bin := m.binary()
	go func() {
		defer close(done)
		for wait := time.Second; ; {
			t := time.Now()
			cmd := exec.CommandContext(ctx, bin, "-d", dir, "-f", f)
			cmd.Env = append(os.Environ(), memEnv(.3)...)
			cmd.Cancel = func() error { return cmd.Process.Signal(syscall.SIGTERM) }
			cmd.WaitDelay = 5 * time.Second
			cmd.SysProcAttr = &syscall.SysProcAttr{Pdeathsig: syscall.SIGTERM}
			pr, pw := io.Pipe()
			cmd.Stdout, cmd.Stderr = pw, pw
			go func() {
				for s := bufio.NewScanner(pr); s.Scan(); {
					if x := s.Text(); strings.Contains(x, "level=error") || strings.Contains(x, "level=fatal") || strings.Contains(x, "panic") {
						m.x.log.add("[mihomo] " + x)
					}
				}
				io.Copy(io.Discard, pr)
			}()
			err := cmd.Run()
			pw.Close()
			if ctx.Err() != nil {
				return
			}
			m.say("the program for TUIC, AnyTLS and Mieru stopped: " + fmt.Sprint(err))
			if time.Since(t) > time.Minute {
				wait = time.Second
			}
			select {
			case <-ctx.Done():
				return
			case <-time.After(wait):
			}
			wait = min(2*wait, 30*time.Second)
		}
	}()
}

var sideRule = regexp.MustCompile(`IN-USER,([^)]+)\)\),\d+-(\d+)"`)

// ips lists where the users of these protocols connect from, by the user's key. To Xray they all come from this server itself.
func (m *sideMgr) ips() map[string][]string {
	m.mu.Lock()
	on, cur := m.cancel != nil, m.cur
	m.mu.Unlock()
	if !on {
		return nil
	}
	r, err := m.api("GET", "/connections", nil)
	if err != nil {
		return nil
	}
	defer r.Body.Close()
	var x struct {
		Connections []struct {
			Metadata struct {
				User string `json:"inboundUser"`
				IP   string `json:"sourceIP"`
			} `json:"metadata"`
		} `json:"connections"`
	}
	json.NewDecoder(io.LimitReader(r.Body, 32<<20)).Decode(&x)
	if len(x.Connections) == 0 {
		return nil
	}
	names, out := map[string]string{}, map[string][]string{}
	for _, r := range sideRule.FindAllStringSubmatch(cur, -1) { // a TUIC user goes by a longer name
		names[r[1]] = "u" + r[2]
	}
	for _, k := range x.Connections {
		if u := names[k.Metadata.User]; u != "" && k.Metadata.IP != "" && !slices.Contains(out[u], k.Metadata.IP) {
			out[u] = append(out[u], k.Metadata.IP)
		}
	}
	return out
}

/* ---------- links ---------- */

const ssClassic = "chacha20-ietf-poly1305"

func proxyPass(u *User) string { return hex.EncodeToString(derive32(u.UUID, "traverse-proxy"))[:20] }

// moreLink is the link of the kinds in this file.
func (e Endpoint) moreLink() string {
	u, i := e.User, e.In
	hp, tag := net.JoinHostPort(e.Addr, strconv.Itoa(e.Port)), "#"+url.PathEscape(e.Name)
	name, pass := sideLogin(u)
	switch i.Kind {
	case "ss", "ss-ws", "ss-reality":
		q := url.Values{}
		if i.Kind == "ss-ws" {
			q = url.Values{"type": {"ws"}, "security": {"tls"}, "host": {e.Host}, "path": {i.Path}, "sni": {e.Host}, "fp": {e.FP}, "alpn": {"http/1.1"}}
		} else if i.Kind == "ss-reality" {
			h, _ := splitTarget(i.Target)
			q = url.Values{"type": {"tcp"}, "security": {"reality"}, "pbk": {i.Public}, "sid": {i.ShortID}, "sni": {h}, "fp": {e.FP}}
		}
		if len(q) > 0 {
			hp += "?" + q.Encode()
		}
		return "ss://" + base64.RawURLEncoding.EncodeToString([]byte(ssClassic+":"+vpnPass(u))) + "@" + hp + tag
	case "vmess-tcp":
		b, _ := json.Marshal(M{"v": "2", "ps": e.Name, "add": e.Addr, "port": strconv.Itoa(e.Port), "id": u.UUID, "aid": "0", "scy": "auto", "net": "tcp", "type": "none", "host": "", "path": "", "tls": ""})
		return "vmess://" + base64.StdEncoding.EncodeToString(b)
	case "wireguard":
		k := wgFor(i, u, 0)
		q := url.Values{"publickey": {i.Public}, "address": {k.v4 + "/32," + k.v6 + "/128"}, "mtu": {strconv.Itoa(wgMTU)}}
		if u.app != "" && len(i.doors()) > 1 {
			q["hidden"], q["mask"] = []string{strconv.Itoa(i.UDP[0])}, []string{i.ServerKey}
		}
		return "wireguard://" + url.QueryEscape(k.priv) + "@" + hp + "?" + q.Encode() + tag
	case "tuic":
		return "tuic://" + name + ":" + pass + "@" + hp + "?" + url.Values{"congestion_control": {"bbr"}, "alpn": {"h3"}, "sni": {i.SNI}, "udp_relay_mode": {"native"}, "allow_insecure": {"1"}, "insecure": {"1"}, "pin": {certPin(i.Cert)}}.Encode() + tag
	case "anytls":
		return "anytls://" + pass + "@" + hp + "?" + url.Values{"security": {"tls"}, "sni": {i.SNI}, "fp": {e.FP}, "insecure": {"1"}, "allowInsecure": {"1"}, "hpkp": {certPin(i.Cert)}}.Encode() + tag
	case "mieru":
		return "mierus://" + userKey(u.ID, "") + ":" + pass + "@" + e.Addr + "?" + url.Values{"port": {strconv.Itoa(e.Port)}, "protocol": {"TCP"}, "profile": {e.Name}, "multiplexing": {"MULTIPLEXING_LOW"}}.Encode() + tag
	}
	return ""
}

func (e Endpoint) moreClash(p M) M {
	if e.In.Kind == "ss-reality" || e.In.Kind == "ss-ws" { // no such combination there
		return nil
	}
	u, i := e.User, e.In
	name, pass := sideLogin(u)
	switch p["type"] = i.Kind; i.Kind {
	case "ss":
		p["cipher"], p["password"] = ssClassic, vpnPass(u)
	case "vmess-tcp":
		p["type"], p["uuid"], p["alterId"], p["cipher"], p["network"] = "vmess", u.UUID, 0, "auto", "tcp"
	case "wireguard":
		k := wgFor(i, u, 0)
		p["private-key"], p["public-key"], p["ip"], p["ipv6"], p["mtu"], p["allowed-ips"] = k.priv, i.Public, k.v4, k.v6, wgMTU, []string{"0.0.0.0/0", "::/0"}
	case "tuic":
		p["uuid"], p["password"], p["sni"], p["alpn"], p["congestion-controller"], p["udp-relay-mode"], p["fingerprint"] = name, pass, i.SNI, []string{"h3"}, "bbr", "native", certPin(i.Cert)
	case "anytls":
		p["password"], p["sni"], p["client-fingerprint"], p["fingerprint"] = pass, i.SNI, e.FP, certPin(i.Cert)
	case "mieru":
		p["username"], p["password"], p["transport"] = userKey(u.ID, ""), pass, "TCP"
	}
	return p
}

func (e Endpoint) moreSingBox(p M) M {
	if e.In.Kind == "ss-reality" || e.In.Kind == "ss-ws" {
		return nil
	}
	u, i := e.User, e.In
	name, pass := sideLogin(u)
	switch p["type"] = i.Kind; i.Kind {
	case "ss":
		p["type"], p["method"], p["password"] = "shadowsocks", ssClassic, vpnPass(u)
	case "vmess-tcp":
		p["type"], p["uuid"], p["security"] = "vmess", u.UUID, "auto"
	case "wireguard": // an endpoint of its own kind, not an outbound
		k := wgFor(i, u, 0)
		return M{"type": "wireguard", "tag": e.Name, "mtu": wgMTU, "address": []string{k.v4 + "/32", k.v6 + "/128"}, "private_key": k.priv,
			"peers": []M{{"address": e.Addr, "port": e.Port, "public_key": i.Public, "allowed_ips": []string{"0.0.0.0/0", "::/0"}, "persistent_keepalive_interval": 25}}}
	case "tuic":
		p["uuid"], p["password"], p["congestion_control"] = name, pass, "bbr"
		p["tls"] = M{"enabled": true, "server_name": i.SNI, "alpn": []string{"h3"}, "certificate": pemLines(i.Cert)}
	case "anytls":
		p["password"], p["tls"] = pass, M{"enabled": true, "server_name": i.SNI, "certificate": pemLines(i.Cert), "utls": M{"enabled": true, "fingerprint": e.FP}}
	default:
		return nil
	}
	return p
}
