package main

import (
	"net/http"
	"slices"
	"time"
)

// The support connection. On a restricted network a new customer cannot open their link, and without it they have no way
// through. So the AcclineVPN app brings a sign-in of its own to every location, because a network that blocks the main server
// blocks the link with it. It leads to subscriptions on this panel and nowhere else: whoever takes it out of the app gets no internet from it. Nothing it carries is billed to anyone.

const supportFile = "support.json" // no user's token has a dot in it

var supportKinds = []string{"flux", "reality", "hysteria2", "reality-xhttp", "vless-xhttp", "vless-ws", "vless-hu", "vless-grpc", "trojan-ws", "vmess-ws"}

// supportUser stands for everyone who signs in that way. The number 0 belongs to nobody.
func (s Settings) supportUser() *User {
	if s.SupportID == "" || s.NoSupport {
		return nil
	}
	return &User{UUID: s.SupportID, Name: "support", Enabled: true}
}

// supported adds that sign-in to the connections of a location. A bridge has none: it passes everything on to its exit.
func supported(s Settings, bridge bool, ins []*Inbound, users []*User, allow allowFunc) ([]*User, allowFunc) {
	x := s.supportUser()
	if x == nil || bridge {
		return users, allow
	}
	kind := map[int64]bool{}
	for _, i := range ins {
		kind[i.ID] = slices.Contains(supportKinds, i.Kind)
	}
	return append([]*User{x}, users...), func(u *User, i int64) bool {
		if u.ID == 0 {
			return kind[i]
		}
		return allow(u, i)
	}
}

// onlyInside blocks everything but the way to the panel. It stands right behind the rule that leads there.
func onlyInside(c M, s Settings) {
	if s.supportUser() == nil {
		return
	}
	r := c["routing"].(M)
	l := r["rules"].([]any)
	r["rules"] = slices.Insert(l, 1, any(M{"type": "field", "user": []string{userKey(0, "")}, "outboundTag": "block"}))
}

// supportLinks are the ways in, those that get through most networks first, and of each kind one for every location. The
// app keeps 40 of them.
func (a *App) supportLinks() []string {
	s, l := a.st.Settings(), []string{}
	x := s.supportUser()
	if x == nil {
		return l
	}
	all := slices.DeleteFunc(a.endpoints(x, true), func(e Endpoint) bool { return !slices.Contains(supportKinds, e.In.Kind) })
	slices.SortStableFunc(all, func(a, b Endpoint) int {
		return slices.Index(supportKinds, a.In.Kind) - slices.Index(supportKinds, b.In.Kind)
	})
	for _, e := range all {
		if e.Bridge || len(l) == 40 {
			continue
		}
		e.Name = "support"
		if e.In.Kind == "flux" {
			l = append(l, e.fluxLink(s.CDNAddrs))
		} else {
			l = append(l, e.Link())
		}
	}
	return l
}

func (a *App) serveSupport(w http.ResponseWriter) {
	w.Header().Set("Cache-Control", "no-store")
	reply(w, 200, M{"at": time.Now().Unix(), "links": a.supportLinks()})
}
