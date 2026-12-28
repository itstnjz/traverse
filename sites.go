package main

import (
	"encoding/binary"
	"encoding/json"
	"fmt"
	"maps"
	"net/http"
	"net/netip"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"
)

// Which sites take the traffic. Xray says in its log which name each of its connections leads to, and the Linux kernel tells
// how many bytes a TCP connection moved, at the latest when it ends. Joined by the connection's own two addresses, that gives
// real numbers per site without touching the traffic. Only names, amounts and days are kept, never pages, times or addresses.
//
// The setting has three values: "" counts all users together, and then Xray does not even say who a connection belongs to;
// "users" counts for each user, which the users are told on their page and in the app; "off" counts nothing.

const siteDays = 30 // how long it is kept

// siteUse is what one site took: bytes up, bytes down, connections.
type siteUse [3]int64

// siteMap is a reading: the key of a user ("" when it is not known), the site, what it took.
type siteMap map[string]map[string]siteUse

func (m siteMap) add(who, site string, n siteUse) {
	if m[who] == nil {
		m[who] = map[string]siteUse{}
	}
	x := m[who][site]
	for i := range n {
		x[i] += n[i]
	}
	m[who][site] = x
}
func (m siteMap) join(o siteMap) {
	for w, l := range o {
		for s, n := range l {
			m.add(w, s, n)
		}
	}
}

// twoPart are the endings under which names are given out one level deeper, such as co.uk and com.tr.
var twoPart = []string{"co", "com", "net", "org", "ac", "gov", "edu", "or", "ne", "go", "gob", "mil", "sch", "in", "web"}

var telegramNets = func() (l []netip.Prefix) {
	for _, s := range []string{"149.154.160.0/20", "91.108.0.0/16", "95.161.64.0/20", "185.76.151.0/24", "2001:67c:4e8::/48", "2001:b28:f23c::/46"} {
		l = append(l, netip.MustParsePrefix(s))
	}
	return
}()

// siteOf shortens a name to the site it belongs to: rr3.sn-4g5e6.googlevideo.com is googlevideo.com. Addresses without a name
// are one entry, "ip", except those of Telegram, which is used that way.
func siteOf(host string) string {
	host = strings.Trim(strings.ToLower(host), "[]. ")
	if ip, err := netip.ParseAddr(host); err == nil {
		for _, p := range telegramNets {
			if p.Contains(ip.Unmap()) {
				return "telegram.org"
			}
		}
		return "ip"
	}
	l := strings.Split(host, ".")
	if len(host) > 253 || len(l) < 2 || strings.ContainsAny(host, " /\\\"<>") {
		return "ip"
	}
	n := 2
	if len(l) > 2 && len(l[len(l)-1]) == 2 && slices.Contains(twoPart, l[len(l)-2]) {
		n = 3
	}
	return strings.Join(l[len(l)-n:], ".")
}

type sockKey struct{ here, there netip.AddrPort }

type siteConn struct {
	who, site string
	at        time.Time // when it was dialed
	known     bool      // who is settled
	up, down  int64
	bookUp    int64 // of these, already counted
	bookDown  int64
	miss      int
}
type siteEnd struct {
	up, down int64
	at       time.Time
}
type siteDial struct {
	lane string
	at   time.Time
}
type siteName struct {
	v  string
	at time.Time
}

// siteWatch joins the two sources.
// doubleHost stands in the statistics for the way on to the second server of a Double VPN.
const doubleHost = "double.accline"

type siteWatch struct {
	mu    sync.Mutex
	names map[string]siteName    // session in the log: the name found in its first bytes
	dials map[string]siteDial    // session: when it dialed, and in which lane
	who   map[string][]siteName  // destination: who asked for it, and when
	wait  map[string][]*siteConn // destination: connections whose user is not settled yet
	conns map[sockKey]*siteConn
	ended map[sockKey]siteEnd // connections that ended before the log told about them
	out   siteMap
	told  time.Time
	runs  bool
	own   map[string]bool // our other servers: a Double VPN goes on to one of them
	fail  func(string)
}

