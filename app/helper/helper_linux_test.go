package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

var blackholes []bool

// The tests of the helper run without rights: nothing on this computer is changed.
func init() {
	fence = func(on bool) error { blackholes = append(blackholes, on); return nil }
	resolver = func(string, string) {}
}

func TestResolvFile(t *testing.T) {
	d := t.TempDir()
	etc, sys = filepath.Join(d, "resolv.conf"), filepath.Join(d, "conf")
	defer func() { etc, sys = "/etc/resolv.conf", "/proc/sys/net/ipv4/conf" }()
	os.MkdirAll(filepath.Join(sys, "all"), 0o755)
	rp := filepath.Join(sys, "all", "rp_filter")
	os.WriteFile(rp, []byte("1\n"), 0o644)
	real := filepath.Join(d, "managed")
	os.WriteFile(real, []byte("nameserver 192.168.1.1\n"), 0o644)
	os.Symlink(real, etc)
	setResolver(d, "1.1.1.1")
	setResolver(d, "8.8.8.8") // a second connection must not take the first one's file for the person's own
	b, _ := os.ReadFile(etc)
	m, _ := os.ReadFile(real)
	v, _ := os.ReadFile(rp)
	if !strings.HasSuffix(string(b), "nameserver 8.8.8.8\n") || string(m) != "nameserver 192.168.1.1\n" || string(v) != "2" {
		t.Fatal(string(b), string(m), string(v))
	}
	restoreDNS(d)
	if to, _ := os.Readlink(etc); to != real {
		t.Fatal("link", to)
	}
	if v, _ = os.ReadFile(rp); string(v) != "1" {
		t.Fatal(string(v))
	}
	if _, err := os.Stat(filepath.Join(d, "dns.json")); err == nil {
		t.Fatal("kept")
	}
}

func TestRules(t *testing.T) {
	r := rules()
	for _, x := range []string{"meta skgid 47811 accept", `oifname "Traverse" accept`, "th dport { 53, 853 } reject", "chain forward"} {
		if !strings.Contains(r, x) {
			t.Fatal(x)
		}
	}
}

func TestNoIPv6(t *testing.T) {
	d := t.TempDir()
	was := six
	defer func() { six = was }()
	raw := []byte(`{"inbounds":[{"protocol":"tun","settings":{"gateway":["172.19.0.1/30","fdfe::1/126"],"autoSystemRoutingTable":["0.0.0.0/2","::/2"]}}]}`)
	six = filepath.Join(d, "none")
	if s := string(adapt(raw)); strings.Contains(s, ":/") || strings.Contains(s, "fdfe") || !strings.Contains(s, "0.0.0.0/2") {
		t.Fatal(s)
	}
	six = filepath.Join(d, "on")
	os.WriteFile(six, []byte("0\n"), 0o644)
	if string(adapt(raw)) != string(raw) {
		t.Fatal("changed")
	}
}
