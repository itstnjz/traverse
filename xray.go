package main

import (
	"bufio"
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"maps"
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"
)

type M = map[string]any

const ssMethod = "2022-blake3-aes-128-gcm"
const vision = "xtls-rprx-vision"

func ssUserKey(uuid string) string {
	h := sha256.Sum256([]byte("kariz-ss:" + uuid))
	return base64.StdEncoding.EncodeToString(h[:16])
}

func clientFor(i *Inbound, u *User) M {
	switch i.Kind {
	case "proxy":
		return M{"user": userKey(u.ID, ""), "pass": proxyPass(u)}
	case "ss", "ss-ws", "ss-reality":
		return M{"email": userKey(u.ID, ""), "level": 0, "method": ssClassic, "password": vpnPass(u)}
	}
	c := M{"email": "u" + strconv.FormatInt(u.ID, 10), "level": 0}
	switch i.Info().Proto {
	case "trojan":
		c["password"] = u.UUID
	case "shadowsocks":
		c["password"] = ssUserKey(u.UUID)
	case "hysteria":
		c["auth"] = u.UUID
	default:
		c["id"] = u.UUID
		if i.Kind == "reality" || i.Kind == "reality-enc" {
			c["flow"] = vision
		}
	}
	return c
}

func pemLines(s string) []string { return strings.Split(strings.TrimSpace(s), "\n") }

func splitTarget(t string) (host, dest string) {
	host, port, ok := strings.Cut(t, ":")
	if !ok {
		port = "443"
	}
	return host, host + ":" + port
}

func buildInbound(i *Inbound, clients []M) M {
	k := i.Info()
	stream := M{"network": k.Net, "security": "none"}
	settings := M{"clients": clients}
	switch i.Kind {
	case "wireguard":
		settings = M{"secretKey": i.Private, "address": []string{"10.79.255.1", "fd7a:76::1"}, "mtu": wgMTU, "peers": clients}
		if i.sub != "" {
			stream["finalmask"] = M{"udp": []M{{"type": "salamander", "settings": M{"password": i.ServerKey}}}}
		}
	case "proxy":
		settings = M{"auth": "password", "accounts": clients, "udp": false}
	}
	switch k.Proto {
	case "vless":
		settings["decryption"] = "none"
		if i.Kind == "reality-enc" {
			settings["decryption"] = "mlkem768x25519plus.native.600s." + i.ServerKey
		}
	case "hysteria":
		settings["version"] = 2
		stream["security"] = "tls"
		stream["tlsSettings"] = M{"alpn": []string{"h3"}, "certificates": []M{{"certificate": pemLines(i.Cert), "key": pemLines(i.CertKey)}}}
		stream["hysteriaSettings"] = M{"version": 2}
		stream["finalmask"] = M{"udp": []M{{"type": "salamander", "settings": M{"password": i.ServerKey}}}, "quicParams": M{"congestion": "bbr", "bbrProfile": "aggressive"}}
	case "shadowsocks":
		settings["network"] = "tcp,udp"
		if i.Kind == "ss2022" {
			settings["method"], settings["password"] = ssMethod, i.ServerKey
		}
	}
	switch k.Net {
	case "grpc":
		stream["grpcSettings"] = M{"serviceName": strings.TrimPrefix(i.Path, "/")}
	case "ws":
		stream["wsSettings"] = M{"path": i.Path}
	case "httpupgrade":
		stream["httpupgradeSettings"] = M{"path": i.Path}
	case "xhttp":
		stream["xhttpSettings"] = M{"path": i.Path, "mode": "auto"}
	}
	if k.Reality {
		host, dest := splitTarget(i.Target)
		stream["security"] = "reality"
		stream["realitySettings"] = M{"target": dest, "xver": 0, "serverNames": []string{host}, "privateKey": i.Private, "shortIds": []string{i.ShortID}}
	}
	listen, port := "0.0.0.0", i.Port
	if tcp, _ := i.uses(); tcp && !k.Tunnel && !i.side() {
		stream["sockopt"] = M{"tcpFastOpen": true, "tcpKeepAliveIdle": 60, "tcpKeepAliveInterval": 15, "tcpUserTimeout": 30000}
	}
	if k.Tunnel {
		listen, port = "127.0.0.1", i.LocalPort()
		stream["sockopt"] = M{"trustedXForwardedFor": []string{"CF-Connecting-IP"}}
	}
	if i.side() {
		listen, port = "127.0.0.1", i.LocalPort()
	}
	return M{"tag": i.Tag(), "listen": listen, "port": port, "protocol": k.Proto, "settings": settings, "streamSettings": stream,
		"sniffing": M{"enabled": true, "destOverride": []string{"http", "tls", "quic"}, "routeOnly": true}}
}