// line takes a line of Xray's log and reports whether it was one of these messages, which do not belong in the panel's log.
func (w *siteWatch) line(s string) bool {
	now, at := time.Now(), logTime(s)
	if i := strings.Index(s, " accepted "); i > 0 && strings.Contains(s[:i], " from ") {
		dest, rest, _ := strings.Cut(s[i+10:], " ")
		if _, mail, ok := strings.Cut(rest, "email: "); ok && strings.HasPrefix(dest, "tcp:") {
			w.mu.Lock()
			w.ready(now)
			_, lane, _ := strings.Cut(rest[:len(rest)-len(mail)], " -> ") // [in-1 -> user07], or >> and the usual way out
			lane, _, _ = strings.Cut(lane, "]")
			if dest += " " + lane; len(w.who) < 20000 {
				w.who[dest] = append(w.who[dest], siteName{strings.TrimSpace(mail), at})
			}
			w.mu.Unlock()
		}
		return true
	}
	if strings.Contains(s, " rejected ") && strings.Contains(s, " from ") {
		return true
	}
	_, m, ok := strings.Cut(s, " [Info] ")
	if !ok {
		return false
	}
	if m == "" || m[0] != '[' {
		return true
	}
	id, m, _ := strings.Cut(m[1:], "] ")
	if d, ok := strings.CutPrefix(m, "app/dispatcher: sniffed domain: "); ok {
		w.mu.Lock()
		w.ready(now)
		if len(w.names) < 50000 {
			w.names[id] = siteName{d, now}
		}
		w.mu.Unlock()
		return true
	}
	if strings.HasPrefix(m, "transport/internet/tcp: dialing TCP to ") {
		w.mu.Lock()
		w.ready(now)
		if d := w.dials[id]; len(w.dials) < 50000 {
			d.at = at
			w.dials[id] = d
		}
		w.mu.Unlock()
		return true
	}
	if l, ok := strings.CutPrefix(m, "app/dispatcher: taking detour ["); ok {
		l, _, _ = strings.Cut(l, "]")
		w.mu.Lock()
		w.ready(now)
		if len(w.dials) < 50000 {
			w.dials[id] = siteDial{l, at}
		}
		w.mu.Unlock()
		return true
	}
	m, ok = strings.CutPrefix(m, "proxy/freedom: connection opened to ")
	if !ok {
		return true
	}
	dest, m, _ := strings.Cut(m, ", local endpoint ")
	a, b, ok := strings.Cut(m, ", remote endpoint ")
	here, e1 := netip.ParseAddrPort(strings.TrimPrefix(a, "tcp:"))
	there, e2 := netip.ParseAddrPort(strings.TrimPrefix(strings.TrimSpace(b), "tcp:"))
	host, isTCP := strings.CutPrefix(dest, "tcp:")
	if !ok || !isTCP || e1 != nil || e2 != nil {
		return true
	}
	if i := strings.LastIndexByte(host, ':'); i > 0 {
		host = host[:i]
	}
	w.mu.Lock()
	defer w.mu.Unlock()
	w.ready(now)
	c := &siteConn{at: at}
	if d, ok := w.dials[id]; ok {
		c.at = d.at
		dest += " " + d.lane
		delete(w.dials, id)
	} else {
		dest += " "
	}
	if n, ok := w.names[id]; ok {
		host = n.v
		delete(w.names, id)
	}
	if w.own[there.Addr().Unmap().String()] {
		host = doubleHost // its greeting names the site it hides behind, which nobody visited
	}
	c.site = siteOf(host)
	w.wait[dest] = append(w.wait[dest], c)
	k := sockKey{plain(here), plain(there)}
	if e, ok := w.ended[k]; ok {
		c.up, c.down = e.up, e.down
		delete(w.ended, k)
	} else if len(w.conns) < 200000 {
		w.conns[k] = c
	}
	return true
}

