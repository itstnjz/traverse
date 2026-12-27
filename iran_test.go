package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

func TestFromIran(t *testing.T) {
	blocked, asked := true, atomic.Int32{}
	h := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Accept") != "application/json" {
			t.Error("accept")
		}
		switch r.URL.Path {
		case "/nodes/hosts":
			w.Write([]byte(`{"nodes":{"ir1.x":{"location":["ir","Iran","Tehran"]},"ir2.x":{"location":["ir","Iran","Shiraz"]},"de1.x":{"location":["de","Germany","F"]},"jp1.x":{"location":["jp","Japan","T"]}}}`))
		case "/check-tcp":
			if q := r.URL.Query(); len(q["node"]) != 3 || !strings.HasPrefix(q.Get("host"), "203.0.113.9:") {
				t.Error(r.URL)
			}
			w.Write([]byte(`{"ok":1,"request_id":"ab1"}`))
		case "/check-result/ab1":
			if asked.Add(1) == 1 {
				w.Write([]byte(`{"ir1.x":null,"ir2.x":null,"de1.x":[{"time":0.1,"address":"203.0.113.9"}]}`))
				return
			}
			ir := `[{"time":0.2,"address":"203.0.113.9"}]`
			if blocked {
				ir = `[{"error":"Connection timed out"}]`
			}
			w.Write([]byte(`{"ir1.x":` + ir + `,"ir2.x":` + ir + `,"de1.x":[{"time":0.1,"address":"203.0.113.9"}]}`))
		}
	}))
	defer h.Close()
	defer func(a string, b time.Duration) { checkHost, checkWait = a, b }(checkHost, checkWait)
	checkHost, checkWait = h.URL, 5*time.Millisecond
	st, err := openStore(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	st.edit(func(d *Data) error {
		d.Settings.ServerAddr = "203.0.113.9"
		d.Inbounds = []*Inbound{{ID: 1, Kind: "reality", Port: 8444, Enabled: true}, {ID: 2, Kind: "hysteria2", Port: 443, Enabled: true}}
		return nil
	})
	a := &App{st: st}
	ask := func() (out struct {
		Ports   []seenFrom
		Verdict string
	}) {
		q := httptest.NewRequest("POST", "/", nil)
		q.SetPathValue("id", "0")
		x, err := a.fromIran(q)
		if err != nil {
			t.Fatal(err)
		}
		b, _ := json.Marshal(x)
		json.Unmarshal(b, &out)
		return
	}
	if r := ask(); r.Verdict != "closed" || len(r.Ports) != 1 || r.Ports[0] != (seenFrom{8444, 0, 2, 1, 1}) {
		t.Fatal(r)
	}
	blocked = false
	if r := ask(); r.Verdict != "open" || r.Ports[0].Iran != 2 {
		t.Fatal(r)
	}
	for want, l := range map[string]seenFrom{"down": {1, 0, 3, 0, 2}, "some": {1, 1, 3, 2, 2}, "unknown": {1, 0, 0, 2, 2}} {
		if got := verdict([]seenFrom{l}); got != want {
			t.Error(want, got)
		}
	}
}
