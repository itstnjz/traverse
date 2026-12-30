package main

import (
	"bufio"
	"context"
	"crypto/subtle"
	"crypto/tls"
	"encoding/base64"
	"encoding/binary"
	"errors"
	"io"
	"io/fs"
	"log"
	"net"
	"net/http"
	"net/http/httputil"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

// The browser extensions' way in: an ordinary HTTPS proxy on a port of its own, with the certificate of the permanent
// link. The panel answers it itself, so adding or ending a plan never restarts anything. Every connection then goes into
// Xray through a local door, one for each location, so that the usual rules apply to it.

const extBase = 30300 // the local doors: this one leads out of this server, the next ones to the other locations

const switchHost = "switch.acclinevpn.invalid" // never resolved: the proxy answers it itself

var extUser = regexp.MustCompile(`^u([0-9]{1,18})-ext(?:\.([0-9]{1,18}))?$`)

type extCount struct{ up, down atomic.Int64 }

type webProxy struct {
	a     *App
	cert  *tls.Certificate // the panel's own, for when the public one does not fit
	mu    sync.Mutex
	srv   *http.Server
	port  int
	doors map[int64]int // location -> the local port that leads there
	open  map[int64]map[io.Closer]bool
	use   map[int64]*extCount
	seen  map[int64]map[string]bool // addresses since the last reading
	ways  map[int]*http.Transport
}

func newWebProxy(a *App, cert *tls.Certificate) *webProxy {
	return &webProxy{a: a, cert: cert, open: map[int64]map[io.Closer]bool{}, use: map[int64]*extCount{}, seen: map[int64]map[string]bool{}, ways: map[int]*http.Transport{}}
}

func (s Settings) extOn() bool { return !s.ExtOff }

// addExt gives Xray the local doors of the extensions' proxy: ways are the doors to other locations that addExits made.
func addExt(c M, ways []vpnExit) map[int64]int {
	doors, inb := map[int64]int{0: extBase}, c["inbounds"].([]M)
	rules, r := c["routing"].(M)["rules"].([]any), []any{}
	in := func(tag string, port int) M {
		return M{"tag": tag, "listen": "127.0.0.1", "port": port, "protocol": "socks", "settings": M{"auth": "noauth", "udp": false},
			"sniffing": M{"enabled": true, "destOverride": []string{"http", "tls"}, "routeOnly": true}}
	}
	inb = append(inb, in("ext", extBase))
	for n, w := range ways {
		tag, port := "ext"+strconv.FormatInt(w.Server, 10), extBase+1+n
		doors[w.Server] = port
		inb = append(inb, in(tag, port))
		r = append(r, M{"type": "field", "inboundTag": []string{tag}, "balancerTag": "to" + strconv.FormatInt(w.Server, 10)})
	}
	c["inbounds"] = inb
	if len(r) > 0 {
		c["routing"].(M)["rules"] = slices.Concat(rules[:1:1], r, rules[1:]) // after the one that keeps private networks closed
	}
	return doors
}

// places are the locations that a plan allows through the extensions, this server first.
func (w *webProxy) places(u *User) (l []*Server) {
	w.mu.Lock()
	doors := w.doors
	w.mu.Unlock()
	allow, ins := allower(w.a.st.Groups()), w.a.st.Inbounds()
	for _, v := range w.a.st.Servers() {
		if _, ok := doors[v.ID]; ok && v.Enabled && !v.Bridge && slices.ContainsFunc(ins, func(i *Inbound) bool { return i.Server == v.ID && i.Enabled && allow(u, i.ID) }) {
			l = append(l, v)
		}
	}
	slices.SortStableFunc(l, func(a, b *Server) int { return int(a.ID - b.ID) })
	return
}

// extPort picks the public port once. It stays, because the extensions remember it.
func (a *App) extPort() int {
	s := a.st.Settings()
	if s.ExtPort > 0 {
		return s.ExtPort
	}
	taken := map[int]bool{s.PanelPort: true, s.EdgePort: true}
	for _, i := range a.st.Inbounds() {
		if i.Server == 0 {
			t, _ := i.ports()
			for _, p := range t {
				taken[p] = true
			}
		}
	}
	var free []int
	for _, p := range []int{2053, 2083, 2087, 2096, 8443, 9443, 4443} {
		if !taken[p] {
			free = append(free, p)
		}
	}
	port := pickPort(false, free...)
	a.st.edit(func(d *Data) error { d.Settings.ExtPort = port; return nil })
	return port
}

// keep starts or stops the proxy, and closes the connections of plans that have ended.
func (w *webProxy) keep() {
	s := w.a.st.Settings()
	want := 0
	if s.extOn() && s.SetupDone && w.a.fixed.ready(s.fixedHost()) {
		want = w.a.extPort()
	}
	w.mu.Lock()
	defer w.mu.Unlock()
	if w.srv != nil && want != w.port {
		w.srv.Close()
		w.srv, w.port = nil, 0
		w.closeLocked(func(int64) bool { return true })
	}
	if w.srv == nil && want > 0 {
		ln, err := net.Listen("tcp", ":"+strconv.Itoa(want))
		if err != nil {
			log.Print("browser extensions: ", err)
			return
		}
		w.srv = &http.Server{Handler: w, ReadHeaderTimeout: 10 * time.Second, IdleTimeout: 2 * time.Minute, ErrorLog: log.New(discard{}, "", 0)}
		w.port = want
		go w.srv.Serve(tls.NewListener(ln, &tls.Config{GetCertificate: w.a.fixed.certFor(w.cert), MinVersion: tls.VersionTLS12, NextProtos: []string{"http/1.1"}}))
		openPorts([]portUse{{Port: want}})
	}
	now, ok := time.Now().Unix(), map[int64]bool{}
	for _, u := range w.a.st.Users() {
		ok[u.ID] = u.CanConnect(now)
	}
	w.closeLocked(func(id int64) bool { return !ok[id] })
}

func (w *webProxy) closeLocked(which func(int64) bool) {
	for id, l := range w.open {
		if which(id) {
			for c := range l {
				c.Close()
			}
		}
	}
}

func (w *webProxy) running() int {
	w.mu.Lock()
	defer w.mu.Unlock()
	return w.port
}

// take reads what passed since the last time, named like Xray's counters so that it is booked like all other traffic.
func (w *webProxy) take() (us map[string]*traffic, ips map[string][]string) {
	us, ips = map[string]*traffic{}, map[string][]string{}
	w.mu.Lock()
	defer w.mu.Unlock()
	for id, c := range w.use {
		if up, down := c.up.Swap(0), c.down.Swap(0); up+down > 0 {
			k := userKey(id, "ext")
			us[k] = &traffic{up, down}
			for ip := range w.seen[id] {
				ips[k] = append(ips[k], ip)
			}
		}
	}
	for id := range w.seen {
		clear(w.seen[id])
		for c := range w.open[id] { // still connected, so still an address in use
			if n, ok := c.(net.Conn); ok {
				w.seen[id][hostOf(n.RemoteAddr().String())] = true
			}
		}
	}
	return
}

func hostOf(a string) string { h, _, _ := net.SplitHostPort(a); return h }

// who checks the name and password. The status is 0 when all is well.
func (w *webProxy) who(r *http.Request) (u *User, door, status int) {
	kind, b64, _ := strings.Cut(r.Header.Get("Proxy-Authorization"), " ")
	raw, err := base64.StdEncoding.DecodeString(b64)
	name, pass, _ := strings.Cut(string(raw), ":")
	m := extUser.FindStringSubmatch(name)
	if !strings.EqualFold(kind, "Basic") || err != nil || m == nil {
		return nil, 0, http.StatusProxyAuthRequired
	}
	id, _ := strconv.ParseInt(m[1], 10, 64)
	at, _ := strconv.ParseInt(m[2], 10, 64)
	x, err := w.a.st.User(id)
	if err != nil || subtle.ConstantTimeCompare([]byte(pass), []byte(proxyPass(x))) != 1 {
		return nil, 0, http.StatusProxyAuthRequired
	}
	if !x.CanConnect(time.Now().Unix()) || !slices.ContainsFunc(w.places(x), func(v *Server) bool { return v.ID == at }) {
		return nil, 0, http.StatusForbidden
	}
	w.mu.Lock()
	door = w.doors[at]
	w.mu.Unlock()
	return x, door, 0
}

// note keeps a connection so that it can be closed, and returns the counter of its user.
func (w *webProxy) note(id int64, c io.Closer, addr string) (*extCount, func(), bool) {
	w.mu.Lock()
	defer w.mu.Unlock()
	if len(w.open[id]) >= 600 {
		return nil, nil, false
	}
	if w.open[id] == nil {
		w.open[id], w.seen[id] = map[io.Closer]bool{}, map[string]bool{}
	}
	if w.use[id] == nil {
		w.use[id] = &extCount{}
	}
	w.open[id][c], w.seen[id][addr] = true, true
	return w.use[id], func() {
		w.mu.Lock()
		delete(w.open[id], c)
		w.mu.Unlock()
	}, true
}

type counted struct {
	io.ReadCloser
	n *atomic.Int64
}

func (c counted) Read(b []byte) (int, error) {
	n, err := c.ReadCloser.Read(b)
	c.n.Add(int64(n))
	return n, err
}

// private is a target that only the server itself may reach.
func private(host string) bool {
	if h := strings.ToLower(strings.TrimSuffix(host, ".")); h == "localhost" || strings.HasSuffix(h, ".localhost") {
		return true
	}
	ip := net.ParseIP(host)
	return ip != nil && (ip.IsPrivate() || ip.IsLoopback() || ip.IsLinkLocalUnicast() || ip.IsUnspecified() || ip.IsMulticast())
}

// socksDial opens a connection through one of Xray's local doors.
func socksDial(ctx context.Context, door int, target string) (net.Conn, error) {
	host, p, err := net.SplitHostPort(target)
	port, err2 := strconv.Atoi(p)
	if err != nil || err2 != nil || port < 1 || port > 65535 || host == "" || len(host) > 255 || private(host) {
		return nil, errors.New("not a place to go")
	}
	c, err := (&net.Dialer{Timeout: 10 * time.Second}).DialContext(ctx, "tcp", "127.0.0.1:"+strconv.Itoa(door))
	if err != nil {
		return nil, err
	}
	c.SetDeadline(time.Now().Add(15 * time.Second))
	q := []byte{5, 1, 0, 5, 1, 0}
	if ip := net.ParseIP(host); ip.To4() != nil {
		q = append(append(q, 1), ip.To4()...)
	} else if ip != nil {
		q = append(append(q, 4), ip...)
	} else {
		q = append(append(q, 3, byte(len(host))), host...)
	}
	q = binary.BigEndian.AppendUint16(q, uint16(port))
	b := make([]byte, 262)
	_, err = c.Write(q[:3])
	if err == nil {
		_, err = io.ReadFull(c, b[:2])
	}
	if err == nil {
		_, err = c.Write(q[3:])
	}
	if err == nil {
		_, err = io.ReadFull(c, b[:5])
	}
	if err == nil && (b[1] != 0 || b[3] != 1 && b[3] != 3 && b[3] != 4) {
		err = errors.New("refused")
	}
	if err == nil {
		rest := map[byte]int{1: 4 + 2 - 1, 3: int(b[4]) + 2, 4: 16 + 2 - 1}[b[3]]
		_, err = io.ReadFull(c, b[:rest])
	}
	if err != nil {
		c.Close()
		return nil, err
	}
	c.SetDeadline(time.Time{})
	return c, nil
}

func (w *webProxy) way(door int) *http.Transport {
	w.mu.Lock()
	defer w.mu.Unlock()
	if w.ways[door] == nil {
		w.ways[door] = &http.Transport{Proxy: nil, DisableCompression: true, IdleConnTimeout: 30 * time.Second, ResponseHeaderTimeout: time.Minute,
			DialContext: func(ctx context.Context, _, addr string) (net.Conn, error) { return socksDial(ctx, door, addr) }}
	}
	return w.ways[door]
}

func (w *webProxy) ServeHTTP(rw http.ResponseWriter, r *http.Request) {
	asked := r.Method == http.MethodConnect || r.URL.Scheme == "http" && r.URL.Host != ""
	if !asked { // a visitor or a scanner
		notFound(rw)
		return
	}
	u, door, status := w.who(r)
	// An extension that changes location asks here with the new name. A browser keeps sending the old one until it is
	// refused, so it is refused, and it asks the extension again.
	if status == 0 && r.URL.Hostname() == switchHost {
		kind := r.Header.Get("Proxy-Authorization")
		raw, _ := base64.StdEncoding.DecodeString(kind[strings.IndexByte(kind, ' ')+1:])
		if name, _, _ := strings.Cut(string(raw), ":"); r.URL.Path != "/"+name {
			status = http.StatusProxyAuthRequired
		} else {
			rw.WriteHeader(http.StatusNoContent)
			return
		}
	}
	if status != 0 {
		if status == http.StatusProxyAuthRequired {
			rw.Header().Set("Proxy-Authenticate", `Basic realm="AcclineVPN"`)
		}
		rw.WriteHeader(status)
		return
	}
	addr := hostOf(r.RemoteAddr)
	if r.Method != http.MethodConnect {
		ctx, stop := context.WithCancel(r.Context())
		defer stop()
		n, done, ok := w.note(u.ID, &closer{stop}, addr)
		if !ok {
			rw.WriteHeader(http.StatusTooManyRequests)
			return
		}
		defer done()
		q := r.WithContext(ctx)
		if q.Body != nil {
			q.Body = counted{q.Body, &n.up}
		}
		(&httputil.ReverseProxy{Transport: w.way(door), ErrorLog: log.New(discard{}, "", 0),
			Rewrite: func(p *httputil.ProxyRequest) { p.Out.Header.Del("Proxy-Authorization") },
			ModifyResponse: func(a *http.Response) error {
				if a.StatusCode != http.StatusSwitchingProtocols {
					a.Body = counted{a.Body, &n.down}
				}
				return nil
			}}).ServeHTTP(rw, q)
		return
	}
	far, err := socksDial(r.Context(), door, r.Host)
	if err != nil {
		rw.WriteHeader(http.StatusBadGateway)
		return
	}
	defer far.Close()
	h, ok := rw.(http.Hijacker)
	if !ok {
		return
	}
	near, buf, err := h.Hijack()
	if err != nil {
		return
	}
	defer near.Close()
	near.SetDeadline(time.Time{})
	n, done, ok := w.note(u.ID, near, addr)
	if !ok {
		io.WriteString(near, "HTTP/1.1 429 Too Many Requests\r\n\r\n")
		return
	}
	defer done()
	if _, err := io.WriteString(near, "HTTP/1.1 200 Connection established\r\n\r\n"); err != nil {
		return
	}
	pipe(near, buf.Reader, far, n)
}

// pipe carries bytes both ways until either side ends.
func pipe(near net.Conn, early *bufio.Reader, far net.Conn, n *extCount) {
	over := make(chan struct{})
	go func() {
		io.Copy(far, counted{io.NopCloser(early), &n.up})
		if t, ok := far.(*net.TCPConn); ok {
			t.CloseWrite()
		}
		far.SetReadDeadline(time.Now().Add(30 * time.Second)) // what the other side still has to say
		close(over)
	}()
	io.Copy(near, counted{far, &n.down})
	near.Close()
	far.Close()
	<-over
}

type closer struct{ stop context.CancelFunc } // used by address, so that it can be a key

func (c *closer) Close() error { c.stop(); return nil }

// serveExt tells a browser extension how to connect. Whoever has the subscription link may know all of it.
func (a *App) serveExt(rw http.ResponseWriter, u *User) {
	s := a.st.Settings()
	rw.Header().Set("Cache-Control", "no-store")
	rw.Header().Set("Access-Control-Allow-Origin", "*")
	out := M{"v": 1, "brand": s.ServerName, "name": u.Name, "status": u.Status, "used": u.Used, "quota": u.Quota, "expires": u.ExpiresAt, "days": u.StartDays, "ready": false}
	if a.web != nil && a.web.running() > 0 {
		out["link"] = a.fixedURL(u) // where to ask next time: it stays when the tunnel's address changes
		out["ready"], out["host"], out["port"] = true, strings.Trim(normHost(s.fixedHost()), "[]"), a.web.running()
		l := []M{}
		if u.CanConnect(time.Now().Unix()) {
			out["pass"] = proxyPass(u)
			for _, v := range a.web.places(u) {
				name := userKey(u.ID, "ext")
				if v.ID != 0 {
					name += "." + strconv.FormatInt(v.ID, 10)
				}
				l = append(l, M{"user": name, "cc": strings.ToUpper(v.Country), "city": v.City, "name": v.Name})
			}
		}
		out["servers"] = l
	}
	reply(rw, 200, out)
}

const signedExt = "web/dist/ext/acclinevpn.xpi"

var edgeStore, chromeStore, firefoxStore = regexp.MustCompile(`^https://microsoftedge\.microsoft\.com/addons/[\w./%?=&-]+$`), regexp.MustCompile(`^https://(chromewebstore\.google\.com|chrome\.google\.com/webstore)/[\w./%?=&-]+$`), regexp.MustCompile(`^https://addons\.mozilla\.org/(?:[\w-]+/)?(?:firefox|android)/addon/([\w%.@-]+)/?(?:\?.*)?$`)

// extStores tells the customer's page where browsers install the extension from by themselves. A browser takes it from
// nowhere else: Chrome only from its store, Firefox only when Mozilla has signed it.
func (a *App) extStores() M {
	s, m := a.st.Settings(), M{}
	if chromeStore.MatchString(s.ExtChrome) {
		m["chrome"] = s.ExtChrome
	}
	if edgeStore.MatchString(s.ExtEdge) {
		m["edge"] = s.ExtEdge
	}
	if x := firefoxStore.FindStringSubmatch(s.ExtFirefox); x != nil {
		m["firefox"] = "https://addons.mozilla.org/firefox/downloads/latest/" + x[1] + "/latest.xpi" // asks to install it, without the page in between
	} else if _, err := fs.Stat(distFS, signedExt); err == nil {
		m["firefox"] = "acclinevpn.xpi" // next to this page
	}
	return m
}
