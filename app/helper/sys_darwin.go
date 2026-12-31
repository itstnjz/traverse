package main

import (
	"encoding/json"
	"net"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"time"
)

func quiet(*exec.Cmd)         {}
func terminate(p *os.Process) { p.Signal(syscall.SIGTERM) }
func onQuit(f func()) {
	c := make(chan os.Signal, 1)
	signal.Notify(c, syscall.SIGTERM, syscall.SIGINT)
	go func() { <-c; f() }()
}
func run(name string, a ...string) (string, error) {
	b, err := exec.Command(name, a...).CombinedOutput()
	return string(b), err
}

// blackholes covers the internet with routes one step wider than the VPN's own (MAC_ROUTES in ../src/engine.js). None
// begins at 0.0.0.0, because macOS would take that one for the default route.
func blackholes() [][]string {
	l := [][]string{{"-inet6", "2000::/3", "::1"}}
	for i := 0; i < 8; i++ {
		l = append(l, []string{"-inet", strconv.Itoa(1<<i) + ".0.0.0/" + strconv.Itoa(8-i), "127.0.0.1"})
	}
	return l
}

func blackhole(on bool) error {
	do := "delete"
	if on {
		do = "add"
	}
	var first error
	for _, r := range blackholes() {
		out, err := run("/sbin/route", "-n", do, r[0], "-net", r[1], r[2], "-blackhole")
		if on && r[0] == "-inet" && first == nil && (err != nil || strings.Contains(out, "not in table")) && !strings.Contains(out, "File exists") {
			first = &os.PathError{Op: "route", Path: r[1], Err: errOf(out, err)}
		}
	}
	return first
}

type text string

func (t text) Error() string { return string(t) }
func errOf(out string, err error) error {
	if s := strings.TrimSpace(out); s != "" {
		return text(s)
	}
	return err
}

func services() (l []string) {
	out, _ := run("/usr/sbin/networksetup", "-listallnetworkservices")
	for i, s := range strings.Split(out, "\n") {
		if s = strings.TrimSpace(s); i > 0 && s != "" && !strings.HasPrefix(s, "*") {
			l = append(l, s)
		}
	}
	return
}

// The Mac usually asks the router for names, and the router is on the local network, outside the VPN.
func setDNS(dir, ip string) {
	f := filepath.Join(dir, "dns.json")
	if _, err := os.Stat(f); err != nil {
		old := map[string][]string{}
		for _, s := range services() {
			out, _ := run("/usr/sbin/networksetup", "-getdnsservers", s)
			old[s] = nil
			for _, a := range strings.Fields(out) {
				if net.ParseIP(a) != nil {
					old[s] = append(old[s], a)
				}
			}
		}
		b, _ := json.Marshal(old)
		if os.WriteFile(f, b, 0o600) != nil {
			return
		}
	}
	for _, s := range services() {
		run("/usr/sbin/networksetup", "-setdnsservers", s, ip)
	}
	flush()
}
func restoreDNS(dir string) {
	f := filepath.Join(dir, "dns.json")
	b, err := os.ReadFile(f)
	if err != nil {
		return
	}
	old := map[string][]string{}
	json.Unmarshal(b, &old)
	for s, l := range old {
		if len(l) == 0 {
			l = []string{"Empty"}
		}
		run("/usr/sbin/networksetup", append([]string{"-setdnsservers", s}, l...)...)
	}
	os.Remove(f)
	os.Remove(filepath.Join(dir, "upstream"))
	flush()
}
func flush() {
	run("/usr/bin/dscacheutil", "-flushcache")
	run("/usr/bin/killall", "-HUP", "mDNSResponder")
}

func outside() *net.Dialer {
	d := &net.Dialer{Timeout: 3 * time.Second}
	out, _ := run("/usr/sbin/netstat", "-rn", "-f", "inet")
	for _, l := range strings.Split(out, "\n") {
		f := strings.Fields(l)
		if len(f) < 4 || f[0] != "default" || strings.HasPrefix(f[3], "utun") || strings.HasPrefix(f[3], "ipsec") {
			continue
		}
		if i, err := net.InterfaceByName(f[3]); err == nil {
			d.Control = func(_, _ string, c syscall.RawConn) error {
				var e error
				c.Control(func(fd uintptr) { e = syscall.SetsockoptInt(int(fd), syscall.IPPROTO_IP, 25, i.Index) }) // IP_BOUND_IF
				return e
			}
			break
		}
	}
	return d
}

// adapt fits a configuration to this computer. Nothing to do here.
func adapt(raw []byte) []byte { return raw }

// upstream is the name server this computer used before the VPN: see names.go. It is noted down before the VPN's own
// takes its place, for the starts that follow while the VPN is on.
func upstream(dir, vpn string) string {
	f := filepath.Join(dir, "upstream")
	if _, err := os.Stat(filepath.Join(dir, "dns.json")); err == nil { // the computer's name servers are the VPN's by now
		if b, err := os.ReadFile(f); err == nil && net.ParseIP(string(b)) != nil {
			return string(b)
		}
		return public(vpn)
	}
	out, _ := run("/usr/sbin/scutil", "--dns")
	s := firstOutside(out, vpn)
	if s == "" {
		s = public(vpn)
	}
	os.WriteFile(f, []byte(s), 0o600)
	return s
}
