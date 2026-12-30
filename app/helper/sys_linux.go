package main

import (
	"encoding/json"
	"fmt"
	"net"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"strings"
	"syscall"
	"time"
)

// Xray and the program beside it run as root with this group of their own, so the kill switch can tell their
// connections from everybody else's. The group needs no entry in /etc/group.
const ours = 47811

// mark is put on the helper's own connections, for the same reason.
const mark = 0x4acc

// link is the VPN's network card (see ../src/engine.js).
const link = "Traverse"

func quiet(c *exec.Cmd) {
	if os.Geteuid() == 0 {
		c.SysProcAttr = &syscall.SysProcAttr{Credential: &syscall.Credential{Uid: 0, Gid: ours}}
	}
}
func terminate(p *os.Process) { p.Signal(syscall.SIGTERM) }
func onQuit(f func()) {
	c := make(chan os.Signal, 1)
	signal.Notify(c, syscall.SIGTERM, syscall.SIGINT)
	go func() { <-c; f() }()
}

var six = "/proc/sys/net/ipv6/conf/default/disable_ipv6"

// adapt takes IPv6 out of the VPN's card where this computer has it switched off: Linux then refuses the address, and
// nothing would connect. Without IPv6 nothing can go around the VPN that way either.
func adapt(raw []byte) []byte {
	if b, err := os.ReadFile(six); err == nil && strings.TrimSpace(string(b)) == "0" {
		return raw
	}
	var c map[string]any
	if json.Unmarshal(raw, &c) != nil {
		return raw
	}
	in, _ := c["inbounds"].([]any)
	for _, i := range in {
		m, _ := i.(map[string]any)
		if m["protocol"] != "tun" {
			continue
		}
		set, _ := m["settings"].(map[string]any)
		for _, k := range []string{"gateway", "autoSystemRoutingTable", "dns"} {
			l, ok := set[k].([]any)
			if !ok {
				continue
			}
			four := []any{}
			for _, v := range l {
				if s, _ := v.(string); !strings.Contains(s, ":") {
					four = append(four, v)
				}
			}
			set[k] = four
		}
	}
	out, err := json.Marshal(c)
	if err != nil {
		return raw
	}
	return out
}

// These are variables so that the tests can run without rights.
var fence, resolver = nftFence, setResolver

// rules is the kill switch: only the VPN, this computer itself, the local network and the VPN's own programs may send.
// Name lookups are refused on the local network, or the router would learn every site. It lives in a table of its own,
// which touches no other firewall and is gone after a restart.
func rules() string {
	const local = `ip daddr { 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16, 100.64.0.0/10, 169.254.0.0/16, 224.0.0.0/4, 255.255.255.255 } accept
		ip6 daddr { fe80::/10, fc00::/7, ff00::/8 } accept`
	chain := func(hook, extra string) string {
		return `chain ` + hook + ` {
		type filter hook ` + hook + ` priority -5; policy accept;
		` + extra + `
		oifname "` + link + `" accept
		meta l4proto { tcp, udp } th dport { 53, 853 } reject
		` + local + `
		reject
	}
	`
	}
	return `table inet acclinevpn
delete table inet acclinevpn
table inet acclinevpn {
	` + chain("output", fmt.Sprintf(`oifname "lo" accept
		meta skgid %d accept
		meta mark %#x accept
		udp sport 68 udp dport 67 accept
		udp sport 546 udp dport 547 accept
		icmpv6 type { nd-neighbor-solicit, nd-neighbor-advert, nd-router-solicit, nd-router-advert, mld-listener-report, mld2-listener-report } accept`, ours, mark)) +
		chain("forward", `iifname "`+link+`" accept`) + `}
`
}

func nft(input string) error {
	c := exec.Command("nft", "-f", "-")
	c.Stdin = strings.NewReader(input)
	if out, err := c.CombinedOutput(); err != nil {
		if s := strings.TrimSpace(string(out)); s != "" {
			return fmt.Errorf("nft: %s", s)
		}
		return fmt.Errorf("nft: %w", err)
	}
	return nil
}

func nftFence(on bool) error {
	if on {
		return nft(rules())
	}
	return nft("table inet acclinevpn\ndelete table inet acclinevpn\n")
}

func blackhole(on bool) error { return fence(on) }

// What was there before, to be put back.
type before struct {
	Resolved bool              `json:"resolved"`
	Link     string            `json:"link"` // where /etc/resolv.conf pointed
	Text     []byte            `json:"text"`
	RP       map[string]string `json:"rp"`
}