func logTime(s string) time.Time {
	if len(s) > 26 {
		if t, err := time.ParseInLocation("2006/01/02 15:04:05.000000", s[:26], time.Local); err == nil {
			return t
		}
	}
	return time.Now()
}

// book counts what a connection moved since the last time. The caller holds the lock.
func (w *siteWatch) book(c *siteConn) {
	if c.known && (c.up > c.bookUp || c.down > c.bookDown) {
		w.out.add(c.who, c.site, siteUse{max(0, c.up-c.bookUp), max(0, c.down-c.bookDown), 0})
		c.bookUp, c.bookDown = max(c.up, c.bookUp), max(c.down, c.bookDown)
	}
}

// settle finds out whose the connections are. Xray writes who asked for a destination on one line and the connection to it on
// another, in no fixed order, with only the destination, the lane (see lanes) and the time in common. When two users of one
// lane asked for the same thing at nearly the same moment, the connection stays without a user, so that nobody gets the wrong one.
func (w *siteWatch) settle(before time.Time) {
	for dest, l := range w.wait {
		rest := l[:0]
		for _, c := range l {
			if c.at.After(before) {
				rest = append(rest, c)
				continue
			}
			near, other, pick := 2*time.Second, time.Hour, -1
			for i, n := range w.who[dest] {
				if d := n.at.Sub(c.at).Abs(); d < near {
					if pick >= 0 && w.who[dest][pick].v != n.v {
						other = near
					}
					near, pick = d, i
				} else if pick >= 0 && w.who[dest][pick].v != n.v && d < other {
					other = d
				}
			}
			if c.known = true; pick >= 0 && other > 5*near+300*time.Millisecond {
				c.who = w.who[dest][pick].v
				w.who[dest] = slices.Delete(w.who[dest], pick, pick+1)
			}
			w.out.add(c.who, c.site, siteUse{0, 0, 1})
			w.book(c)
		}
		if clear(l[len(rest):]); len(rest) == 0 {
			delete(w.wait, dest)
		} else {
			w.wait[dest] = rest
		}
	}
}

func plain(a netip.AddrPort) netip.AddrPort {
	return netip.AddrPortFrom(a.Addr().Unmap().WithZone(""), a.Port())
}

// ready starts listening to the kernel with the first message, and notes that there are any.
func (w *siteWatch) ready(now time.Time) {
	w.told = now
	if w.out == nil {
		w.reset()
		w.out = siteMap{}
	}
	if !w.runs {
		w.runs = true
		go w.listen()
		go w.look()
	}
}

func (w *siteWatch) reset() {
	w.names, w.dials, w.who, w.wait, w.conns, w.ended = map[string]siteName{}, map[string]siteDial{}, map[string][]siteName{}, map[string][]*siteConn{}, map[sockKey]*siteConn{}, map[sockKey]siteEnd{}
}

func (w *siteWatch) idle() bool {
	w.mu.Lock()
	defer w.mu.Unlock()
	if time.Since(w.told) < 10*time.Minute {
		return false
	}
	w.runs = false
	w.reset()
	return true
}

// moved books what a connection has moved in all, up to now.
func (w *siteWatch) moved(k sockKey, up, down int64, end bool) {
	w.mu.Lock()
	defer w.mu.Unlock()
	c := w.conns[k]
	if c == nil {
		if end && !k.there.Addr().IsLoopback() && len(w.ended) < 20000 {
			w.ended[k] = siteEnd{up, down, time.Now()}
		}
		return
	}
	c.up, c.down, c.miss = up, down, 0
	w.book(c)
	if end {
		delete(w.conns, k)
	}
}

// take hands over what was counted since the last time.
func (w *siteWatch) take() siteMap {
	w.mu.Lock()
	defer w.mu.Unlock()
	w.settle(time.Now().Add(-time.Second))
	if len(w.out) == 0 {
		return nil
	}
	o := w.out
	w.out = siteMap{}
	return o
}

