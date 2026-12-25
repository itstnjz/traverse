package main

import (
	"encoding/binary"
	"net"
	"net/netip"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

// where remembers the address under which the internet sees a server, which is what other sites show to its users.
type where struct {
	mu sync.RWMutex
	ip string
}

func (w *where) look() {
	ip, _ := whereAmI()
	if x := net.ParseIP(ip); x == nil || x.IsPrivate() || x.IsLoopback() {
		return
	}
	w.mu.Lock()
	w.ip = ip
	w.mu.Unlock()
}
func (w *where) get() string { w.mu.RLock(); defer w.mu.RUnlock(); return w.ip }

// outIP is the address that a location's users appear with.
func (a *App) outIP(v *Server) string {
	ip := ""
	if v.ID == 0 {
		ip = a.place.get()
	} else if r := a.remote(v.ID); r != nil {
		r.smu.RLock()
		ip = r.last.IP
		r.smu.RUnlock()
	}
	if ip == "" && net.ParseIP(v.Addr) != nil {
		ip = v.Addr
	}
	return ip
}

var geo struct {
	sync.Mutex
	seen map[string]string
	b    []byte
	at   time.Time
}

// countryOf reads the country of an address from the list that Xray uses, geoip.dat. It holds Iran, Russia and China; for the
// rest the answer is empty and the page asks elsewhere. The file is kept in memory only while it is being asked.
func (a *App) countryOf(ip string) string {
	x, err := netip.ParseAddr(ip)
	if err != nil {
		return ""
	}
	x = x.Unmap()
	key := x.String()
	geo.Lock()
	defer geo.Unlock()
	if c, ok := geo.seen[key]; ok {
		return c
	}
	if geo.b == nil {
		if geo.b, err = os.ReadFile(filepath.Join(filepath.Dir(a.xr.bin), "geoip.dat")); err != nil {
			geo.b = nil
			return ""
		}
		time.AfterFunc(time.Minute, func() { geo.Lock(); geo.b = nil; geo.Unlock() })
	}
	if geo.seen == nil || len(geo.seen) > 20000 {
		geo.seen = map[string]string{}
	}
	c := geoFind(geo.b, x)
	geo.seen[key] = c
	return c
}

// fields walks through one protobuf message.
func fields(b []byte, f func(n int, v []byte, num uint64) bool) {
	for len(b) > 0 {
		t, k := binary.Uvarint(b)
		if k <= 0 {
			return
		}
		b = b[k:]
		v, k := binary.Uvarint(b)
		if k <= 0 {
			return
		}
		b = b[k:]
		var data []byte
		switch t & 7 {
		case 0:
		case 2:
			if v > uint64(len(b)) {
				return
			}
			data, b = b[:v], b[v:]
		default:
			return
		}
		if !f(int(t>>3), data, v) {
			return
		}
	}
}

func geoFind(b []byte, ip netip.Addr) (found string) {
	want, best := ip.AsSlice(), -1
	fields(b, func(_ int, entry []byte, _ uint64) bool {
		code, skip := "", false
		fields(entry, func(n int, v []byte, _ uint64) bool {
			switch n {
			case 1:
				code = strings.ToUpper(string(v))
				skip = len(code) != 2
				return !skip
			case 2:
				var net []byte
				bits := 0
				fields(v, func(n int, v []byte, x uint64) bool {
					if n == 1 {
						net = v
					} else if n == 2 {
						bits = int(x)
					}
					return true
				})
				if len(net) == len(want) && bits > best && bits <= 8*len(net) {
					full, rest := bits/8, bits%8
					if string(net[:full]) == string(want[:full]) && (rest == 0 || (net[full]^want[full])>>(8-rest) == 0) {
						found, best = code, bits
					}
				}
			}
			return true
		})
		return true
	})
	return
}