var privateNets = []string{"0.0.0.0/8", "10.0.0.0/8", "100.64.0.0/10", "127.0.0.0/8", "169.254.0.0/16", "172.16.0.0/12", "192.168.0.0/16", "::1/128", "fc00::/7", "fe80::/10"}

// buildConfig turns the database into an Xray configuration.
func buildConfig(s Settings, ins []*Inbound, users []*User, allow allowFunc, relays []int64, apiPort int, now int64) (M, error) {
	inb := []M{}
	for _, i := range ins {
		if !i.Enabled || i.system() {
			continue
		}
		for _, d := range i.doors() {
			cl := []M{}
			for _, u := range users {
				if u.CanConnect(now) && allow(u, i.ID) {
					cl = append(cl, clientsFor(d, u)...)
				}
			}
			if i.relays() {
				for _, b := range relays { // bridges and entry servers sign in like users, under a name that is never billed
					c := clientFor(d, &User{UUID: relayID(i, b)})
					c["email"] = fmt.Sprintf("bridge%d", b)
					cl = append(cl, c)
				}
			}
			// These could fall back to one shared key when they have no users, so they stay closed.
			if slices.Contains([]string{"ss2022", "hysteria2", "ss", "ss-ws", "ss-reality", "proxy"}, d.Kind) && len(cl) == 0 {
				continue
			}
			in := buildInbound(d, cl)
			if t, u := i.ports(); i.Kind == "flux" && !d.Info().Tunnel {
				l := t
				if d.Kind == "hysteria2" {
					l = u
				}
				if len(l) == 0 {
					continue
				}
				in["port"] = portList(l)
			}
			if d.Kind == "wireguard" && d.sub != "" {
				in["port"] = strconv.Itoa(d.Port) // as a list, so Xray also starts when another program holds this one
			}
			inb = append(inb, in)
		}
	}
	// Many servers have an IPv6 address that does not really work, which leaves some sites hanging. IPv4 goes first.
	outs := []any{M{"tag": "direct", "protocol": "freedom", "settings": M{"domainStrategy": "UseIPv4v6"}}, M{"tag": "block", "protocol": "blackhole", "settings": M{}}}
	rules := []any{M{"type": "field", "ip": privateNets, "outboundTag": "block"}}
	if s.BlockTorrent {
		rules = append(rules, M{"type": "field", "protocol": []string{"bittorrent"}, "outboundTag": "block"})
	}
	if s.BlockAds {
		rules = append(rules, M{"type": "field", "domain": []string{"geosite:category-ads-all"}, "outboundTag": "block"})
	}
	for _, c := range s.BlockCountries {
		rules = append(rules, M{"type": "field", "ip": []string{"geoip:" + c}, "outboundTag": "block"})
	}
	for _, e := range []struct {
		raw json.RawMessage
		to  *[]any
		n   string
	}{{s.ExtraOutbounds, &outs, "extra outbounds"}, {s.ExtraRules, &rules, "extra routing rules"}} {
		var x []any
		if len(e.raw) > 0 {
			if err := json.Unmarshal(e.raw, &x); err != nil {
				return nil, fmt.Errorf("%s must be a JSON list: %w", e.n, err)
			}
		}
		*e.to = append(*e.to, x...)
	}
	return M{
		"log":   M{"loglevel": "warning", "access": "none"},
		"stats": M{},
		"api":   M{"tag": "api", "listen": fmt.Sprintf("127.0.0.1:%d", apiPort), "services": []string{"HandlerService", "StatsService"}},
		"policy": M{"levels": M{"0": M{"statsUserUplink": true, "statsUserDownlink": true, "statsUserOnline": true}},
			"system": M{"statsInboundUplink": true, "statsInboundDownlink": true}},
		"dns":       M{"servers": s.DNS, "enableParallelQuery": true, "serveStale": true},
		"inbounds":  inb,
		"outbounds": outs,
		"routing":   M{"domainStrategy": "IPIfNonMatch", "rules": rules},
	}, nil
}