const (
	diagByFamily = 20
	diagInfo     = 2 // INET_DIAG_INFO, struct tcp_info
	diagMsg      = 72
)

// listen hears from the kernel about every TCP connection that ends, with its final numbers.
func (w *siteWatch) listen() {
	fd, err := syscall.Socket(syscall.AF_NETLINK, syscall.SOCK_RAW|syscall.SOCK_CLOEXEC, 4) // NETLINK_SOCK_DIAG
	if err == nil {
		defer syscall.Close(fd)
		syscall.SetsockoptInt(fd, syscall.SOL_SOCKET, 33, 8<<20) // SO_RCVBUFFORCE
		syscall.SetsockoptTimeval(fd, syscall.SOL_SOCKET, syscall.SO_RCVTIMEO, &syscall.Timeval{Sec: 60})
		err = syscall.Bind(fd, &syscall.SockaddrNetlink{Family: syscall.AF_NETLINK, Groups: 1<<0 | 1<<2}) // IPv4 and IPv6 TCP
	}
	if err != nil {
		if w.fail != nil {
			w.fail("sites are counted only for longer connections: " + err.Error())
		}
		return
	}
	b := make([]byte, 1<<16)
	for !w.idle() {
		n, _, err := syscall.Recvfrom(fd, b, 0)
		if err != nil {
			if err != syscall.EAGAIN && err != syscall.EINTR && err != syscall.ENOBUFS {
				return
			}
			continue
		}
		w.read(b[:n], true)
	}
}

// look goes through the open connections once a minute, so that long ones show up before they end, and forgets the lost.
func (w *siteWatch) look() {
	for {
		time.Sleep(30 * time.Second)
		w.mu.Lock()
		if !w.runs {
			w.mu.Unlock()
			return
		}
		for _, c := range w.conns {
			c.miss++
		}
		old := time.Now().Add(-20 * time.Second)
		for k, e := range w.ended {
			if e.at.Before(old) {
				delete(w.ended, k)
			}
		}
		for k, n := range w.names {
			if n.at.Before(old) {
				delete(w.names, k)
			}
		}
		for k, d := range w.dials {
			if d.at.Before(old) {
				delete(w.dials, k)
			}
		}
		w.settle(time.Now().Add(-time.Second))
		for k, l := range w.who {
			if l = slices.DeleteFunc(l, func(n siteName) bool { return n.at.Before(old) }); len(l) == 0 {
				delete(w.who, k)
			} else {
				w.who[k] = l
			}
		}
		some := len(w.conns) > 0
		w.mu.Unlock()
		if some && w.dump(syscall.AF_INET) == nil && w.dump(syscall.AF_INET6) == nil {
			w.mu.Lock()
			for k, c := range w.conns {
				if c.miss > 3 {
					delete(w.conns, k)
				}
			}
			w.mu.Unlock()
		}
	}
}

func (w *siteWatch) dump(family byte) error {
	fd, err := syscall.Socket(syscall.AF_NETLINK, syscall.SOCK_RAW|syscall.SOCK_CLOEXEC, 4)
	if err != nil {
		return err
	}
	defer syscall.Close(fd)
	syscall.SetsockoptTimeval(fd, syscall.SOL_SOCKET, syscall.SO_RCVTIMEO, &syscall.Timeval{Sec: 5})
	q := make([]byte, 16+56) // nlmsghdr, inet_diag_req_v2
	binary.NativeEndian.PutUint32(q, uint32(len(q)))
	binary.NativeEndian.PutUint16(q[4:], diagByFamily)
	binary.NativeEndian.PutUint16(q[6:], syscall.NLM_F_REQUEST|syscall.NLM_F_DUMP)
	q[16], q[17], q[18] = family, syscall.IPPROTO_TCP, 1<<(diagInfo-1)
	binary.NativeEndian.PutUint32(q[20:], 0xfff&^(1<<6|1<<10|1<<3)) // not those waiting, listening or being opened
	if err := syscall.Sendto(fd, q, 0, &syscall.SockaddrNetlink{Family: syscall.AF_NETLINK}); err != nil {
		return err
	}
	b := make([]byte, 1<<17)
	for {
		n, _, err := syscall.Recvfrom(fd, b, 0)
		if err != nil {
			return err
		}
		if w.read(b[:n], false) {
			return nil
		}
	}
}

