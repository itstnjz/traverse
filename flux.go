package main

import (
	"crypto/hmac"
	"crypto/sha256"
	"fmt"
	"net"
	"net/url"
	"os"
	"slices"
	"strconv"
	"strings"
	"syscall"
)

// Flux is AcclineVPN's own protocol. A Flux connection opens many doors on one server: REALITY on several TCP
// ports, Hysteria2 on several UDP ports, and Cloudflare when the tunnel is on. The AcclineVPN apps get one flux://
// link that describes all of them, try the doors side by side, keep the quickest one that carries real traffic,
// and move when it closes. Every door uses encryption from Xray; Flux adds no cryptography of its own.
// Other apps receive the same doors as ordinary links.

// Ports that tend to stay open where the rest is dropped. During Iran's June 2025 shutdown TCP 443 and 80 and
// UDP 53 were the ones that generally still reached foreign servers (arXiv 2507.14183).
var fluxTCP, fluxUDP = []int{443, 80, 8443, 2083, 8880}, []int{443, 53, 8443, 2083, 3478}

// ports lists every public port of a connection.
func (i *Inbound) ports() (tcp, udp []int) {
	if i.Kind == "flux" {
		return i.TCP, i.UDP
	}
	if i.Kind == "ikev2" {
		return nil, []int{500, 4500}
	}
	if i.Kind == "wireguard" {
		return nil, append([]int{i.Port}, i.UDP...)
	}
	if t, u := i.uses(); !i.Info().Tunnel {
		if t {
			tcp = []int{i.Port}
		}
		if u {
			udp = []int{i.Port}
		}
	}
	return
}

// doors splits a Flux connection into the Xray inbounds behind it. WireGuard has a second door that looks like noise, for
// AcclineVPN apps on networks that recognise WireGuard. Other kinds return themselves.
func (i *Inbound) doors() []*Inbound {
	if i.Kind == "wireguard" && len(i.UDP) > 0 && i.ServerKey != "" {
		h := *i
		h.Port, h.sub = i.UDP[0], "-udp"
		return []*Inbound{i, &h}
	}
	if i.Kind != "flux" {
		return []*Inbound{i}
	}
	t, u, c := *i, *i, *i
	t.Kind, u.Kind, c.Kind = "reality", "hysteria2", "vless-ws"
	u.sub, c.sub = "-udp", "-cf"
	if len(i.TCP) > 0 {
		t.Port = i.TCP[0]
	}
	if len(i.UDP) > 0 {
		u.Port = i.UDP[0]
	}
	return []*Inbound{&t, &u, &c}
}

func portList(l []int) string {
	s := make([]string, len(l))
	for n, p := range l {
		s[n] = strconv.Itoa(p)
	}
	return strings.Join(s, ",")
}

// fluxPorts fills in the doors, leaving out ports that something else on that server already uses.
func (a *App) fluxPorts(i *Inbound, srv *Server) {
	inUseT, inUseU := map[int]bool{srv.Port: true, a.st.Settings().EdgePort: true}, map[int]bool{}
	for _, o := range a.st.Inbounds() {
		if o.ID != i.ID && o.Server == i.Server {
			t, u := o.ports()
			for _, p := range t {
				inUseT[p] = true
			}
			for _, p := range u {
				inUseU[p] = true
			}
		}
	}
	pick := func(from, had []int, used map[int]bool, udp bool) []int {
		out := []int{}
		for _, p := range append([]int{i.Port}, from...) {
			// On another server only its own agent can tell; it skips busy ports when it starts Xray.
			if p == 0 || used[p] || slices.Contains(out, p) || i.Server == 0 && !slices.Contains(had, p) && !portFree(p, udp) && !(udp && p == 53) {
				continue
			}
			out = append(out, p)
		}
		return out
	}
	i.TCP, i.UDP = pick(fluxTCP, i.TCP, inUseT, false), pick(fluxUDP, i.UDP, inUseU, true)
	if i.Port == 0 && len(i.TCP) > 0 {
		i.Port = i.TCP[0]
	}
}

// relayID is the identity a bridge uses at the location it forwards to.
func relayID(exit *Inbound, bridge int64) string {
	m := hmac.New(sha256.New, []byte(exit.Private))
	fmt.Fprintf(m, "traverse-bridge-%d", bridge)
	b := m.Sum(nil)[:16]
	b[6], b[8] = b[6]&0x0f|0x40, b[8]&0x3f|0x80
	return fmt.Sprintf("%x-%x-%x-%x-%x", b[:4], b[4:6], b[6:8], b[8:10], b[10:])
}