type ring struct {
	mu sync.Mutex
	l  []string
}

func (r *ring) add(s string) {
	if os.Getenv("TRAVERSE_SAY") != "" { // for tests
		fmt.Fprintln(os.Stderr, time.Now().Format("05.000"), s)
	}
	r.mu.Lock()
	r.l = append(r.l, s)
	if len(r.l) > 500 {
		r.l = append([]string(nil), r.l[len(r.l)-400:]...)
	}
	r.mu.Unlock()
}
func (r *ring) all() []string { r.mu.Lock(); defer r.mu.Unlock(); return append([]string{}, r.l...) }

// Xray supervises the core process and applies configuration changes.
type Xray struct {
	bin, dir string
	apiPort  int
	log      ring
	onCrash  func()

	mu      sync.Mutex // serializes Apply
	pmu     sync.Mutex
	current M
	cancel  context.CancelFunc
	done    chan struct{}
	started time.Time
	running bool
	version string
	core    *proc // when it runs on its own: the one in charge
	told    time.Time
	refused int    // how often in a row a new one could not start
	refuse  string // for which configuration
	again   time.Time
	leaving map[int]*proc // by slot: those before it, while they still have connections
	tried   bool          // looked for one that was left running
	omu     sync.Mutex
	late    [2]map[string]*traffic // what that one moved: users, connections
	vpn     *vpnMgr
	side    *sideMgr
	tor     *torMgr
	opened  []portUse
	sites   siteWatch
}

func (x *Xray) vpnMgr() *vpnMgr {
	if x.vpn == nil {
		x.vpn = &vpnMgr{dir: x.dir, log: x.log.add}
	}
	return x.vpn
}

func (x *Xray) Running() (bool, time.Time) {
	x.pmu.Lock()
	defer x.pmu.Unlock()
	return x.running, x.started
}

func (x *Xray) run(args ...string) (string, error) {
	ctx, c := context.WithTimeout(context.Background(), 20*time.Second)
	defer c()
	cmd := exec.CommandContext(ctx, x.bin, args...)
	var so, se bytes.Buffer
	cmd.Stdout, cmd.Stderr = &so, &se
	err := cmd.Run()
	if err != nil {
		m := strings.TrimSpace(so.String() + "\n" + se.String())
		if m == "" {
			m = err.Error()
		}
		return so.String(), errors.New(m)
	}
	return so.String(), nil
}

func (x *Xray) Version() string {
	x.pmu.Lock()
	v := x.version
	x.pmu.Unlock()
	if v != "" {
		return v
	}
	o, err := x.run("version")
	if f := strings.Fields(o); err == nil && len(f) > 1 {
		v = f[1]
		x.pmu.Lock()
		x.version = v
		x.pmu.Unlock()
	}
	return v
}

func fromJSON(b []byte) (m M, err error) { return m, json.Unmarshal(b, &m) }
func normalize(m M) M {
	b, _ := json.Marshal(m)
	var o M
	json.Unmarshal(b, &o)
	return o
}

// usersKey is where a connection's settings list its users.
func usersKey(in M) string {
	switch in["protocol"] {
	case "wireguard":
		return "peers"
	case "mixed":
		return "accounts"
	}
	return "clients"
}

// splitClients separates the client lists from the rest, so user edits can be applied without a restart.
func splitClients(cfg M) (M, map[string][]M, map[string]M) {
	c := normalize(cfg)
	cl, ib := map[string][]M{}, map[string]M{}
	list, _ := c["inbounds"].([]any)
	for _, v := range list {
		in := v.(M)
		tag := in["tag"].(string)
		st := in["settings"].(M)
		cl[tag] = []M{}
		k := usersKey(in)
		if a, ok := st[k].([]any); ok {
			for _, e := range a {
				cl[tag] = append(cl[tag], e.(M))
			}
		}
		delete(st, k)
		ib[tag] = in
	}
	return c, cl, ib
}

func diffClients(old, new []M) (del []string, add []M) {
	o := map[string]M{}
	for _, c := range old {
		o[c["email"].(string)] = c
	}
	for _, c := range new {
		e := c["email"].(string)
		if p, ok := o[e]; !ok {
			add = append(add, c)
		} else if !reflect.DeepEqual(p, c) {
			del = append(del, e)
			add = append(add, c)
		}
		delete(o, e)
	}
	for e := range o {
		del = append(del, e)
	}
	return
}

