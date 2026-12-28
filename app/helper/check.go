package main

import (
	"encoding/json"
	"fmt"
	"net"
	"slices"
	"strings"
)

var (
	sections  = []string{"log", "stats", "policy", "metrics", "inbounds", "dns", "outbounds", "routing", "observatory", "fakedns"}
	inKinds   = []string{"mixed", "tun"}
	outKinds  = []string{"vless", "vmess", "trojan", "shadowsocks", "hysteria", "wireguard", "socks", "freedom", "blackhole", "dns", "loopback"}
	ruleKeys  = []string{"type", "domain", "ip", "port", "network", "inboundTag", "outboundTag", "balancerTag", "process", "user", "protocol"}
	routeKeys = []string{"domainStrategy", "rules", "balancers"}
	wgKeys    = []string{"secretKey", "address", "mtu", "noKernelTun", "peers"}
	tunKeys   = []string{"name", "mtu", "gateway", "dns", "autoSystemRoutingTable", "autoOutboundsInterface", "autoSystemWfpBlockLeak"}
)

// check lets through only what the app's own configurations contain. Xray runs with full rights here, so nothing in
// a configuration may name a file, a script or a program to talk to.
func check(raw json.RawMessage) error {
	var c map[string]any
	if err := json.Unmarshal(raw, &c); err != nil {
		return fmt.Errorf("the configuration could not be read")
	}
	for k := range c {
		if !slices.Contains(sections, k) {
			return refused(k)
		}
	}
	if l, ok := c["log"].(map[string]any); !ok || l["access"] != "none" || l["error"] != nil {
		return refused("log")
	}
	if m, ok := c["metrics"].(map[string]any); !ok || !local(m["listen"], false) {
		return refused("metrics")
	}
	for _, x := range list(c["inbounds"]) {
		i, _ := x.(map[string]any)
		p, _ := i["protocol"].(string)
		if !slices.Contains(inKinds, p) || p == "mixed" && !local(i["listen"], true) || i["streamSettings"] != nil {
			return refused("inbound " + p)
		}
		if s, _ := i["settings"].(map[string]any); p == "tun" {
			for k := range s {
				if !slices.Contains(tunKeys, k) {
					return refused(k)
				}
			}
		}
	}
	for _, x := range list(c["outbounds"]) {
		o, _ := x.(map[string]any)
		if p, _ := o["protocol"].(string); !slices.Contains(outKinds, p) {
			return refused("outbound " + p)
		} else if s, _ := o["settings"].(map[string]any); p == "wireguard" {
			if s["noKernelTun"] != true { // or Xray would make a network adapter of its own
				return refused("adapter")
			}
			for k := range s {
				if !slices.Contains(wgKeys, k) {
					return refused(k)
				}
			}
		}
	}
	for _, x := range list(c["fakedns"]) { // stand-in addresses for .onion names
		m, _ := x.(map[string]any)
		for k := range m {
			if k != "ipPool" && k != "poolSize" {
				return refused(k)
			}
		}
	}
	for _, x := range list(c["outbounds"]) { // only the doors of acclinevpn-side, on this computer, and Tor's door on a server
		o, _ := x.(map[string]any)
		if o["protocol"] != "socks" {
			continue
		}
		s, _ := o["settings"].(map[string]any)
		for _, v := range list(s["servers"]) {
			if m, _ := v.(map[string]any); m["address"] != "127.0.0.1" && !(m["address"] == "onion.accline" && inside(o)) {
				return refused("socks")
			}
		}
	}
	r, _ := c["routing"].(map[string]any)
	for k := range r {
		if !slices.Contains(routeKeys, k) {
			return refused(k)
		}
	}
	for _, x := range list(r["rules"]) {
		m, _ := x.(map[string]any)
		for k := range m {
			if !slices.Contains(ruleKeys, k) {
				return refused(k)
			}
		}
	}
	return walk("", c)
}

// inside says whether an outbound goes only through one of the ways in to a server, never straight to the network.
func inside(o map[string]any) bool {
	ss, _ := o["streamSettings"].(map[string]any)
	so, _ := ss["sockopt"].(map[string]any)
	p, _ := so["dialerProxy"].(string)
	return strings.HasPrefix(p, "in-")
}

func refused(what string) error { return fmt.Errorf("not allowed in a configuration: %s", what) }
func list(v any) []any          { l, _ := v.([]any); return l }
func local(v any, lan bool) bool {
	s, _ := v.(string)
	if h, _, err := net.SplitHostPort(s); err == nil {
		s = h
	}
	return s == "127.0.0.1" || lan && s == "0.0.0.0"
}

func walk(key string, v any) error {
	switch x := v.(type) {
	case map[string]any:
		for k, e := range x {
			if l := strings.ToLower(k); strings.Contains(l, "file") || strings.Contains(l, "keylog") || strings.Contains(l, "webhook") || strings.Contains(l, "lua") {
				return refused(k)
			}
			if err := walk(k, e); err != nil {
				return err
			}
		}
	case []any:
		for _, e := range x {
			if err := walk(key, e); err != nil {
				return err
			}
		}
	case string:
		if l := strings.ToLower(x); strings.HasPrefix(l, "ext:") || strings.HasPrefix(l, "ext-") || strings.HasPrefix(l, "unix:") || strings.HasPrefix(l, "file:") || strings.HasPrefix(l, "env:") || strings.Contains(x, "\x00") {
			return refused(x)
		}
		if (key == "address" || key == "listen" || key == "dest" || key == "redirect") && (strings.HasPrefix(x, "/") || strings.HasPrefix(x, "@")) {
			return refused(x)
		}
	}
	return nil
}

// sideServer is what acclinevpn-side is told. Reading it into this and writing it out again leaves nothing else in it.
type sideServer struct {
	Listen int    `json:"listen"`
	Pass   string `json:"pass"`
	Kind   string `json:"kind"`
	Host   string `json:"host"`
	Port   int    `json:"port"`
	User   string `json:"user"`
	Secret string `json:"secret"`
	SNI    string `json:"sni"`
	Pin    string `json:"pin"`
	FP     string `json:"fp"`
}

func checkSide(l []sideServer) error {
	for _, s := range l {
		if !slices.Contains([]string{"tuic", "anytls", "mieru"}, s.Kind) || s.Listen < 1024 || s.Listen > 65535 || s.Port < 1 || s.Port > 65535 || s.Pass == "" || s.Host == "" || strings.ContainsAny(s.Host, "/@ ") {
			return refused("side " + s.Kind)
		}
	}
	return nil
}
