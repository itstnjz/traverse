package main

// ArvanCloud is a second CDN beside Cloudflare. It reaches a server directly, on the panel's (or a location's) public port, so
// nothing has to run here: requests for the chosen name are passed to the connections, and nothing else is answered under it.

import (
	"bytes"
	"cmp"
	"context"
	"crypto/tls"
	"crypto/x509"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"strings"
	"time"
)

var arvanAPI = "https://napi.arvancloud.ir/cdn/4.0"

func hostOnly(h string) string {
	if x, _, err := net.SplitHostPort(h); err == nil {
		h = x
	}
	return strings.ToLower(strings.TrimSuffix(h, "."))
}

// arvanProof is the page that tells this panel, and nobody else, that a request really arrived.
func arvanProof(v *Server, base string) string {
	return "/" + sha("arvan" + cmp.Or(v.Token, base) + v.ArvanHost)[:32]
}

// arvanDoor answers for the name at ArvanCloud, on the port that other things use too.
func arvanDoor(get func() (host, proof string), routes func() []route, subs, next http.Handler) http.Handler {
	edge := edgeRouter(routes, subs)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		host, proof := get()
		if host == "" || hostOnly(r.Host) != host {
			next.ServeHTTP(w, r)
			return
		}
		if r.URL.Path == proof {
			w.Header().Set("Cache-Control", "no-store")
			io.WriteString(w, proof[1:])
			return
		}
		ip, _, _ := net.SplitHostPort(r.RemoteAddr)
		first, _, _ := strings.Cut(r.Header.Get("X-Forwarded-For"), ",")
		for _, x := range []string{first, r.Header.Get("X-Real-Ip"), r.Header.Get("Ar-Real-Ip")} {
			if x = strings.TrimSpace(x); net.ParseIP(x) != nil {
				ip = x
			}
		}
		r = r.Clone(r.Context())
		r.Header.Set("CF-Connecting-IP", ip) // where the rest of the panel and Xray look for the visitor's address
		edge.ServeHTTP(w, r)
	})
}

func arvanCall(key, method, path string, in, out any) (int, error) {
	var b io.Reader
	if in != nil {
		j, _ := json.Marshal(in)
		b = bytes.NewReader(j)
	}
	ctx, stop := context.WithTimeout(context.Background(), 20*time.Second)
	defer stop()
	q, err := http.NewRequestWithContext(ctx, method, arvanAPI+path, b)
	if err != nil {
		return 0, err
	}
	key = strings.TrimSpace(key)
	if !strings.HasPrefix(strings.ToLower(key), "apikey ") {
		key = "Apikey " + key
	}
	q.Header.Set("Authorization", key)
	q.Header.Set("Accept", "application/json")
	q.Header.Set("Content-Type", "application/json")
	r, err := http.DefaultClient.Do(q)
	if err != nil {
		return 0, bad("ArvanCloud could not be reached: %v", errors.Unwrap(err))
	}
	defer r.Body.Close()
	raw, _ := io.ReadAll(io.LimitReader(r.Body, 4<<20))
	if r.StatusCode >= 300 {
		var e struct {
			Message string              `json:"message"`
			Errors  map[string][]string `json:"errors"`
		}
		json.Unmarshal(raw, &e)
		for _, l := range e.Errors {
			if len(l) > 0 {
				e.Message = l[0]
			}
		}
		return r.StatusCode, bad("ArvanCloud answered: %s", cmp.Or(e.Message, r.Status))
	}
	if out != nil {
		return r.StatusCode, json.Unmarshal(raw, out)
	}
	return r.StatusCode, nil
}

// arvanRecord makes ArvanCloud send the name's visitors to ip and port, or changes the record that is there already.
func arvanRecord(key, host, ip string, port int) error {
	domain, name := "", ""
	for d := host; strings.Count(d, ".") > 0; _, d, _ = strings.Cut(d, ".") {
		code, err := arvanCall(key, "GET", "/domains/"+url.PathEscape(d), nil, nil)
		if err == nil {
			domain, name = d, cmp.Or(strings.TrimSuffix(strings.TrimSuffix(host, d), "."), "@")
			break
		}
		if code == 401 || code == 403 && d == host {
			return bad("ArvanCloud does not accept this API key")
		}
		if code == 0 {
			return err
		}
	}
	if domain == "" {
		return bad("%s is not among the domains of this ArvanCloud account; add the domain there first", host)
	}
	var l struct {
		Data []struct {
			ID, Type, Name string
		} `json:"data"`
	}
	if _, err := arvanCall(key, "GET", "/domains/"+domain+"/dns-records?per_page=100&search="+url.QueryEscape(name), nil, &l); err != nil {
		return err
	}
	rec := M{"type": "A", "name": name, "ttl": 120, "cloud": true, "upstream_https": "https", // or the way to this server would be open to read
		"value":          []M{{"ip": ip, "port": port, "weight": nil, "country": ""}},
		"ip_filter_mode": M{"count": "single", "order": "none", "geo_filter": "none"}}
	for _, x := range l.Data {
		if x.Name != name || !strings.EqualFold(x.Type, "a") && !strings.EqualFold(x.Type, "aaaa") && !strings.EqualFold(x.Type, "cname") && !strings.EqualFold(x.Type, "aname") {
			continue
		}
		if !strings.EqualFold(x.Type, "a") {
			return bad("%s already has a %s record at ArvanCloud; remove it there first or choose another name", host, strings.ToUpper(x.Type))
		}
		_, err := arvanCall(key, "PUT", "/domains/"+domain+"/dns-records/"+url.PathEscape(x.ID), rec, nil)
		return err
	}
	_, err := arvanCall(key, "POST", "/domains/"+domain+"/dns-records", rec, nil)
	return err
}