var countRe = regexp.MustCompile(`(?:Added|Removed) (\d+) user`)

func countOK(out string, want int) bool {
	m := countRe.FindStringSubmatch(out)
	return m != nil && m[1] == strconv.Itoa(want)
}

// Apply makes cfg live. A bad config is rejected before the running core is touched.
func (x *Xray) Apply(cfg M) error {
	x.mu.Lock()
	defer x.mu.Unlock()
	if l := publicPorts(cfg); !reflect.DeepEqual(l, x.opened) {
		x.opened = l
		openPorts(l)
	}
	if _, ok := cfg["_vpn"]; ok || x.vpn != nil {
		x.vpnMgr().apply(vpnOf(cfg))
		cfg = maps.Clone(cfg)
		delete(cfg, "_vpn")
	}
	if c, ok := cfg["_side"].(M); ok || x.side != nil {
		if x.side == nil {
			x.side = &sideMgr{x: x}
		}
		cfg = maps.Clone(cfg)
		delete(cfg, "_side")
		defer x.side.apply(c) // after Xray, which holds the doors it leads to
	}
	if l, ok := cfg["_own"].([]any); ok {
		cfg = maps.Clone(cfg)
		delete(cfg, "_own")
		own := map[string]bool{}
		for _, v := range l {
			own[fmt.Sprint(v)] = true
		}
		x.sites.mu.Lock()
		x.sites.own = own
		x.sites.mu.Unlock()
	}
	if _, ok := cfg["_tor"]; ok {
		cfg = maps.Clone(cfg)
		delete(cfg, "_tor")
		defer x.applyTor(true)
	} else {
		defer x.applyTor(false)
	}
	n := normalize(cfg)
	path := filepath.Join(x.dir, "xray.json")
	if !x.tried && detached() {
		x.tried = true
		x.current = x.adopt()
		if x.side == nil { // switched off meanwhile
			if p := loadProc(filepath.Join(x.dir, "side.json")); p != nil {
				p.end()
			}
		}
	}
	if x.current != nil && reflect.DeepEqual(n, x.current) {
		return nil
	}
	if on, _ := x.Running(); on && x.current != nil {
		os_, oc, _ := splitClients(x.current)
		ns, nc, ni := splitClients(n)
		if reflect.DeepEqual(os_, ns) && x.live(oc, nc, ni) {
			x.current = n
			err := writeJSON(path, n)
			x.keepConf()
			return err
		}
	}
	next := filepath.Join(x.dir, "xray.next.json")
	if err := writeJSON(next, n); err != nil {
		return err
	}
	b, _ := os.ReadFile(next)
	want := sha(string(b))
	if x.refuse == want && time.Now().Before(x.again) {
		return errKept
	} else if x.refuse != want {
		x.refuse, x.refused = "", 0
	}
	if _, err := x.run("run", "-test", "-c", next); err != nil {
		// After an update or restart nothing runs yet: keep users online with the last configuration that worked.
		if _, e := os.Stat(path); e == nil && x.cancel == nil && x.core == nil {
			x.restart(path)
		}
		return fmt.Errorf("Xray rejected the configuration: %s", lastLine(err.Error()))
	}
	if x.core.alive() {
		if b, err := os.ReadFile(path); err == nil && x.core.Conf == sha(string(b)) {
			os.WriteFile(x.goodFile(), b, 0o600)
		}
	}
	if err := os.Rename(next, path); err != nil {
		return err
	}
	if err := x.restart(path); err != nil {
		if b, e := os.ReadFile(x.goodFile()); e == nil {
			os.WriteFile(path, b, 0o600)
		}
		x.refuse, x.again = want, time.Now().Add(time.Minute)
		return err
	}
	x.current = n
	return nil
}

type portUse struct {
	Port  int
	UDP   bool
	Spare bool // one of several doors, so Xray can start without it
}