// bridgesInto lists the bridges whose exit is a location. Only they stop it from being removed or turned into a bridge: an
// entry server also forwards to it, for the phones' and the browsers' location choice, and simply stops offering it.
func (a *App) bridgesInto(server int64) (l []int64) {
	for _, v := range a.st.Servers() {
		if v.Enabled && v.ID != server && v.Bridge && v.Exit == server {
			l = append(l, v.ID)
		}
	}
	return
}

// relaysInto lists the bridges and entry servers that forward to a location.
func (a *App) relaysInto(server int64) (l []int64) {
	for _, v := range a.st.Servers() {
		if v.Enabled && v.ID != server && (v.Bridge && v.Exit == server || !v.Bridge && (a.hasIKE(v.ID) || v.ID == 0 && a.st.Settings().extOn())) {
			l = append(l, v.ID)
		}
	}
	return
}

// addBridge sends everything a bridge receives on to its exit, over whichever of the exit's doors answers fastest.
// If the exit has none, traffic is refused instead of leaving from inside the filtered network.
func (a *App) addBridge(c M, v *Server) {
	outs, rules := c["outbounds"].([]any), c["routing"].(M)["rules"].([]any)
	last := M{"type": "field", "network": "tcp,udp", "outboundTag": "block"}
	// Names are resolved at the exit. Looking them up here would fail during a shutdown.
	c["routing"].(M)["domainStrategy"] = "AsIs"
	n := 0
	if x, err := a.st.Server(v.Exit); err == nil && x.Enabled && x.ID != v.ID && !x.Bridge {
		for _, i := range a.st.Inbounds() {
			if i.Server != x.ID || i.Kind != "flux" || !i.Enabled {
				continue
			}
			u := &User{UUID: relayID(i, v.ID)}
			for _, d := range i.doors() {
				t, p := d.outbounds(x.Addr, a.tunnelHost(x), u, a.st.Settings().Fingerprint)
				for k := range t {
					t[k]["tag"] = fmt.Sprintf("exit-%d-%s", i.ID, p[k])
					outs = append(outs, t[k])
					n++
				}
			}
		}
	}
	if n > 0 {
		delete(last, "outboundTag")
		last["balancerTag"] = "exit"
		c["routing"].(M)["balancers"] = []M{{"tag": "exit", "selector": []string{"exit-"}, "strategy": M{"type": "leastPing"}, "fallbackTag": outs[len(outs)-n].(M)["tag"]}}
		c["observatory"] = M{"subjectSelector": []string{"exit-"}, "probeURL": "https://www.gstatic.com/generate_204", "probeInterval": "15s", "enableConcurrency": true}
	}
	c["outbounds"], c["routing"].(M)["rules"] = outs, append(rules, last)
}

// outbounds are the client side of one door, one entry per port.
func (i *Inbound) outbounds(addr, host string, u *User, fp string) (out []M, names []string) {
	vless := func(port int, a, flow string, stream M) M {
		c := M{"id": u.UUID, "encryption": "none"}
		if flow != "" {
			c["flow"] = flow
		}
		return M{"protocol": "vless", "settings": M{"vnext": []M{{"address": a, "port": port, "users": []M{c}}}}, "streamSettings": stream}
	}
	switch i.Kind {
	case "reality":
		h, _ := splitTarget(i.Target)
		for _, p := range i.TCP {
			out = append(out, vless(p, addr, vision, M{"network": "raw", "security": "reality", "realitySettings": M{"serverName": h, "fingerprint": fp, "publicKey": i.Public, "shortId": i.ShortID, "spiderX": "/"}}))
			names = append(names, "tcp"+strconv.Itoa(p))
		}
	case "hysteria2":
		for _, p := range i.UDP {
			out = append(out, M{"protocol": "hysteria", "settings": M{"version": 2, "address": addr, "port": p}, "streamSettings": M{"network": "hysteria", "security": "tls",
				"tlsSettings":      M{"serverName": i.SNI, "alpn": []string{"h3"}, "pinnedPeerCertSha256": certPin(i.Cert)},
				"hysteriaSettings": M{"version": 2, "auth": u.UUID},
				"finalmask":        M{"udp": []M{{"type": "salamander", "settings": M{"password": i.ServerKey}}}, "quicParams": M{"congestion": "bbr"}}}})
			names = append(names, "udp"+strconv.Itoa(p))
		}
	case "vless-ws":
		if host != "" {
			out = append(out, vless(443, host, "", M{"network": "ws", "security": "tls", "tlsSettings": M{"serverName": host, "fingerprint": fp, "alpn": []string{"http/1.1"}}, "wsSettings": M{"path": i.Path, "host": host}}))
			names = append(names, "cf")
		}
	}
	return
}