// read goes through the kernel's messages and reports whether they end a list.
func (w *siteWatch) read(b []byte, end bool) bool {
	for len(b) >= 16 {
		n, kind := int(binary.NativeEndian.Uint32(b)), binary.NativeEndian.Uint16(b[4:])
		if n < 16 || n > len(b) {
			return true
		}
		if kind == syscall.NLMSG_DONE || kind == syscall.NLMSG_ERROR {
			return true
		}
		if kind == diagByFamily {
			if k, up, down, ok := diag(b[16:n]); ok {
				w.moved(k, up, down, end)
			}
		}
		b = b[min((n+3)&^3, len(b)):]
	}
	return false
}

// diag reads an inet_diag_msg: the two ends of a connection, and the bytes it sent and received.
func diag(m []byte) (k sockKey, up, down int64, ok bool) {
	if len(m) < diagMsg {
		return
	}
	addr := func(b []byte) netip.Addr {
		if m[0] == syscall.AF_INET {
			return netip.AddrFrom4([4]byte(b[:4]))
		}
		return netip.AddrFrom16([16]byte(b[:16])).Unmap()
	}
	k = sockKey{netip.AddrPortFrom(addr(m[8:]), binary.BigEndian.Uint16(m[4:])), netip.AddrPortFrom(addr(m[24:]), binary.BigEndian.Uint16(m[6:]))}
	for a := m[diagMsg:]; len(a) >= 4; {
		n, t := int(binary.NativeEndian.Uint16(a)), binary.NativeEndian.Uint16(a[2:])
		if n < 4 || n > len(a) {
			return
		}
		if v := a[4:n]; t == diagInfo && len(v) >= 136 {
			return k, int64(binary.NativeEndian.Uint64(v[120:])), int64(binary.NativeEndian.Uint64(v[128:])), true // tcpi_bytes_acked, tcpi_bytes_received
		}
		a = a[min((n+3)&^3, len(a)):]
	}
	return
}

/* ---------- the panel's side: one file for each day ---------- */

type siteDay struct {
	All   map[string]siteUse           `json:"all"`
	Users map[int64]map[string]siteUse `json:"users,omitempty"`
}

func newSiteDay() *siteDay { return &siteDay{map[string]siteUse{}, map[int64]map[string]siteUse{}} }

type siteStore struct {
	dir   string
	mu    sync.Mutex
	at    int64 // the day that is open, unix
	day   *siteDay
	dirty bool
}

func (s *siteStore) file(at int64) string {
	return filepath.Join(s.dir, time.Unix(at, 0).UTC().Format("2006-01-02")+".json")
}

func (s *siteStore) read(at int64) *siteDay {
	d := newSiteDay()
	if b, err := os.ReadFile(s.file(at)); err == nil {
		json.Unmarshal(b, d)
	}
	if d.All == nil {
		d.All = map[string]siteUse{}
	}
	if d.Users == nil {
		d.Users = map[int64]map[string]siteUse{}
	}
	return d
}

// open makes the day of now the open one. The caller holds the lock.
func (s *siteStore) open(now time.Time) {
	at := now.Unix() / 86400 * 86400
	if s.day != nil && s.at == at {
		return
	}
	if s.day != nil {
		s.save()
	}
	s.at, s.day = at, s.read(at)
	l, _ := filepath.Glob(filepath.Join(s.dir, "*.json"))
	first := filepath.Base(s.file(at - (siteDays-1)*86400))
	for _, f := range l {
		if filepath.Base(f) < first {
			os.Remove(f)
		}
	}
}