// publicPorts lists what a configuration opens to the internet.
func publicPorts(c M) []portUse {
	out := []portUse{}
	if c == nil {
		return out
	}
	out = append(out, vpnOf(c).ports()...)
	if s, ok := c["_side"].(M); ok {
		l, _ := normalize(s)["listeners"].([]any)
		for _, v := range l {
			out = append(out, portUse{int(toInt(v.(M)["port"])), v.(M)["type"] == "tuic", false})
		}
	}
	l, _ := normalize(c)["inbounds"].([]any)
	for _, v := range l {
		m, ok := v.(M)
		if !ok || m["listen"] != "0.0.0.0" {
			continue
		}
		list, many := m["port"].(string)
		if !many {
			list = strconv.FormatInt(toInt(m["port"]), 10)
		}
		for _, s := range strings.Split(list, ",") {
			p := int(toInt(s))
			if m["protocol"] != "hysteria" && m["protocol"] != "wireguard" {
				out = append(out, portUse{p, false, many})
			}
			if m["protocol"] == "hysteria" || m["protocol"] == "wireguard" || m["protocol"] == "shadowsocks" {
				out = append(out, portUse{p, true, many})
			}
		}
	}
	return out
}

// openPorts allows the connections' ports in ufw when that firewall is in use.
func openPorts(l []portUse) {
	if !hasSystemd() {
		return
	}
	if o, err := exec.Command("ufw", "status").Output(); err != nil || !strings.HasPrefix(string(o), "Status: active") {
		return
	}
	for _, p := range l {
		n := "tcp"
		if p.UDP {
			n = "udp"
		}
		exec.Command("ufw", "allow", fmt.Sprintf("%d/%s", p.Port, n)).Run()
	}
}

func lastLine(s string) string { l := strings.Split(strings.TrimSpace(s), "\n"); return l[len(l)-1] }

func (x *Xray) server() string { return fmt.Sprintf("--server=127.0.0.1:%d", x.port()) }

func (x *Xray) live(old, new map[string][]M, ins map[string]M) bool {
	for tag, nc := range new {
		switch ins[tag]["protocol"] {
		case "wireguard":
			if !x.livePeers(tag, old[tag], nc) {
				return false
			}
			continue
		case "mixed":
			if !reflect.DeepEqual(old[tag], nc) {
				in := normalize(ins[tag])
				in["settings"].(M)["accounts"] = nc
				if !x.swapInbound(in) {
					return false
				}
			}
			continue
		}
		del, add := diffClients(old[tag], nc)
		if len(del) > 0 {
			o, err := x.run(append([]string{"api", "rmu", x.server(), "-tag=" + tag}, del...)...)
			if err != nil || !countOK(o, len(del)) {
				return false
			}
		}
		if len(add) > 0 {
			in := normalize(ins[tag])
			in["settings"].(M)["clients"] = add
			f := filepath.Join(x.dir, "xray.add.json")
			if writeJSON(f, M{"inbounds": []M{in}}) != nil {
				return false
			}
			o, err := x.run("api", "adu", x.server(), f)
			os.Remove(f)
			if err != nil || !countOK(o, len(add)) {
				return false
			}
		}
	}
	return true
}

func writeJSON(p string, v any) error {
	b, err := json.MarshalIndent(v, "", " ")
	if err != nil {
		return err
	}
	return os.WriteFile(p, b, 0o600)
}

// Leave ends this process's part. Programs that run on their own go on without it, and the next process takes them over.
func (x *Xray) Leave() {
	if !detached() {
		x.Stop()
	}
}

// Stop ends both programs and waits for them.
func (x *Xray) Stop() {
	x.applyTor(false)
	if x.side != nil {
		x.side.mu.Lock()
		x.side.stop()
		x.side.mu.Unlock()
	}
	x.stopCore()
}
func (x *Xray) stopCore() {
	x.pmu.Lock()
	p := x.core
	x.core, x.running = nil, false
	x.pmu.Unlock()
	if p != nil {
		p.end()
	}
	for _, o := range x.leaving {
		x.finish(o)
	}
	if x.cancel != nil {
		x.cancel()
		<-x.done
		x.cancel = nil
	}
}
func (x *Xray) Restart() {
	x.mu.Lock()
	defer x.mu.Unlock()
	x.restart(filepath.Join(x.dir, "xray.json"))
}