func (a *App) saveArvan(r *http.Request) (any, error) {
	var b struct{ Host, Key string }
	if err := body(r, &b); err != nil {
		return nil, err
	}
	v, err := a.st.Server(id(r))
	if err != nil {
		return nil, err
	}
	host, key := strings.ToLower(strings.TrimSpace(b.Host)), strings.TrimSpace(b.Key)
	s := a.st.Settings()
	switch {
	case host == "":
		key = ""
	case !hostNameRe.MatchString(host):
		return nil, bad("enter a name such as cdn.example.com")
	case host == strings.ToLower(v.Addr) || host == strings.ToLower(s.ServerAddr) || host == s.SubHost || host == v.TunnelHost:
		return nil, bad("%s is already in use for something else; choose another name under your domain", host)
	}
	for _, o := range a.st.Servers() {
		if o.ID != v.ID && host != "" && o.ArvanHost == host {
			return nil, bad("%s already uses this name", o.Name)
		}
	}
	if x := a.remote(v.ID); host != "" && x != nil {
		x.smu.RLock()
		old := !x.seen.IsZero() && !atLeast(x.last.App, 2, 18)
		x.smu.RUnlock()
		if old {
			return nil, bad("update AcclineVPN on %s first: run \"sudo acclinevpn update\" there", v.Name)
		}
	}
	if key == "" && host != "" {
		key = v.ArvanKey
	}
	if host != "" && b.Key != "" { // without a key the record is made by hand
		ip := net.ParseIP(v.Addr)
		if ip == nil {
			l, _ := net.LookupIP(v.Addr)
			for _, x := range l {
				if x.To4() != nil {
					ip = x
				}
			}
		}
		if ip == nil {
			return nil, bad("the address of %s could not be looked up", v.Name)
		}
		if err := arvanRecord(key, host, ip.String(), v.Port); err != nil {
			return nil, err
		}
	}
	if v.ID == 0 {
		_, err = a.changeSettings(func(n *Settings) error { n.ArvanHost, n.ArvanKey = host, key; return nil })
		return nil, err
	}
	if err := a.st.EditServer(v.ID, func(x *Server) error { x.ArvanHost, x.ArvanKey = host, key; return nil }); err != nil {
		return nil, err
	}
	return nil, a.syncRemote(v.ID, false, false, true)
}

// checkArvan opens the name the way a customer's app would, and says in plain words what is missing.
func (a *App) checkArvan(r *http.Request) (any, error) {
	v, err := a.st.Server(id(r))
	if err != nil {
		return nil, err
	}
	if v.ArvanHost == "" {
		return nil, bad("ArvanCloud is not set up here")
	}
	no := func(why string) (any, error) { return M{"ok": false, "why": why}, nil }
	proof := arvanProof(v, a.st.Settings().BasePath)
	c := http.Client{Timeout: 20 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }, Transport: &http.Transport{DisableKeepAlives: true}}
	q, err := c.Get("https://" + v.ArvanHost + proof)
	if err != nil {
		var dns *net.DNSError
		var ca x509.UnknownAuthorityError
		var name x509.HostnameError
		var alert tls.AlertError
		var rec tls.RecordHeaderError
		switch {
		case errors.As(err, &dns):
			return no("dns")
		case errors.As(err, &ca), errors.As(err, &name), errors.As(err, &alert), errors.As(err, &rec):
			return no("https")
		}
		return no("reach")
	}
	defer q.Body.Close()
	b, _ := io.ReadAll(io.LimitReader(q.Body, 4096))
	switch {
	case string(b) == proof[1:]:
		return M{"ok": true}, nil
	case q.StatusCode >= 500:
		return no("origin")
	case q.StatusCode >= 300 && q.StatusCode < 400:
		return no("redirect")
	}
	return M{"ok": false, "why": "other", "status": fmt.Sprint(q.StatusCode)}, nil
}