func (s *siteStore) save() {
	if !s.dirty {
		return
	}
	trim(s.day.All, 1500)
	for _, l := range s.day.Users {
		trim(l, 80)
	}
	b, err := json.Marshal(s.day)
	if err != nil {
		return
	}
	os.MkdirAll(s.dir, 0o700)
	if t := s.file(s.at) + ".tmp"; os.WriteFile(t, b, 0o600) == nil && os.Rename(t, s.file(s.at)) == nil {
		s.dirty = false
	}
}

// trim keeps the largest and adds up the rest as "other".
func trim(m map[string]siteUse, keep int) {
	if len(m) <= keep*3/2 {
		return
	}
	l := make([]string, 0, len(m))
	for k := range m {
		l = append(l, k)
	}
	slices.SortFunc(l, func(a, b string) int { return int(max(-1, min(1, m[b][0]+m[b][1]-m[a][0]-m[a][1]))) })
	rest := m["other"]
	for _, k := range l[keep:] {
		if k == "other" {
			continue
		}
		for i := range rest {
			rest[i] += m[k][i]
		}
		delete(m, k)
	}
	m["other"] = rest
}

// book adds a reading. known says which users exist and may be counted.
func (s *siteStore) book(m siteMap, now time.Time, each bool) {
	if len(m) == 0 {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	s.open(now)
	s.dirty = true
	for who, l := range m {
		id := int64(0)
		if n, ok := strings.CutPrefix(who, "u"); ok && each {
			n, _, _ = strings.Cut(n, "-")
			id, _ = strconv.ParseInt(n, 10, 64)
		}
		for site, n := range l {
			x := s.day.All[site]
			for i := range n {
				x[i] += n[i]
			}
			s.day.All[site] = x
			if id > 0 {
				if s.day.Users[id] == nil {
					s.day.Users[id] = map[string]siteUse{}
				}
				x := s.day.Users[id][site]
				for i := range n {
					x[i] += n[i]
				}
				s.day.Users[id][site] = x
			}
		}
	}
}

func (s *siteStore) flush() {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.day != nil {
		s.save()
	}
}

// forget removes one user from every day, or, with 0, all users.
func (s *siteStore) forget(id int64) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.open(time.Now())
	was, at := s.day, s.at
	for d := at - (siteDays-1)*86400; d <= at; d += 86400 {
		x := was
		if d != at {
			if _, err := os.Stat(s.file(d)); err != nil {
				continue
			}
			x = s.read(d)
		}
		if _, ok := x.Users[id]; !ok && (id != 0 || len(x.Users) == 0) {
			continue
		}
		if delete(x.Users, id); id == 0 {
			clear(x.Users)
		}
		s.at, s.day, s.dirty = d, x, true
		s.save()
	}
	s.at, s.day = at, was
}

// sum adds up the last days: everyone, or one user.
func (s *siteStore) sum(days int, id int64) (map[string]siteUse, map[string]int) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.open(time.Now())
	out, users := map[string]siteUse{}, map[string]map[int64]bool{}
	for i := range days {
		d := s.day
		if i > 0 {
			d = s.read(s.at - int64(i)*86400)
		}
		m := d.All
		if id != 0 {
			m = d.Users[id]
		}
		for k, n := range m {
			x := out[k]
			for i := range n {
				x[i] += n[i]
			}
			out[k] = x
		}
		if id == 0 {
			for u, l := range d.Users {
				for k := range l {
					if users[k] == nil {
						users[k] = map[int64]bool{}
					}
					users[k][u] = true
				}
			}
		}
	}
	n := map[string]int{}
	for k, l := range users {
		n[k] = len(l)
	}
	return out, n
}

var siteRange = map[string]int{"day": 1, "week": 7, "month": siteDays}