func (x *Xray) restart(path string) error {
	if detached() {
		return x.handover(path)
	}
	x.stopCore()
	path = fitFile(path)
	ctx, cancel := context.WithCancel(context.Background())
	x.cancel, x.done = cancel, make(chan struct{})
	go func(done chan struct{}) {
		defer close(done)
		wait := time.Second
		for ctx.Err() == nil {
			t := time.Now()
			err := x.once(ctx, path)
			x.pmu.Lock()
			x.running = false
			x.pmu.Unlock()
			if ctx.Err() != nil {
				return
			}
			x.log.add(time.Now().Format("2006/01/02 15:04:05") + " [AcclineVPN] Xray stopped: " + fmt.Sprint(err))
			if x.onCrash != nil && wait == time.Second {
				go x.onCrash()
			}
			if time.Since(t) > time.Minute {
				wait = time.Second
			}
			select {
			case <-ctx.Done():
				return
			case <-time.After(wait):
			}
			if wait < 30*time.Second {
				wait *= 2
			}
		}
	}(x.done)
	return nil
}

func (x *Xray) once(ctx context.Context, path string) error {
	cmd := exec.CommandContext(ctx, x.bin, "run", "-c", path)
	cmd.Env = append(append(os.Environ(), "XRAY_LOCATION_ASSET="+filepath.Dir(x.bin)), memEnv(.65)...)
	cmd.Cancel = func() error { return cmd.Process.Signal(syscall.SIGTERM) }
	cmd.WaitDelay = 5 * time.Second
	cmd.SysProcAttr = &syscall.SysProcAttr{Pdeathsig: syscall.SIGTERM}
	pr, pw := io.Pipe()
	cmd.Stdout, cmd.Stderr = pw, pw
	go func() {
		sc := bufio.NewScanner(pr)
		sc.Buffer(nil, 1<<20)
		for sc.Scan() {
			if l := sc.Text(); !x.sites.line(l) {
				x.log.add(l)
			}
		}
		io.Copy(io.Discard, pr)
	}()
	defer pw.Close()
	if err := cmd.Start(); err != nil {
		return err
	}
	x.pmu.Lock()
	x.running, x.started = true, time.Now()
	x.pmu.Unlock()
	return cmd.Wait()
}

type traffic struct {
	Up   int64 `json:"up"`
	Down int64 `json:"down"`
}

func toInt(v any) int64 {
	switch n := v.(type) {
	case float64:
		return int64(n)
	case string:
		i, _ := strconv.ParseInt(n, 10, 64)
		return i
	}
	return 0
}

// parseStats reads `xray api statsquery` output; values may be numbers or strings depending on the version.
func parseStats(out string) (users, inb map[string]*traffic) {
	users, inb = map[string]*traffic{}, map[string]*traffic{}
	var r struct {
		Stat []struct {
			Name  string `json:"name"`
			Value any    `json:"value"`
		} `json:"stat"`
	}
	json.Unmarshal([]byte(out), &r)
	for _, s := range r.Stat {
		book(users, inb, s.Name, toInt(s.Value))
	}
	return
}

func (x *Xray) Stats() (users, inb map[string]*traffic, err error) {
	if users, inb, err = x.counters(); err != nil {
		o, err := x.run("api", "statsquery", x.server(), "-reset")
		if err != nil {
			return nil, nil, err
		}
		users, inb = parseStats(o)
	}
	x.addLate(users, inb)
	if x.vpn != nil {
		x.vpn.stats(users, inb)
	}
	return users, inb, nil
}

// parseIPs accepts the ip list as a map or as a list of objects.
func parseIPs(out string) []string {
	var r struct {
		IPs any `json:"ips"`
	}
	json.Unmarshal([]byte(out), &r)
	l := []string{}
	switch v := r.IPs.(type) {
	case M:
		for ip := range v {
			l = append(l, ip)
		}
	case []any:
		for _, e := range v {
			if m, ok := e.(M); ok {
				if ip, ok := m["ip"].(string); ok {
					l = append(l, ip)
				}
			} else if ip, ok := e.(string); ok {
				l = append(l, ip)
			}
		}
	}
	return l
}

// IPs lists where the given users connect from.
func (x *Xray) IPs(emails []string) map[string][]string {
	out := map[string][]string{}
	if len(emails) == 0 {
		return out
	}
	all, err := x.online()
	var side map[string][]string
	if x.side != nil {
		side = x.side.ips()
	}
	for _, e := range emails {
		l := all[e]
		if err != nil {
			o, err := x.run("api", "statsonlineiplist", x.server(), "-email", e)
			if err != nil {
				continue
			}
			l = parseIPs(o)
		}
		if x.side != nil {
			l = append(slices.DeleteFunc(l, func(s string) bool { return s == "127.0.0.1" }), side[e]...)
		}
		out[e] = l
	}
	return out
}
