package main

import (
	"context"
	"encoding/json"
	"io"
	"maps"
	"net"
	"net/http"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"
)

// Can people in Iran reach a location? check-host.net has computers in many countries, Iran among them, and lets anyone
// ask them to open a port. The admin starts this; the address and the ports of that location are all it is told.
var checkHost = "https://check-host.net"
var checkWait = 1500 * time.Millisecond

type seenFrom struct {
	Port    int `json:"port"`
	Iran    int `json:"iran"` // how many got through
	IranAll int `json:"iranAll"`
	Else    int `json:"else"`
	ElseAll int `json:"elseAll"`
}

func askCheckHost(ctx context.Context, path string, out any) error {
	q, err := http.NewRequestWithContext(ctx, "GET", checkHost+path, nil)
	if err != nil {
		return err
	}
	q.Header.Set("Accept", "application/json")
	r, err := http.DefaultClient.Do(q)
	if err != nil {
		return err
	}
	defer r.Body.Close()
	if r.StatusCode != 200 {
		return bad("check-host.net did not answer. Try again in a few minutes.")
	}
	return json.NewDecoder(io.LimitReader(r.Body, 1<<20)).Decode(out)
}

func (a *App) fromIran(r *http.Request) (any, error) {
	v, err := a.st.Server(id(r))
	if err != nil {
		return nil, err
	}
	addr := v.Addr
	if ip := net.ParseIP(addr); addr == "" || ip != nil && (ip.IsPrivate() || ip.IsLoopback()) {
		return nil, bad("This location has no public address")
	}
	ports := []int{}
	for _, i := range a.st.Inbounds() {
		if i.Server != v.ID || !i.Enabled {
			continue
		}
		t, _ := i.ports()
		for _, p := range t {
			if !slices.Contains(ports, p) {
				ports = append(ports, p)
			}
		}
	}
	if len(ports) == 0 {
		return nil, bad("No connection of this location uses a TCP port of its own")
	}
	ports = ports[:min(len(ports), 6)]
	ctx, stop := context.WithTimeout(r.Context(), 40*time.Second)
	defer stop()
	var all struct {
		Nodes map[string]struct {
			Location []string `json:"location"`
		} `json:"nodes"`
	}
	if err := askCheckHost(ctx, "/nodes/hosts", &all); err != nil {
		return nil, bad("check-host.net did not answer. Try again in a few minutes.")
	}
	iran, other := map[string]bool{}, 0
	q := url.Values{}
	for _, n := range slices.Sorted(maps.Keys(all.Nodes)) {
		if l := all.Nodes[n].Location; len(l) > 0 && strings.EqualFold(l[0], "ir") && len(iran) < 6 {
			iran[n] = true
			q.Add("node", n)
		} else if len(l) > 0 && slices.Contains([]string{"de", "nl", "fr", "us", "fi"}, strings.ToLower(l[0])) && other < 3 {
			other++
			q.Add("node", n)
		}
	}
	if len(iran) == 0 {
		return nil, bad("check-host.net has no computer in Iran online now")
	}
	out := make([]seenFrom, len(ports))
	var wg sync.WaitGroup
	for k, p := range ports {
		out[k].Port = p
		wg.Add(1)
		go func() {
			defer wg.Done()
			select { // not all at once, out of courtesy
			case <-time.After(time.Duration(k) * checkWait / 2):
			case <-ctx.Done():
				return
			}
			one := url.Values{"host": {net.JoinHostPort(addr, strconv.Itoa(p))}, "node": q["node"]}
			var s struct {
				ID string `json:"request_id"`
			}
			if askCheckHost(ctx, "/check-tcp?"+one.Encode(), &s) != nil || s.ID == "" {
				return
			}
			res := map[string][]map[string]any{}
			for range 9 {
				select {
				case <-time.After(checkWait):
				case <-ctx.Done():
					return
				}
				clear(res)
				if askCheckHost(ctx, "/check-result/"+url.PathEscape(s.ID), &res) != nil {
					continue
				}
				if left := len(q["node"]) - len(slices.DeleteFunc(slices.Collect(maps.Values(res)), func(l []map[string]any) bool { return len(l) == 0 })); left <= 0 {
					break
				}
			}
			for n, l := range res {
				if len(l) == 0 {
					continue
				}
				_, up := l[0]["time"]
				if iran[n] {
					out[k].IranAll++
					if up {
						out[k].Iran++
					}
				} else {
					out[k].ElseAll++
					if up {
						out[k].Else++
					}
				}
			}
		}()
	}
	wg.Wait()
	slices.SortFunc(out, func(x, y seenFrom) int { return x.Port - y.Port })
	return M{"ports": out, "verdict": verdict(out), "cdn": v.TunnelMode != "off" || v.ArvanHost != ""}, nil
}

// verdict sums it up: "open", "some" (part of the ports or networks), "closed" (from Iran only), "down" (from everywhere) or "unknown".
func verdict(l []seenFrom) string {
	ir, irAll, el, elAll := 0, 0, 0, 0
	for _, s := range l {
		ir, irAll, el, elAll = ir+s.Iran, irAll+s.IranAll, el+s.Else, elAll+s.ElseAll
	}
	switch {
	case irAll == 0:
		return "unknown"
	case ir == 0 && el == 0 && elAll > 0:
		return "down"
	case ir == 0:
		return "closed"
	case float64(ir) < 0.8*float64(irAll):
		return "some"
	}
	return "open"
}