var etc, sys = "/etc/resolv.conf", "/proc/sys/net/ipv4/conf"

func run(name string, a ...string) error { return exec.Command(name, a...).Run() }

// viaResolved tells whether programs ask systemd-resolved, which then has to be told about the VPN's card.
func viaResolved() bool {
	b, err := os.ReadFile(etc)
	return err == nil && strings.Contains(string(b), "nameserver 127.0.0.53") && run("resolvectl", "status") == nil
}

// setResolver sends every name lookup through the VPN. It also makes the check of where answers come from a loose one
// where it was strict, or the VPN's own answers from the network card would be thrown away.
func setResolver(dir, ip string) {
	f := filepath.Join(dir, "dns.json")
	var old before
	if b, err := os.ReadFile(f); err != nil || json.Unmarshal(b, &old) != nil {
		old = before{Resolved: viaResolved(), RP: map[string]string{}}
		if !old.Resolved {
			old.Link, _ = os.Readlink(etc)
			old.Text, _ = os.ReadFile(etc)
		}
		all, _ := filepath.Glob(filepath.Join(sys, "*", "rp_filter"))
		for _, p := range all {
			if v, err := os.ReadFile(p); err == nil && strings.TrimSpace(string(v)) == "1" {
				old.RP[p] = "1"
			}
		}
		b, _ := json.Marshal(old)
		if os.WriteFile(f, b, 0o600) != nil {
			return
		}
	}
	for p := range old.RP {
		os.WriteFile(p, []byte("2"), 0o644)
	}
	if old.Resolved {
		run("resolvectl", "dns", link, ip)
		run("resolvectl", "domain", link, "~.")
		run("resolvectl", "default-route", link, "yes")
		run("resolvectl", "flush-caches")
		return
	}
	if old.Link != "" {
		os.Remove(etc) // writing through the link would change the file that the network manager keeps
	}
	os.WriteFile(etc, []byte("# AcclineVPN is on. The earlier file comes back when it is off.\nnameserver "+ip+"\n"), 0o644)
}

func setDNS(dir, ip string) { resolver(dir, ip) }

func restoreDNS(dir string) {
	f := filepath.Join(dir, "dns.json")
	b, err := os.ReadFile(f)
	if err != nil {
		return
	}
	var old before
	if json.Unmarshal(b, &old) == nil {
		for p, v := range old.RP {
			os.WriteFile(p, []byte(v), 0o644)
		}
		switch {
		case old.Resolved:
			run("resolvectl", "revert", link) // fails when the card is gone already, and its settings with it
			run("resolvectl", "flush-caches")
		case old.Link != "":
			os.Remove(etc)
			os.Symlink(old.Link, etc)
		case old.Text != nil:
			os.WriteFile(etc, old.Text, 0o644)
		}
	}
	os.Remove(f)
}

// physical is the network card that leads to the internet, the VPN's own left out.
func physical() string {
	b, _ := os.ReadFile("/proc/net/route")
	for _, l := range strings.Split(string(b), "\n") {
		f := strings.Fields(l)
		if len(f) > 7 && f[1] == "00000000" && f[7] == "00000000" && f[0] != link && !strings.HasPrefix(f[0], "tun") && !strings.HasPrefix(f[0], "wg") {
			return f[0]
		}
	}
	return ""
}

func outside() *net.Dialer {
	d, card := &net.Dialer{Timeout: 3 * time.Second}, physical()
	d.Control = func(_, _ string, c syscall.RawConn) error {
		var e error
		c.Control(func(fd uintptr) {
			if os.Geteuid() != 0 {
				return
			}
			if e = syscall.SetsockoptInt(int(fd), syscall.SOL_SOCKET, syscall.SO_MARK, mark); e == nil && card != "" {
				e = syscall.BindToDevice(int(fd), card)
			}
		})
		return e
	}
	return d
}

var upstreams = "/run/systemd/resolve/resolv.conf"

// upstream is the name server this computer used before the VPN: see names.go.
func upstream(dir, vpn string) string {
	var old before
	if b, err := os.ReadFile(filepath.Join(dir, "dns.json")); err == nil && json.Unmarshal(b, &old) == nil && len(old.Text) > 0 {
		if s := firstOutside(string(old.Text), vpn); s != "" {
			return s
		}
	}
	for _, f := range []string{upstreams, etc} {
		if b, err := os.ReadFile(f); err == nil {
			if s := firstOutside(string(b), vpn); s != "" {
				return s
			}
		}
	}
	return public(vpn)
}
