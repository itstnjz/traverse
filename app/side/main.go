// acclinevpn-side speaks the three protocols that Xray does not: TUIC, AnyTLS and Mieru. For every server it opens one SOCKS5
// door on this device, and Xray uses that door like any other server, so routing, ping, Turbo and the kill switch stay in
// one place. It is built from parts of mihomo (GPL-3.0), the program that takes these protocols in on the server's side.
// See ../scripts/side.sh, which puts this file into mihomo's source and builds it.
package main

import (
	"context"
	"crypto/subtle"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/netip"
	"os"
	"os/signal"
	"sync"
	"syscall"
	"time"

	"github.com/metacubex/mihomo/adapter/outbound"
	C "github.com/metacubex/mihomo/constant"
	"github.com/metacubex/mihomo/transport/socks5"
)

type server struct {
	Listen int    `json:"listen"`
	Pass   string `json:"pass"` // for the door on this device, so that no other app walks in
	Kind   string `json:"kind"`
	Host   string `json:"host"`
	Port   int    `json:"port"`
	User   string `json:"user"`
	Secret string `json:"secret"`
	SNI    string `json:"sni"`
	Pin    string `json:"pin"`
	FP     string `json:"fp"`
}

func (s server) dial() (C.ProxyAdapter, error) {
	insecure := s.Pin == ""
	switch s.Kind {
	case "tuic":
		return outbound.NewTuic(outbound.TuicOption{Name: "s", Server: s.Host, Port: s.Port, UUID: s.User, Password: s.Secret, SNI: s.SNI, ALPN: []string{"h3"}, UdpRelayMode: "native", CongestionController: "bbr", HeartbeatInterval: 8000, RequestTimeout: 8000, ReduceRtt: true, Fingerprint: s.Pin, SkipCertVerify: insecure})
	case "anytls":
		return outbound.NewAnyTLS(outbound.AnyTLSOption{Name: "s", Server: s.Host, Port: s.Port, Password: s.Secret, SNI: s.SNI, ClientFingerprint: s.FP, Fingerprint: s.Pin, SkipCertVerify: insecure, UDP: true, IdleSessionCheckInterval: 30, IdleSessionTimeout: 60, MinIdleSession: 1})
	case "mieru":
		return outbound.NewMieru(outbound.MieruOption{Name: "s", Server: s.Host, Port: s.Port, Transport: "TCP", UserName: s.User, Password: s.Secret, UDP: true, Multiplexing: "MULTIPLEXING_LOW"})
	}
	return nil, fmt.Errorf("unknown kind %q", s.Kind)
}

type pass string

func (p pass) Verify(user, given string) bool {
	return user == "a" && subtle.ConstantTimeCompare([]byte(p), []byte(given)) == 1
}
func (p pass) Users() []string { return []string{"a"} }

func target(a socks5.Addr, udp bool) (*C.Metadata, error) {
	host, port, err := net.SplitHostPort(a.String())
	if err != nil {
		return nil, err
	}
	m := &C.Metadata{NetWork: C.TCP, Type: C.SOCKS5}
	if udp {
		m.NetWork = C.UDP
	}
	if err := m.SetRemoteAddress(net.JoinHostPort(host, port)); err != nil {
		return nil, err
	}
	return m, nil
}

func (s server) serve(p C.ProxyAdapter) error {
	at := fmt.Sprintf("127.0.0.1:%d", s.Listen)
	l, err := net.Listen("tcp", at)
	if err != nil {
		return err
	}
	u, err := net.ListenPacket("udp", at)
	if err != nil {
		return err
	}
	go s.packets(p, u.(*net.UDPConn))
	go func() {
		for {
			c, err := l.Accept()
			if err != nil {
				return
			}
			go s.stream(p, c)
		}
	}()
	return nil
}

func (s server) stream(p C.ProxyAdapter, c net.Conn) {
	defer c.Close()
	c.SetDeadline(time.Now().Add(8 * time.Second))
	a, cmd, _, err := socks5.ServerHandshake(c, pass(s.Pass))
	if err != nil {
		return
	}
	c.SetDeadline(time.Time{})
	if cmd == socks5.CmdUDPAssociate { // the packets come to the same port; this only marks how long they may
		io.Copy(io.Discard, c)
		return
	}
	m, err := target(a, false)
	if err != nil {
		return
	}
	ctx, stop := context.WithTimeout(context.Background(), 10*time.Second)
	r, err := p.DialContext(ctx, m)
	stop()
	if err != nil {
		say(s.Kind, err)
		return
	}
	defer r.Close()
	var w sync.WaitGroup
	half := func(to, from net.Conn) {
		defer w.Done()
		io.Copy(to, from)
		if x, ok := to.(interface{ CloseWrite() error }); ok && x.CloseWrite() == nil {
			from.SetReadDeadline(time.Now().Add(2 * time.Minute))
			to.SetReadDeadline(time.Now().Add(2 * time.Minute))
			return
		}
		to.SetReadDeadline(time.Now().Add(20 * time.Second)) // it cannot be half closed: what is on its way still arrives
	}
	w.Add(2)
	go half(r, c)
	go half(c, r)
	w.Wait()
}

