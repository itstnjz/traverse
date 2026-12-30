package main

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestDirectNames(t *testing.T) {
	raw := []byte(`{"dns":{"tag":"dns","servers":["https://1.1.1.1/dns-query",{"address":"localhost","domains":["regexp:\\.ir$"]}]},"routing":{"rules":[{"type":"field","outboundTag":"px-0"}]},
	"outbounds":[{"settings":{"vnext":[{"address":"A.example.com"}]}},{"settings":{"servers":[{"address":"127.0.0.1"}]}},{"settings":{"peers":[{"endpoint":"wg.example.net:51820"}],"address":["10.0.0.2/32"]}},{"settings":{"address":"onion.accline"}}]}`)
	var c struct {
		DNS     struct{ Servers []any }
		Routing struct{ Rules []map[string]any }
	}
	got := direct(raw, []sideServer{{Host: "side.example.org"}, {Host: "1.2.3.4"}}, "192.168.1.1")
	if err := json.Unmarshal(got, &c); err != nil {
		t.Fatal(err)
	}
	s, _ := json.Marshal(c.DNS.Servers)
	if want := `["https://1.1.1.1/dns-query",{"address":"192.168.1.1","domains":["regexp:\\.ir$"]},{"address":"192.168.1.1","domains":["full:a.example.com","full:side.example.org","full:wg.example.net"],"skipFallback":true}]`; string(s) != want {
		t.Fatalf("name servers:\n%s", s)
	}
	if len(c.Routing.Rules) != 2 || c.Routing.Rules[0]["outboundTag"] != "direct" {
		t.Fatal("that name server is asked outside the VPN, before any other rule", c.Routing.Rules)
	}
	if string(direct(raw, nil, "")) != string(raw) {
		t.Fatal("no change where the computer finds the names itself")
	}
	plain := []byte(`{"dns":{"servers":["1.1.1.1"]},"routing":{"rules":[]},"outbounds":[{"settings":{"vnext":[{"address":"9.8.7.6"}]}}]}`)
	if string(direct(plain, nil, "192.168.1.1")) != string(plain) {
		t.Fatal("servers known by address need nothing")
	}
}

func TestNameServerBefore(t *testing.T) {
	for _, c := range [][2]string{
		{"# x\nnameserver 127.0.0.53\nnameserver 1.1.1.1\nnameserver 10.0.0.2\n", "10.0.0.2"},
		{"resolver #1\n  nameserver[0] : 1.1.1.1\nresolver #2\n  nameserver[0] : fe80::1\n  nameserver[1] : 192.168.8.1\n", "192.168.8.1"},
		{"nameserver 1.1.1.1\n", ""},
	} {
		if got := firstOutside(c[0], "1.1.1.1"); got != c[1] {
			t.Errorf("%q: %q", c[0], got)
		}
	}
	if strings.Count(public("8.8.8.8"), "9") == 0 {
		t.Error("never the VPN's own")
	}
}
