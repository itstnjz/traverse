package main

import (
	"encoding/json"
	"net"
	"sort"
	"strings"
)

// A server known by its name, as behind a CDN, has to be found while the VPN already takes every lookup of the
// computer: the question would go through the VPN, which cannot open until it is answered. So on Linux and the Mac
// those names are asked at the name server that the computer used before, outside the VPN. Every other name still
// goes through it.

// direct returns the configuration with that rule in it. up is the name server to ask, "" for no change.
func direct(raw []byte, side []sideServer, up string) []byte {
	if up == "" {
		return raw
	}
	var c map[string]any
	if json.Unmarshal(raw, &c) != nil {
		return raw
	}
	dns, _ := c["dns"].(map[string]any)
	routing, _ := c["routing"].(map[string]any)
	if dns == nil || routing == nil {
		return raw
	}
	servers, _ := dns["servers"].([]any)
	changed := false
	// "The computer's own name server" would be the VPN again from here on.
	for i, s := range servers {
		if m, ok := s.(map[string]any); ok && m["address"] == "localhost" {
			m["address"], changed = up, true
		} else if s == "localhost" {
			servers[i], changed = up, true
		}
	}
	names := map[string]bool{}
	add := func(v any) {
		s, _ := v.(string)
		if h, _, err := net.SplitHostPort(s); err == nil { // a WireGuard endpoint
			s = h
		}
		s = strings.ToLower(strings.TrimSuffix(strings.Trim(s, "[]"), "."))
		if s != "" && s != "localhost" && strings.Contains(s, ".") && net.ParseIP(s) == nil && !strings.HasSuffix(s, ".accline") && !strings.HasSuffix(s, ".onion") {
			names[s] = true
		}
	}
	var walk func(any)
	walk = func(v any) {
		switch x := v.(type) {
		case map[string]any:
			add(x["address"]) // not every "address" is a name: the others are IP addresses, which add leaves out
			add(x["endpoint"])
			for _, y := range x {
				walk(y)
			}
		case []any:
			for _, y := range x {
				walk(y)
			}
		}
	}
	walk(c["outbounds"])
	for _, s := range side {
		add(s.Host)
	}
	if len(names) > 0 {
		l := []string{}
		for n := range names {
			l = append(l, "full:"+n)
		}
		sort.Strings(l)
		servers = append(servers, map[string]any{"address": up, "domains": l, "skipFallback": true})
		changed = true
	}
	if !changed {
		return raw
	}
	dns["servers"] = servers
	rules, _ := routing["rules"].([]any)
	routing["rules"] = append([]any{map[string]any{"type": "field", "inboundTag": []any{dns["tag"]}, "ip": []any{up}, "port": "53", "outboundTag": "direct"}}, rules...)
	out, err := json.Marshal(c)
	if err != nil {
		return raw
	}
	return out
}

// firstOutside picks a name server from a list in the form of resolv.conf or of scutil: an IPv4 address that is
// neither this computer nor the one the VPN gives.
func firstOutside(text, vpn string) string {
	for _, l := range strings.Split(text, "\n") {
		f := strings.Fields(strings.Replace(l, " : ", " ", 1))
		if len(f) < 2 || !strings.HasPrefix(f[0], "nameserver") {
			continue
		}
		if ip := net.ParseIP(f[1]); ip != nil && ip.To4() != nil && !ip.IsLoopback() && f[1] != vpn {
			return f[1]
		}
	}
	return ""
}

// public is asked when the computer's own name server cannot be told.
func public(vpn string) string {
	if vpn == "8.8.8.8" {
		return "9.9.9.9"
	}
	return "8.8.8.8"
}