type flow struct {
	pc   C.PacketConn
	last time.Time
}

// packets carries UDP. Everything from one local port shares one connection at the other end, as games and calls expect.
func (s server) packets(p C.ProxyAdapter, u *net.UDPConn) {
	u.SetReadBuffer(4 << 20)
	u.SetWriteBuffer(4 << 20)
	var mu sync.Mutex
	flows, waits := map[netip.AddrPort]*flow{}, map[netip.AddrPort][][]byte{}
	send := func(f *flow, b []byte) {
		a, body, err := socks5.DecodeUDPPacket(b)
		if err != nil {
			return
		}
		if to := a.UDPAddr(); to != nil {
			f.pc.WriteTo(body, to)
		}
	}
	go func() {
		for range time.Tick(20 * time.Second) {
			mu.Lock()
			for k, f := range flows {
				if time.Since(f.last) > 3*time.Minute {
					f.pc.Close()
					delete(flows, k)
				}
			}
			mu.Unlock()
		}
	}()
	buf := make([]byte, 65535)
	for {
		n, from, err := u.ReadFromUDPAddrPort(buf)
		if err != nil {
			if ne, ok := err.(net.Error); ok && ne.Timeout() {
				continue
			}
			time.Sleep(5 * time.Millisecond) // Windows reports here that an earlier packet could not be delivered
			continue
		}
		b := append([]byte(nil), buf[:n]...)
		mu.Lock()
		if f := flows[from]; f != nil {
			f.last = time.Now()
			mu.Unlock()
			send(f, b)
			continue
		}
		if q, busy := waits[from]; busy { // still being opened
			if len(q) < 64 {
				waits[from] = append(q, b)
			}
			mu.Unlock()
			continue
		}
		waits[from] = [][]byte{b}
		mu.Unlock()
		go func() {
			fail := func() { mu.Lock(); delete(waits, from); mu.Unlock() }
			a, _, err := socks5.DecodeUDPPacket(b)
			if err != nil {
				fail()
				return
			}
			m, err := target(a, true)
			if err != nil {
				fail()
				return
			}
			ctx, stop := context.WithTimeout(context.Background(), 8*time.Second)
			pc, err := p.ListenPacketContext(ctx, m)
			stop()
			if err != nil {
				say(s.Kind, err)
				fail()
				return
			}
			f := &flow{pc, time.Now()}
			mu.Lock()
			flows[from] = f
			q := waits[from]
			delete(waits, from)
			mu.Unlock()
			for _, x := range q {
				send(f, x)
			}
			in := make([]byte, 65535)
			for {
				n, src, err := pc.ReadFrom(in)
				if err != nil {
					break
				}
				if a := socks5.ParseAddrToSocksAddr(src); a != nil {
					if x, err := socks5.EncodeUDPPacket(a, in[:n]); err == nil {
						u.WriteToUDPAddrPort(x, from)
					}
				}
				mu.Lock()
				f.last = time.Now()
				mu.Unlock()
			}
			pc.Close()
			mu.Lock()
			if flows[from] == f {
				delete(flows, from)
			}
			mu.Unlock()
		}()
	}
}

func say(kind string, err error) { fmt.Fprintln(os.Stderr, kind+":", err) }

func main() {
	if len(os.Args) != 2 {
		fmt.Fprintln(os.Stderr, "usage: acclinevpn-side CONFIG.json")
		os.Exit(2)
	}
	b, err := os.ReadFile(os.Args[1])
	var l []server
	if err == nil {
		err = json.Unmarshal(b, &l)
	}
	if err != nil {
		say("config", err)
		os.Exit(1)
	}
	for _, s := range l {
		p, err := s.dial()
		if err == nil {
			err = s.serve(p)
		}
		if err != nil {
			say(s.Kind, err)
			os.Exit(1)
		}
	}
	fmt.Println("ready")
	// It must not outlive the program that started it: that one holds the other end of the standard input.
	stop := make(chan os.Signal, 1)
	signal.Notify(stop, os.Interrupt, syscall.SIGTERM)
	go func() { io.Copy(io.Discard, os.Stdin); stop <- os.Interrupt }()
	<-stop
}