// sitesView answers for everyone or, with an id in the address, for one user.
func (a *App) sitesView(r *http.Request) (any, error) {
	days := siteRange[r.URL.Query().Get("range")]
	if days == 0 {
		days = 1
	}
	uid := int64(0)
	if r.PathValue("id") != "" {
		u, err := a.st.User(id(r))
		if err != nil {
			return nil, err
		}
		uid = u.ID
	}
	m, users := a.sites.sum(days, uid)
	l, known := []M{}, int64(0)
	for k, n := range m {
		known += n[0] + n[1]
		l = append(l, M{"site": k, "up": n[0], "down": n[1], "n": n[2], "users": users[k]})
	}
	slices.SortFunc(l, func(x, y M) int {
		p, q := x["up"].(int64)+x["down"].(int64), y["up"].(int64)+y["down"].(int64)
		if p != q {
			return int(max(-1, min(1, q-p)))
		}
		return strings.Compare(x["site"].(string), y["site"].(string))
	})
	if len(l) > 300 {
		l = l[:300]
	}
	all, day := int64(0), time.Now().Unix()/86400*86400
	a.st.mu.RLock()
	for i := range int64(days) {
		if uid != 0 {
			all += a.st.d.UserDays[day-i*86400][uid]
		} else if x := a.st.d.Days[day-i*86400]; x != nil {
			all += x.Up + x.Down
		}
	}
	a.st.mu.RUnlock()
	return M{"mode": a.st.Settings().Sites, "sites": l, "known": known, "all": max(all, known), "days": siteDays, "old": a.oldPlaces()}, nil
}

// setSites changes what is counted. What was kept about single users goes when they are no longer counted.
func (a *App) setSites(r *http.Request) (any, error) {
	var in struct {
		Mode string `json:"mode"`
	}
	if err := body(r, &in); err != nil {
		return nil, err
	}
	if !slices.Contains([]string{"", "users", "off"}, in.Mode) {
		return nil, bad("unknown choice")
	}
	if _, err := a.changeSettings(func(n *Settings) error { n.Sites = in.Mode; return nil }); err != nil {
		return nil, err
	}
	if in.Mode != "users" {
		a.sites.forget(0)
	}
	return M{"mode": in.Mode}, nil
}

// countsSites tells whether a location runs a version that can count sites. An older one would only fill its log.
func (v *Server) countsSites() bool { return v.ID == 0 || atLeast(v.App, 2, 20) }

func (a *App) oldPlaces() []string {
	l := []string{}
	for _, v := range a.st.Servers() {
		if v.Enabled && !v.countsSites() {
			l = append(l, v.Name)
		}
	}
	return l
}

// lanes give every hundredth user a way out of their own. All of them lead straight to the internet; the name of the lane is in
// both lines of the log, so that they can be told apart. They depend on the last two digits of a user's number and never
// change, so a new user needs no restart. They come after every other rule. The rules before them that look at addresses must
// have the address at the first look, which they otherwise get only when nothing matches.
func lanes(c M) {
	outs, _ := c["outbounds"].([]any)
	r, _ := c["routing"].(M)
	rules, _ := r["rules"].([]any)
	if len(outs) == 0 || len(rules) == 0 {
		return
	}
	way, ok := outs[0].(M)
	if !ok || way["protocol"] != "freedom" {
		return
	}
	for n := range 100 {
		tag := fmt.Sprintf("user%02d", n)
		x := maps.Clone(way)
		x["tag"] = tag
		outs = append(outs, x)
		ends := fmt.Sprintf(`regexp:^u\d*%02d(-|$)`, n)
		if n < 10 {
			ends = fmt.Sprintf(`regexp:^u(\d*0)?%d(-|$)`, n)
		}
		rules = append(rules, M{"type": "field", "user": []string{ends}, "outboundTag": tag})
	}
	c["outbounds"], r["rules"], r["domainStrategy"] = outs, rules, "IPOnDemand"
}

// siteLog is the log section of a location's Xray.
func siteLog(s Settings, v *Server) M {
	switch {
	case s.Sites == "off" || v == nil || !v.countsSites():
		return M{"loglevel": "warning", "access": "none"}
	case s.Sites == "users":
		return M{"loglevel": "info"} // with the lines that say who asked
	}
	return M{"loglevel": "info", "access": "none"}
}