// fluxLink describes every door in one link.
func (e Endpoint) fluxLink(cdn []string) string {
	i := e.In
	h, _ := splitTarget(i.Target)
	q := url.Values{"v": {"1"}, "tcp": {portList(i.TCP)}, "udp": {portList(i.UDP)}, "sni": {h}, "pbk": {i.Public}, "sid": {i.ShortID}, "fp": {e.FP},
		"name": {i.SNI}, "obfs": {i.ServerKey}, "pin": {certPin(i.Cert)}}
	if e.Host != "" {
		q.Set("host", e.Host)
		q.Set("path", i.Path)
		if len(cdn) > 0 {
			q.Set("edge", strings.Join(cdn, ","))
		}
	}
	if e.Arvan != "" {
		q.Set("arvan", e.Arvan)
		q.Set("path", i.Path)
	}
	if e.Bridge {
		q.Set("bridge", "1")
	}
	return "flux://" + e.User.UUID + "@" + net.JoinHostPort(e.Addr, strconv.Itoa(i.Port)) + "?" + q.Encode() + "#" + url.PathEscape(e.Name)
}

// fitPorts prepares a configuration for this machine: doors that another program already holds are left closed,
// so one busy port cannot stop Xray. It must run while Xray is stopped.
// Beside the Xray that is still running, the ports that this one holds count as free, because both can hold them.
func fitPorts(c M, beside bool) M {
	c = normalize(c)
	l, _ := c["inbounds"].([]any)
	keep := []any{}
	for _, v := range l {
		in := v.(M)
		s, many := in["port"].(string)
		if !many {
			keep = append(keep, v)
			continue
		}
		udp := in["protocol"] == "hysteria" || in["protocol"] == "wireguard"
		free := func(addr string) (ok []string) {
			for _, p := range strings.Split(s, ",") {
				if bindable(addr, p, udp, beside) {
					ok = append(ok, p)
				}
			}
			return
		}
		ok := free("0.0.0.0")
		// Ubuntu's own resolver holds port 53 on the loopback address only, so the public address may still be free.
		if ip := outboundIP(); ip != "" && len(ok) < strings.Count(s, ",")+1 {
			if own := free(ip); len(own) > len(ok) {
				ok, in["listen"] = own, ip
			}
		}
		if len(ok) > 0 {
			in["port"] = strings.Join(ok, ",")
			keep = append(keep, in)
		}
	}
	c["inbounds"] = keep
	return c
}
func bindable(addr, port string, udp, beside bool) bool {
	if beside { // taken, but never listened on, so that nobody's connection ends up here
		n, _ := strconv.Atoi(port)
		a := syscall.SockaddrInet4{Port: n}
		copy(a.Addr[:], net.ParseIP(addr).To4())
		kind := syscall.SOCK_STREAM
		if udp {
			kind = syscall.SOCK_DGRAM
		}
		fd, err := syscall.Socket(syscall.AF_INET, kind|syscall.SOCK_CLOEXEC, 0)
		if err != nil {
			return false
		}
		defer syscall.Close(fd)
		if !udp { // exactly what Xray does: with this one, UDP would seem free although it is not
			syscall.SetsockoptInt(fd, syscall.SOL_SOCKET, syscall.SO_REUSEADDR, 1)
		}
		syscall.SetsockoptInt(fd, syscall.SOL_SOCKET, 15, 1) // SO_REUSEPORT
		return syscall.Bind(fd, &a) == nil
	}
	if udp {
		c, err := net.ListenPacket("udp", net.JoinHostPort(addr, port))
		if err == nil {
			c.Close()
		}
		return err == nil
	}
	c, err := net.Listen("tcp", net.JoinHostPort(addr, port))
	if err == nil {
		c.Close()
	}
	return err == nil
}

// fitFile writes the fitted copy next to path and returns its name.
func fitFile(path string) string {
	b, err := os.ReadFile(path)
	if err != nil {
		return path
	}
	c, err := fromJSON(b)
	if err != nil {
		return path
	}
	out := strings.TrimSuffix(path, ".json") + ".run.json"
	c = fitPorts(c, false)
	lean(c, memTotal())
	if writeJSON(out, c) != nil {
		return path
	}
	return out
}
