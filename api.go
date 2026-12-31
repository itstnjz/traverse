package main

import (
	"bytes"
	"cmp"
	"compress/gzip"
	"context"
	"crypto/rand"
	"embed"
	"encoding/base32"
	"encoding/json"
	"errors"
	"fmt"
	"hash/fnv"
	"io"
	"io/fs"
	"math/big"
	"mime"
	"net"
	"net/http"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"
)

//go:embed web/dist
var distFS embed.FS

//go:embed web/dist/qr.js
var qrJS string

var version = "2.36.0"

type handler func(r *http.Request) (any, error)

type httpErr struct {
	code int
	msg  string
}

func (e httpErr) Error() string    { return e.msg }
func bad(f string, a ...any) error { return httpErr{400, fmt.Sprintf(f, a...)} }

func body(r *http.Request, v any) error {
	if err := json.NewDecoder(http.MaxBytesReader(nil, r.Body, 2<<20)).Decode(v); err != nil {
		return bad("the request could not be read: %v", err)
	}
	return nil
}
func reply(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	json.NewEncoder(w).Encode(v)
}

// answer sends data that the panel asks for again and again: nothing at all when it is still the same, and packed when it is long.
func answer(w http.ResponseWriter, r *http.Request, v any) {
	b, err := json.Marshal(v)
	if err != nil {
		reply(w, 500, M{"error": err.Error()})
		return
	}
	h := fnv.New64a()
	h.Write(b)
	tag, head := `"`+strconv.FormatUint(h.Sum64(), 36)+`"`, w.Header()
	head.Set("Etag", tag)
	head.Set("Vary", "Accept-Encoding")
	if r.Header.Get("If-None-Match") == tag {
		w.WriteHeader(http.StatusNotModified)
		return
	}
	head.Set("Content-Type", "application/json")
	if len(b) > 1400 && strings.Contains(r.Header.Get("Accept-Encoding"), "gzip") {
		head.Set("Content-Encoding", "gzip")
		z, _ := gzip.NewWriterLevel(w, gzip.BestSpeed)
		z.Write(b)
		z.Close()
		return
	}
	w.Write(b)
}

// packed keeps the panel's own files as they are sent, so that each is packed only once.
var packed sync.Map // name -> packedFile

type packedFile struct {
	b, z []byte
	tag  string
}

// panelAsset sends a file of the panel. A browser that has it only asks whether it changed, and with ?v= it does not even ask.
func panelAsset(w http.ResponseWriter, r *http.Request, name string) {
	x, ok := packed.Load(name)
	if !ok {
		b, err := distFS.ReadFile("web/dist/assets/" + name)
		if err != nil {
			http.NotFound(w, r)
			return
		}
		f := packedFile{b: b, tag: `"` + sha(string(b))[:16] + `"`}
		if e := path.Ext(name); e == ".js" || e == ".css" || e == ".svg" {
			var o bytes.Buffer
			z, _ := gzip.NewWriterLevel(&o, gzip.BestCompression)
			z.Write(b)
			z.Close()
			f.z = o.Bytes()
		}
		packed.Store(name, f)
		x = f
	}
	f, h := x.(packedFile), w.Header()
	h.Set("Etag", f.tag)
	h.Set("Vary", "Accept-Encoding")
	h.Set("Cache-Control", "no-cache")
	if r.URL.Query().Has("v") || strings.HasSuffix(name, ".svg") || strings.HasSuffix(name, ".woff2") {
		h.Set("Cache-Control", "private, max-age=31536000, immutable")
	}
	if r.Header.Get("If-None-Match") == f.tag {
		w.WriteHeader(http.StatusNotModified)
		return
	}
	if t := mime.TypeByExtension(path.Ext(name)); t != "" {
		h.Set("Content-Type", t)
	}
	if f.z != nil && strings.Contains(r.Header.Get("Accept-Encoding"), "gzip") {
		h.Set("Content-Encoding", "gzip")
		w.Write(f.z)
		return
	}
	w.Write(f.b)
}

func (a *App) panel() http.Handler {
	a.rmu.RLock()
	h := a.proxy
	a.rmu.RUnlock()
	return h
}

// serveAPI runs one request of the panel and writes its answer.
func serveAPI(w http.ResponseWriter, r *http.Request, h handler) {
	v, err := h(r)
	if err != nil {
		code := 500
		var he httpErr
		if errors.As(err, &he) {
			code = he.code
		} else if errors.Is(err, errNotFound) {
			code = 404
		}
		reply(w, code, M{"error": err.Error()})
		return
	}
	if v == nil {
		v = M{"ok": true}
	}
	if r.Method == "GET" {
		answer(w, r, v)
		return
	}
	reply(w, 200, v)
}

// buildPanel registers the routes under the secret path. Called again when the path changes.
func (a *App) buildPanel() {
	base := "/" + a.st.Settings().BasePath
	m := http.NewServeMux()
	dist, _ := fs.Sub(distFS, "web/dist")
	files := http.StripPrefix(base, http.FileServerFS(dist))
	m.HandleFunc("GET "+base+"/", func(w http.ResponseWriter, r *http.Request) {
		if n, ok := strings.CutPrefix(r.URL.Path, base+"/assets/"); ok {
			panelAsset(w, r, n)
			return
		} else {
			w.Header().Set("Cache-Control", "no-store")
			if r.URL.Path != base+"/" {
				http.Redirect(w, r, base+"/", http.StatusFound)
				return
			}
		}
		files.ServeHTTP(w, r)
	})
	inner := http.NewServeMux() // the same requests without sign-in, for the assistant, which may only make some of them
	api := func(route string, sessionOnly bool, h handler) {
		method, path, _ := strings.Cut(route, " ")
		inner.HandleFunc(route, func(w http.ResponseWriter, r *http.Request) { serveAPI(w, r, h) })
		m.HandleFunc(method+" "+base+"/api"+path, func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Cache-Control", "no-store")
			if !a.authed(r) {
				reply(w, 401, M{"error": "Sign in again"})
				return
			}
			if sessionOnly && r.Header.Get("Authorization") != "" {
				reply(w, 403, M{"error": "This needs a signed-in administrator, not an API token"})
				return
			}
			serveAPI(w, r, h)
		})
	}
	m.HandleFunc("POST "+base+"/api/login", a.login)
	api("POST /logout", true, func(r *http.Request) (any, error) {
		c, err := r.Cookie(cookieName)
		if err != nil {
			return nil, nil
		}
		return nil, a.st.edit(func(d *Data) error { delete(d.Sessions, sha(c.Value)); return nil })
	})
	api("GET /state", false, a.state)
	api("GET /usage", false, a.usage)
	api("GET /link", false, func(*http.Request) (any, error) { return a.fixedView(), nil })
	api("POST /link/check", true, func(r *http.Request) (any, error) {
		a.keepFixed(context.WithoutCancel(r.Context()), true)
		return a.fixedView(), nil
	})
	api("GET /update", true, func(*http.Request) (any, error) { return a.updateView(false), nil })
	api("POST /update/check", true, func(*http.Request) (any, error) { return a.updateView(true), nil })
	api("POST /servers/{id}/update", true, func(r *http.Request) (any, error) { return nil, a.updateServer(id(r)) })
	api("POST /servers/{id}/repair", true, func(r *http.Request) (any, error) {
		var b struct{ What string }
		if err := body(r, &b); err != nil {
			return nil, err
		}
		return a.repairServer(id(r), b.What)
	})
	api("GET /servers/{id}/logs", true, func(r *http.Request) (any, error) { return a.serverLogs(id(r)) })
	a.aiRoutes(api)
	api("GET /apps", false, func(*http.Request) (any, error) { return a.apps.view(), nil })
	api("POST /apps/check", true, func(r *http.Request) (any, error) {
		a.apps.check(context.WithoutCancel(r.Context()))
		return a.apps.view(), nil
	})
	api("POST /setup", true, a.setup)
	api("GET /users", false, func(*http.Request) (any, error) { return a.usersView(), nil })
	api("POST /users", false, a.createUsers)
	api("PATCH /users/{id}", false, a.patchUser)
	api("DELETE /users/{id}", false, func(r *http.Request) (any, error) {
		err := a.st.DeleteUser(id(r))
		if err == nil {
			a.sites.forget(id(r))
		}
		return nil, a.after(err)
	})
	api("GET /users/{id}/sites", true, a.sitesView)
	api("GET /sites", true, a.sitesView)
	api("PUT /sites", true, a.setSites)
	api("POST /users/bulk", false, a.bulk)
	api("GET /users/{id}/share", false, a.share)
	api("GET /inbounds", false, func(*http.Request) (any, error) { return a.inboundsView(), nil })
	api("POST /inbounds", false, a.saveInbound)
	api("PUT /inbounds/{id}", false, a.saveInbound)
	api("DELETE /inbounds/{id}", false, func(r *http.Request) (any, error) { return nil, a.after(a.st.DeleteInbound(id(r))) })
	api("GET /servers", false, func(*http.Request) (any, error) { return a.serversView(), nil })
	api("POST /servers", true, a.addServer)
	api("PATCH /servers/{id}", true, a.patchServer)
	api("DELETE /servers/{id}", true, a.deleteServer)
	api("POST /servers/{id}/renew", true, func(r *http.Request) (any, error) {
		if id(r) == 0 {
			return nil, a.tun.Apply(a.st.Settings(), true)
		}
		return nil, a.syncRemote(id(r), true, false, true)
	})
	api("POST /servers/{id}/restart", false, func(r *http.Request) (any, error) {
		if id(r) == 0 {
			a.xr.Restart()
			return nil, nil
		}
		return nil, a.syncRemote(id(r), false, true, true)
	})
	api("GET /groups", false, func(*http.Request) (any, error) { return a.groupsView(), nil })
	api("POST /groups", false, a.saveGroup)
	api("PUT /groups/{id}", false, a.saveGroup)
	api("DELETE /groups/{id}", false, func(r *http.Request) (any, error) {
		return nil, a.after(a.st.edit(func(d *Data) error {
			d.Groups = slices.DeleteFunc(d.Groups, func(g *Group) bool { return g.ID == id(r) })
			d.prune()
			return nil
		}))
	})
	api("POST /servers/{id}/iran", true, a.fromIran)
	api("POST /servers/{id}/best", true, func(r *http.Request) (any, error) {
		if _, err := a.st.Server(id(r)); err != nil {
			return nil, err
		}
		return a.addBest(id(r))
	})
	api("POST /servers/{id}/add", true, func(r *http.Request) (any, error) {
		var b struct{ Kinds []string }
		if err := body(r, &b); err != nil {
			return nil, err
		}
		if _, err := a.st.Server(id(r)); err != nil {
			return nil, err
		}
		for _, k := range b.Kinds {
			if _, ok := kinds[k]; !ok {
				return nil, bad("unknown connection type %q", k)
			}
		}
		return a.addKinds(id(r), b.Kinds)
	})
	api("POST /servers/{id}/arvan", true, a.saveArvan)
	api("POST /servers/{id}/arvan/check", true, a.checkArvan)
	api("GET /check-target", false, func(r *http.Request) (any, error) {
		srv, err := a.st.Server(num(r.URL.Query().Get("server")))
		if err != nil {
			return nil, err
		}
		h := strings.TrimSpace(r.URL.Query().Get("host"))
		if h == "" { // find the best one
			l := a.probe(srv, targetPool)
			if len(l) == 0 || l[0].Error != "" {
				return nil, bad("none of the known sites answered from that server")
			}
			return l[0], nil
		}
		if n, _ := splitTarget(h); !hostNameRe.MatchString(n) {
			return nil, bad("enter a site name such as www.asus.com")
		}
		l := a.probe(srv, []string{h})
		if len(l) == 0 {
			return nil, bad("that location cannot be reached right now")
		}
		if l[0].Error != "" {
			return nil, bad("%s does not work as a target: %s", h, l[0].Error)
		}
		return l[0], nil
	})
	api("GET /settings", true, func(*http.Request) (any, error) { return a.settingsView(), nil })
	api("PATCH /settings", true, a.patchSettings)
	api("GET /logs", true, a.logs)
	api("GET /config", true, func(*http.Request) (any, error) {
		b, err := os.ReadFile(filepath.Join(a.st.dir, "xray.json"))
		return M{"config": string(b)}, err
	})
	api("POST /password", true, a.changePassword)
	api("POST /totp", true, a.totp)
	api("GET /tokens", true, func(*http.Request) (any, error) {
		a.st.mu.RLock()
		defer a.st.mu.RUnlock()
		l := []APIToken{}
		for _, t := range a.st.d.Tokens {
			c := *t
			c.Hash = ""
			l = append(l, c)
		}
		return l, nil
	})
	api("POST /tokens", true, func(r *http.Request) (any, error) {
		var b struct{ Name string }
		if err := body(r, &b); err != nil {
			return nil, err
		}
		if b.Name = strings.TrimSpace(b.Name); b.Name == "" {
			return nil, bad("give the token a name")
		}
		t := "tv_" + randHex(24)
		return M{"token": t}, a.st.edit(func(d *Data) error {
			d.NextID++
			d.Tokens = append(d.Tokens, &APIToken{ID: d.NextID, Name: b.Name, Hash: sha(t), Created: time.Now().Unix()})
			return nil
		})
	})
	api("DELETE /tokens/{id}", true, func(r *http.Request) (any, error) {
		return nil, a.st.edit(func(d *Data) error {
			d.Tokens = slices.DeleteFunc(d.Tokens, func(t *APIToken) bool { return t.ID == id(r) })
			return nil
		})
	})
	api("POST /telegram/test", true, func(*http.Request) (any, error) {
		s := a.st.Settings()
		return nil, sendTelegram(s, s.ServerName+": test message from AcclineVPN", "", nil)
	})
	m.HandleFunc("GET "+base+"/api/backup", func(w http.ResponseWriter, r *http.Request) {
		if !a.authed(r) || r.Header.Get("Authorization") != "" {
			reply(w, 401, M{"error": "Sign in again"})
			return
		}
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Content-Disposition", `attachment; filename="acclinevpn-`+time.Now().Format("2006-01-02-1504")+`.json"`)
		w.Write(a.st.Snapshot())
	})
	api("POST /restore", true, a.restore)

	h := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Security-Policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Referrer-Policy", "no-referrer")
		m.ServeHTTP(w, r)
	})
	a.rmu.Lock()
	a.proxy, a.inner = h, inner
	a.rmu.Unlock()
}

func id(r *http.Request) int64 { return num(r.PathValue("id")) }

// after applies a successful change to Xray.
func (a *App) after(err error) error {
	if err != nil {
		return err
	}
	return a.Sync()
}

func (a *App) login(w http.ResponseWriter, r *http.Request) {
	ip := clientIP(r)
	if r.Header.Get("X-Traverse") != "1" {
		reply(w, 400, M{"error": "bad request"})
		return
	}
	if a.auth.blocked(ip) {
		reply(w, 429, M{"error": "Too many attempts. Try again in 15 minutes."})
		return
	}
	var b struct{ Name, Password, Code string }
	if err := json.NewDecoder(io.LimitReader(r.Body, 4096)).Decode(&b); err != nil {
		reply(w, 400, M{"error": "bad request"})
		return
	}
	a.loginM.Lock() // hashing is slow on purpose, so run one at a time
	defer a.loginM.Unlock()
	ad := a.st.Admin()
	if !checkPassword(b.Password, ad.Hash) || !strings.EqualFold(b.Name, ad.Name) {
		a.auth.fail(ip)
		a.st.Event("signin", "Failed sign-in from "+ip)
		reply(w, 401, M{"error": "Wrong username or password"})
		return
	}
	if ad.TOTP != "" {
		if b.Code == "" {
			reply(w, 401, M{"error": "", "code": true})
			return
		}
		st := matchTOTP(ad.TOTP, b.Code, time.Now())
		if st <= a.totpAt {
			a.auth.fail(ip)
			reply(w, 401, M{"error": "That code is wrong or already used", "code": true})
			return
		}
		a.totpAt = st
	}
	a.auth.clear(ip)
	a.newSession(w, r)
	a.notify("signin", "Signed in from "+ip)
	reply(w, 200, M{"ok": true})
}

func (a *App) usersView() []*User {
	l := a.st.Users()
	a.rmu.RLock()
	defer a.rmu.RUnlock()
	for _, u := range l {
		for _, v := range a.live {
			u.Up += v.users[u.ID].Up
			u.Down += v.users[u.ID].Down
		}
	}
	return l
}
func (a *App) inboundsView() []*Inbound {
	l := a.st.Inbounds()
	may := a.may.get(20*time.Second, func() map[int64]int { // every user against every connection: not for each look at the panel
		us, allow, now, m := a.st.Users(), allower(a.st.Groups()), time.Now().Unix(), map[int64]int{}
		us = slices.DeleteFunc(us, func(u *User) bool { return !u.CanConnect(now) })
		for _, i := range l {
			for _, u := range us {
				if allow(u, i.ID) {
					m[i.ID]++
				}
			}
		}
		return m
	})
	a.rmu.RLock()
	defer a.rmu.RUnlock()
	for _, i := range l {
		i.Private, i.ServerKey, i.Cert, i.CertKey, i.Enc, i.SNI = "", "", "", "", "", ""
		i.Up, i.Down = a.live[i.Server].ins[i.Tag()].Up, a.live[i.Server].ins[i.Tag()].Down
		i.Online = may[i.ID] // users who may use this connection
	}
	return l
}

func (a *App) groupsView() []M {
	n := map[int64]int{}
	for _, u := range a.st.Users() {
		for _, g := range u.Groups {
			n[g]++
		}
	}
	out := []M{}
	for _, g := range a.st.Groups() {
		out = append(out, M{"id": g.ID, "name": g.Name, "color": g.Color, "inbounds": g.Inbounds, "users": n[g.ID]})
	}
	return out
}

func (a *App) state(*http.Request) (any, error) {
	s, now := a.st.Settings(), time.Now().Unix()
	c, online, names := map[string]int{}, 0, map[int64]string{}
	soon := 0
	for _, u := range a.st.Users() {
		c[u.Status]++
		names[u.ID] = u.Name
		if u.LastSeen > now-60 {
			online++
		}
		if u.Status == "active" && u.ExpiresAt > 0 && u.ExpiresAt < now+3*86400 {
			soon++
		}
	}
	type top struct {
		ID    int64  `json:"id"`
		Name  string `json:"name"`
		Bytes int64  `json:"bytes"`
	}
	day := now / 86400 * 86400
	old := a.month.get(20*time.Second, func() monthSum { return a.sumMonth(now, day) })
	month, sum, bySrv, apps := old.all, old.users, old.servers, old.apps
	a.st.mu.RLock()
	d := &a.st.d
	ev := append([]Event{}, d.Events[max(0, len(d.Events)-30):]...)
	today := traffic{}
	if t := d.Days[day]; t != nil {
		today = *t
	}
	a.st.mu.RUnlock()
	tops := []top{}
	for u, n := range sum {
		if names[u] != "" {
			tops = append(tops, top{u, names[u], n})
		}
	}
	slices.SortFunc(tops, func(x, y top) int { return cmp.Or(cmp.Compare(y.Bytes, x.Bytes), cmp.Compare(x.ID, y.ID)) })
	slices.Reverse(ev)
	return M{"serverName": s.ServerName, "setupDone": s.SetupDone, "version": version, "counts": c, "online": online, "expiring": soon, "edgePort": s.EdgePort, "country": s.Country,
		"servers": a.serversView(), "inbounds": a.inboundsView(), "groups": a.groupsView(), "events": ev, "today": today, "month": month,
		"top": tops[:min(len(tops), 6)], "serverBytes": bySrv, "apps": apps, "sites": s.Sites, "names": M{"config": s.ConfigName, "sub": s.SubName}}, nil
}

// monthSum is what the last 30 days add up to.
type monthSum struct {
	all            traffic
	users, servers map[int64]int64
	apps           map[string]*appSum
}
type appSum struct {
	Users int   `json:"users"` // who connected this way in the last 30 days
	Bytes int64 `json:"bytes"`
}

func (a *App) sumMonth(now, day int64) monthSum {
	m := monthSum{users: map[int64]int64{}, servers: map[int64]int64{}, apps: map[string]*appSum{}}
	a.st.mu.RLock()
	defer a.st.mu.RUnlock()
	d := &a.st.d
	for t := day - 29*86400; t <= day; t += 86400 {
		if v := d.Days[t]; v != nil {
			m.all.Up += v.Up
			m.all.Down += v.Down
		}
		for u, n := range d.UserDays[t] {
			m.users[u] += n
		}
		for v, n := range d.ServerDays[t] {
			m.servers[v] += n
		}
	}
	for _, u := range d.Users {
		for k, x := range u.Apps {
			if x.Seen == 0 {
				continue
			}
			if m.apps[k] == nil {
				m.apps[k] = &appSum{}
			}
			m.apps[k].Bytes += x.Up + x.Down
			if x.Seen > now-30*86400 {
				m.apps[k].Users++
			}
		}
	}
	return m
}

// kept is something that takes a while to work out and may be a few seconds old. Several looks at once wait for one answer.
type memo[T any] struct {
	mu sync.Mutex
	at time.Time
	v  T
}

func (k *memo[T]) get(age time.Duration, make func() T) T {
	k.mu.Lock()
	defer k.mu.Unlock()
	if k.at.IsZero() || time.Since(k.at) > age {
		k.v, k.at = make(), time.Now()
	}
	return k.v
}

func (a *App) usage(r *http.Request) (any, error) {
	a.st.mu.RLock()
	defer a.st.mu.RUnlock()
	step, n, m := int64(3600), int64(24), a.st.d.Hours
	if r.URL.Query().Get("range") == "month" {
		step, n, m = 86400, 30, a.st.d.Days
	}
	end, out := time.Now().Unix()/step*step, []M{}
	for t := end - (n-1)*step; t <= end; t += step {
		v := m[t]
		if v == nil {
			v = &traffic{}
		}
		out = append(out, M{"at": t, "up": v.Up, "down": v.Down})
	}
	return out, nil
}

type userInput struct {
	Name      *string  `json:"name"`
	Note      *string  `json:"note"`
	Enabled   *bool    `json:"enabled"`
	Quota     *int64   `json:"quota"`
	ExpiresAt *int64   `json:"expiresAt"`
	StartDays *int64   `json:"startDays"`
	Reset     *string  `json:"reset"`
	IPLimit   *int64   `json:"ipLimit"`
	Inbounds  *[]int64 `json:"inbounds"`
	Groups    *[]int64 `json:"groups"`
	Count     int      `json:"count"`
	Action    string   `json:"action"` // reset-usage, new-link
}

var nameRe = regexp.MustCompile(`^[\p{L}\p{M}\p{N} ._@+\-\x{200c}]{1,48}$`)

func (in userInput) apply(u *User) error {
	if in.Name != nil {
		u.Name = strings.TrimSpace(*in.Name)
	}
	if !nameRe.MatchString(u.Name) {
		return bad("names can use letters, numbers, spaces and . _ @ + - (up to 48 characters)")
	}
	for _, v := range []*int64{in.Quota, in.ExpiresAt, in.StartDays, in.IPLimit} {
		if v != nil && *v < 0 {
			return bad("limits cannot be negative")
		}
	}
	if in.Note != nil {
		u.Note = *in.Note
	}
	if in.Enabled != nil {
		u.Enabled = *in.Enabled
	}
	if in.Quota != nil {
		u.Quota = *in.Quota
	}
	if in.ExpiresAt != nil {
		u.ExpiresAt = *in.ExpiresAt
	}
	if in.StartDays != nil {
		u.StartDays = *in.StartDays
	}
	if in.IPLimit != nil {
		u.IPLimit, u.PauseUntil = *in.IPLimit, 0
	}
	if in.Inbounds != nil {
		u.Inbounds = *in.Inbounds
	}
	if in.Groups != nil {
		u.Groups = *in.Groups
	}
	if in.Reset != nil && *in.Reset != u.Reset {
		if !slices.Contains([]string{"", "day", "week", "month"}, *in.Reset) {
			return bad("unknown reset period")
		}
		u.Reset, u.ResetAt = *in.Reset, nextReset(*in.Reset, time.Now())
	}
	return nil
}

func (a *App) createUsers(r *http.Request) (any, error) {
	var in userInput
	if err := body(r, &in); err != nil {
		return nil, err
	}
	n := max(in.Count, 1)
	if n > 200 {
		return nil, bad("create at most 200 users at a time")
	}
	l := []*User{}
	for k := 1; k <= n; k++ {
		u := &User{UUID: newUUID(), Token: randHex(16), Enabled: true, Inbounds: []int64{}, CreatedAt: time.Now().Unix()}
		if err := in.apply(u); err != nil {
			return nil, err
		}
		if n > 1 {
			u.Name += "-" + fmt.Sprintf("%0*d", len(strconv.Itoa(n)), k)
		}
		l = append(l, u)
	}
	if err := a.known(in); err != nil {
		return nil, err
	}
	if err := a.st.AddUsers(l); err != nil {
		return nil, bad("%v", err)
	}
	return l, a.Sync()
}

// known refuses groups and connections that do not exist.
func (a *App) known(in userInput) error {
	if in.Groups != nil {
		for _, x := range *in.Groups {
			if !slices.ContainsFunc(a.st.Groups(), func(g *Group) bool { return g.ID == x }) {
				return bad("one of the groups no longer exists")
			}
		}
	}
	if in.Inbounds != nil {
		return a.knownInbounds(*in.Inbounds)
	}
	return nil
}
func (a *App) knownInbounds(l []int64) error {
	for _, x := range l {
		if _, err := a.st.Inbound(x); err != nil {
			return bad("one of the connections no longer exists")
		}
	}
	return nil
}

func (a *App) saveGroup(r *http.Request) (any, error) {
	var g Group
	if err := body(r, &g); err != nil {
		return nil, err
	}
	if g.Name = strings.TrimSpace(g.Name); !nameRe.MatchString(g.Name) {
		return nil, bad("give the group a name (letters, numbers and spaces, up to 48 characters)")
	}
	if !slices.Contains([]string{"blue", "green", "amber", "rose", "violet", "slate"}, g.Color) {
		g.Color = "blue"
	}
	if err := a.knownInbounds(g.Inbounds); err != nil {
		return nil, err
	}
	g.ID = id(r)
	return M{"ok": true}, a.after(a.st.edit(func(d *Data) error {
		at := -1
		for n, o := range d.Groups {
			if o.ID == g.ID {
				at = n
			} else if strings.EqualFold(o.Name, g.Name) {
				return bad("a group named %q already exists", g.Name)
			}
		}
		if g.ID == 0 {
			d.NextID++
			g.ID = d.NextID
			d.Groups = append(d.Groups, &g)
			return nil
		}
		if at < 0 {
			return errNotFound
		}
		d.Groups[at] = &g
		return nil
	}))
}

func (a *App) patchUser(r *http.Request) (any, error) {
	var in userInput
	if err := body(r, &in); err != nil {
		return nil, err
	}
	if err := a.known(in); err != nil {
		return nil, err
	}
	err := a.st.EditUser(id(r), func(u *User) error {
		if err := in.apply(u); err != nil {
			return err
		}
		return act(u, in.Action, 0, 0)
	})
	if err != nil && !errors.Is(err, errNotFound) {
		return nil, bad("%v", err)
	}
	return nil, a.after(err)
}

func act(u *User, action string, days, bytes int64) error {
	switch action {
	case "":
	case "reset-usage":
		u.Used = 0
	case "new-link":
		u.UUID, u.Token = newUUID(), randHex(16)
	case "enable":
		u.Enabled, u.PauseUntil = true, 0
	case "disable":
		u.Enabled = false
	case "extend":
		if days != 0 && u.ExpiresAt > 0 {
			u.ExpiresAt = max(u.ExpiresAt, time.Now().Unix()) + days*86400
		} else if days != 0 && u.StartDays > 0 {
			u.StartDays += days
		}
		if u.Quota > 0 {
			u.Quota += bytes
		}
	default:
		return bad("unknown action")
	}
	return nil
}

func (a *App) bulk(r *http.Request) (any, error) {
	var b struct {
		IDs    []int64
		Action string
		Days   int64
		Bytes  int64
		Group  int64
	}
	if err := body(r, &b); err != nil {
		return nil, err
	}
	if b.Action == "group" {
		if err := a.known(userInput{Groups: &[]int64{b.Group}}); err != nil {
			return nil, err
		}
	}
	if b.Days < 0 || b.Bytes < 0 {
		return nil, bad("limits cannot be negative")
	}
	return nil, a.after(a.st.edit(func(d *Data) error {
		if b.Action == "delete" {
			for _, u := range b.IDs {
				a.sites.forget(u)
			}
			d.Users = slices.DeleteFunc(d.Users, func(u *User) bool {
				out := slices.Contains(b.IDs, u.ID)
				if out {
					d.retire(u, "gone")
				}
				return out
			})
			return nil
		}
		for _, u := range d.Users {
			if slices.Contains(b.IDs, u.ID) && b.Action == "group" {
				u.Groups, u.Inbounds = []int64{b.Group}, nil
			} else if slices.Contains(b.IDs, u.ID) {
				if b.Action == "new-link" {
					d.retire(u, "new")
				}
				if err := act(u, b.Action, b.Days, b.Bytes); err != nil {
					return err
				}
			}
		}
		return nil
	}))
}

func (a *App) share(r *http.Request) (any, error) {
	u, err := a.st.User(id(r))
	if err != nil {
		return nil, err
	}
	s := a.st.Settings()
	out := []M{}
	for _, e := range a.endpoints(u, false) {
		out = append(out, M{"name": e.Name, "link": e.Link(), "tunnel": e.In.Info().Tunnel, "connection": e.In.Name, "server": e.Srv})
	}
	days, day := []M{}, u.day(time.Now().Unix())
	a.st.mu.RLock()
	for t := day - 13*86400; t <= day; t += 86400 {
		days = append(days, M{"at": t, "bytes": a.st.d.UserDays[t][u.ID]})
	}
	a.st.mu.RUnlock()
	return M{"sub": a.subURL(u), "title": render(s.SubName, s, u, nil, ""), "links": out, "days": days}, nil
}

// portFree looks up to three times: a program that starts in the moment of a look holds the port for a few milliseconds.
func portFree(p int, udp bool) bool {
	for i := 0; ; i++ {
		if portOpen(p, udp) {
			return true
		}
		if i == 2 {
			return false
		}
		time.Sleep(40 * time.Millisecond)
	}
}

func portOpen(p int, udp bool) bool {
	if udp {
		c, err := net.ListenPacket("udp", fmt.Sprintf("0.0.0.0:%d", p))
		if err != nil {
			return false
		}
		c.Close()
		return true
	}
	l, err := net.Listen("tcp", fmt.Sprintf("0.0.0.0:%d", p))
	if err != nil {
		return false
	}
	l.Close()
	return true
}
func pickPort(udp bool, prefer ...int) int {
	for _, p := range prefer {
		if portFree(p, udp) {
			return p
		}
	}
	for {
		n, _ := rand.Int(rand.Reader, big.NewInt(20000))
		if p := 40000 + int(n.Int64()); portFree(p, udp) {
			return p
		}
	}
}

var hostNameRe = regexp.MustCompile(`^([a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]{2,63}$`)
var pathRe = regexp.MustCompile(`^/[A-Za-z0-9_\-/]{3,64}$`)

func (a *App) prepare(i *Inbound) error {
	k, ok := kinds[i.Kind]
	if !ok {
		return bad("unknown connection type")
	}
	if i.Name = strings.TrimSpace(i.Name); i.Name == "" || len(i.Name) > 80 {
		return bad("give the connection a name")
	}
	if i.Path == "" && k.Net != "raw" {
		i.Path = "/" + randHex(6)
	}
	i.Path = strings.TrimRight(i.Path, "/")
	s := a.st.Settings()
	if k.Net != "raw" {
		if !pathRe.MatchString(i.Path) {
			return bad("the path must start with / and use at least 3 letters or numbers")
		}
		for _, p := range []string{"/s", "/" + s.BasePath} {
			if (k.Tunnel || i.Kind == "flux") && (i.Path == p || strings.HasPrefix(i.Path, p+"/")) {
				return bad("that path is reserved")
			}
		}
	}
	srv, err := a.st.Server(i.Server)
	if err != nil {
		return bad("that location no longer exists")
	}
	if i.recent() && i.Server != 0 {
		if r := a.remote(i.Server); r != nil {
			r.smu.RLock()
			old := !r.seen.IsZero() && !atLeast(r.last.App, 2, 18)
			r.smu.RUnlock()
			if old {
				return bad("update AcclineVPN on %s first: run \"sudo acclinevpn update\" there", srv.Name)
			}
		}
	}
	if i.Kind == "flux" {
		if i.Server != 0 {
			if r := a.remote(i.Server); r != nil {
				r.smu.RLock()
				old := !r.seen.IsZero() && r.last.App == ""
				r.smu.RUnlock()
				if old {
					return bad("update AcclineVPN on %s first: run \"sudo acclinevpn update\" there", srv.Name)
				}
			}
		}
		if slices.ContainsFunc(a.st.Inbounds(), func(o *Inbound) bool { return o.ID != i.ID && o.Server == i.Server && o.Kind == "flux" }) {
			return bad("%s already has a Flux connection; one is enough", srv.Name)
		}
		a.fluxPorts(i, srv)
		if len(i.TCP)+len(i.UDP) == 0 {
			return bad("none of the ports Flux uses is free on this server")
		}
	}
	if i.system() {
		if slices.ContainsFunc(a.st.Inbounds(), func(o *Inbound) bool { return o.ID != i.ID && o.Server == i.Server && o.Kind == i.Kind }) {
			return bad("%s already has this kind of connection; one is enough", srv.Name)
		}
		if i.Kind == "ikev2" {
			i.Port = 500 // the built-in VPN settings of phones and computers use these two ports only
		} else if i.Port == 0 {
			i.Port = 1194
			for _, o := range a.st.Inbounds() {
				if o.Server == i.Server && o.clash(i) {
					i.Port = 0
				}
			}
			if i.Server == 0 && i.Port != 0 && !portFree(i.Port, i.Kind == "openvpn-udp") {
				i.Port = 0
			}
		}
		if s.VPNCA == "" {
			cert, key, err := newVPNCA(s.ServerName)
			if err != nil {
				return err
			}
			if err := a.st.edit(func(d *Data) error {
				if d.Settings.VPNCA == "" {
					d.Settings.VPNCA, d.Settings.VPNCAKey = cert, key
				}
				return nil
			}); err != nil {
				return err
			}
		}
		if i.CertKey == "" {
			if i.CertKey, err = newRSA(); err != nil {
				return err
			}
		}
		if i.ServerKey == "" && i.Kind != "ikev2" {
			i.ServerKey = tlsCryptKey()
		}
	}
	if !k.Tunnel {
		if i.Port == 0 {
			tcp, _ := i.uses()
			taken := map[int]bool{}
			for _, o := range a.st.Inbounds() {
				if ot, ou := o.ports(); o.Server == i.Server {
					if !tcp {
						ot = ou
					}
					for _, p := range ot {
						taken[p] = true
					}
				}
			}
			var free []int
			good := []int{443, 2053, 2083, 2096, 8880}
			if i.Kind == "wireguard" {
				good = append([]int{51820}, good...)
			} else if i.Kind == "proxy" { // scanners look for open proxies on the usual ports
				good = []int{20000 + int(randBytes(1)[0])*39 + int(randBytes(1)[0])%39}
			}
			for _, p := range good {
				if !taken[p] && (p != srv.Port || !tcp) {
					free = append(free, p)
				}
			}
			if i.Server != 0 && len(free) > 0 { // the agent reports it if the port is busy there
				i.Port = free[0]
			} else {
				for i.Port = pickPort(!tcp, free...); taken[i.Port]; {
					i.Port = pickPort(!tcp)
				}
			}
		}
		if i.Server == 0 && i.Port == s.ExtPort && s.extOn() {
			return bad("port %d is used by the browser extensions", i.Port)
		}
		if i.Port < 1 || i.Port > 65535 {
			return bad("the port must be between 1 and 65535")
		}
		if slices.Contains([]int{srv.Port, s.EdgePort, a.xr.apiPort, a.xr.apiPort + 3, a.xr.apiPort + 6, a.xr.apiPort + 9, a.tun.metrics, sidePort}, i.Port) || i.Port >= 31000 && i.Port < 33000 {
			return bad("port %d is used by AcclineVPN itself", i.Port)
		}
	} else {
		i.Port = 0
	}
	if k.Reality {
		if i.Target == "" {
			i.Target = a.bestTarget(srv)
		}
		if h, d := splitTarget(i.Target); !hostNameRe.MatchString(h) || num(d[strings.LastIndex(d, ":")+1:]) == 0 {
			return bad("the camouflage site must be a name such as www.asus.com")
		}
		if i.Private == "" {
			i.Private, i.Public = newRealityKeys()
		}
		if i.ShortID == "" {
			i.ShortID = randHex(8)
		}
	}
	if i.Kind == "wireguard" && i.Private == "" {
		i.Private, i.Public = newWGKeys()
	}
	if i.Kind == "wireguard" {
		a.wgHidden(i, srv)
	}
	if i.ServerKey == "" {
		switch i.Kind {
		case "ss2022":
			i.ServerKey = b64(randBytes(16))
		case "reality-enc":
			i.ServerKey, i.Enc = newRealityKeys()
		case "hysteria2", "flux", "tuic", "anytls":
			i.ServerKey, i.SNI = randHex(12), "www."+randHex(5)+".com"
			if i.Cert, i.CertKey, err = selfSigned(i.SNI); err != nil {
				return err
			}
		}
	}
	for _, o := range a.st.Inbounds() {
		if o.ID == i.ID || o.Server != i.Server {
			continue
		}
		if (k.Tunnel || i.Kind == "flux") && (o.Info().Tunnel || o.Kind == "flux") && (o.Path == i.Path || strings.HasPrefix(o.Path+"/", i.Path+"/") || strings.HasPrefix(i.Path+"/", o.Path+"/")) {
			return bad("%q already uses this path", o.Name)
		}
		if !k.Tunnel && !o.Info().Tunnel && i.clash(o) {
			return bad("%q already uses port %d", o.Name, i.Port)
		}
	}
	return nil
}

func (a *App) saveInbound(r *http.Request) (any, error) {
	var in Inbound
	if err := body(r, &in); err != nil {
		return nil, err
	}
	in.Private, in.Public, in.ServerKey, in.Enc, in.SNI, in.Cert, in.CertKey, in.TCP, in.UDP = "", "", "", "", "", "", "", nil, nil // never taken from the request
	var old *Inbound
	if n := id(r); n != 0 {
		o, err := a.st.Inbound(n)
		if err != nil {
			return nil, err
		}
		old = o
		in.ID, in.Server, in.Kind = o.ID, o.Server, o.Kind
		in.Private, in.Public, in.ServerKey, in.Enc, in.SNI, in.Cert, in.CertKey = o.Private, o.Public, o.ServerKey, o.Enc, o.SNI, o.Cert, o.CertKey
		in.TCP, in.UDP = o.TCP, o.UDP
	} else {
		in.ID = 0
	}
	if err := a.putInbound(&in, old); err != nil {
		return nil, err
	}
	return portInfo(&in), nil
}

func portInfo(i *Inbound) M {
	tcp, udp := i.uses()
	n := []string{}
	if tcp {
		n = append(n, "TCP")
	}
	if udp {
		n = append(n, "UDP")
	}
	if i.Kind == "ikev2" {
		return M{"id": i.ID, "port": "500, 4500", "net": "UDP", "name": i.Name}
	}
	if i.Kind == "flux" {
		return M{"id": i.ID, "port": strings.ReplaceAll(portList(i.TCP), ",", ", ") + " TCP, " + strings.ReplaceAll(portList(i.UDP), ",", ", "), "net": "UDP", "name": i.Name}
	}
	if i.Kind == "wireguard" && len(i.UDP) > 0 {
		return M{"id": i.ID, "port": fmt.Sprintf("%d, %d", i.Port, i.UDP[0]), "net": "UDP", "name": i.Name}
	}
	return M{"id": i.ID, "port": i.Port, "net": strings.Join(n, "/"), "name": i.Name}
}

// putInbound checks, stores and applies a connection, and restores the previous state if Xray refuses it.
func (a *App) putInbound(in, old *Inbound) error {
	if err := a.prepare(in); err != nil {
		return err
	}
	if in.Server == 0 && !in.Info().Tunnel && in.Kind != "flux" && (old == nil || old.Port != in.Port) {
		if tcp, udp := in.uses(); tcp && !portFree(in.Port, false) || udp && !portFree(in.Port, true) {
			return bad("port %d is already used by another program on this server", in.Port)
		}
	}
	if err := a.st.PutInbound(in); err != nil {
		return err
	}
	err := a.Sync()
	if err == nil && in.Server != 0 {
		err = a.syncRemote(in.Server, false, false, true)
	}
	if err != nil { // put things back, so one bad entry cannot block every later change
		if old != nil {
			a.st.PutInbound(old)
		} else {
			a.st.DeleteInbound(in.ID)
		}
		a.Sync()
		return bad("%v", err)
	}
	return nil
}

// bestKinds is the set that together covers most networks: Flux holds REALITY for speed, Hysteria2 for lines
// that lose packets and Cloudflare; XHTTP is for networks that cut single streams.
var bestKinds = []struct{ kind, name string }{{"flux", "Flux"}, {"reality-xhttp", "XHTTP"}}

// addBest creates the missing ones at a location and adds them to every group that already uses that location.
func (a *App) addBest(server int64) ([]M, error) {
	made := []M{}
	ids := []int64{}
	for _, k := range bestKinds {
		if slices.ContainsFunc(a.st.Inbounds(), func(o *Inbound) bool { return o.Server == server && o.Kind == k.kind }) {
			continue
		}
		in := &Inbound{Server: server, Kind: k.kind, Name: k.name, Enabled: true}
		err := a.putInbound(in, nil)
		if err != nil && server != 0 && strings.Contains(err.Error(), "port") { // busy on the other server: take an uncommon one
			in = &Inbound{Server: server, Kind: k.kind, Name: k.name, Enabled: true, Port: 40000 + int(randBytes(1)[0])*70 + int(randBytes(1)[0])%70}
			err = a.putInbound(in, nil)
		}
		if err != nil {
			return made, err
		}
		made, ids = append(made, portInfo(in)), append(ids, in.ID)
	}
	return made, a.shareNew(server, ids)
}

// shareNew gives new connections to every group that already has one on the same server.
func (a *App) shareNew(server int64, ids []int64) error {
	if len(ids) == 0 {
		return nil
	}
	at := map[int64]bool{}
	for _, i := range a.st.Inbounds() {
		at[i.ID] = i.Server == server && !slices.Contains(ids, i.ID)
	}
	return a.after(a.st.edit(func(d *Data) error {
		for _, g := range d.Groups {
			if slices.ContainsFunc(g.Inbounds, func(x int64) bool { return at[x] }) {
				g.Inbounds = append(slices.Clone(g.Inbounds), ids...)
			}
		}
		return nil
	}))
}

// kindOrder is the order in which everything is added: the fast ones get the good ports first.
var kindOrder = []struct{ kind, name string }{
	{"flux", "Flux"}, {"reality", "REALITY"}, {"reality-xhttp", "XHTTP"}, {"hysteria2", "Hysteria2"}, {"reality-enc", "XHTTP encrypted"},
	{"reality-grpc", "gRPC"}, {"trojan-reality", "Trojan REALITY"}, {"ss-reality", "Shadowsocks REALITY"}, {"ss-ws", "Shadowsocks CDN"}, {"ss2022", "Shadowsocks"},
	{"vless-ws", "WebSocket"}, {"vless-hu", "HTTPUpgrade"}, {"vless-xhttp", "XHTTP Cloudflare"}, {"vmess-ws", "VMess"}, {"trojan-ws", "Trojan"},
	{"tuic", "TUIC"}, {"wireguard", "WireGuard"}, {"anytls", "AnyTLS"}, {"mieru", "Mieru"}, {"ss", "Shadowsocks classic"}, {"vmess-tcp", "VMess TCP"}, {"proxy", "SOCKS5 and HTTP"},
	{"ikev2", "IKEv2"}, {"openvpn-udp", "OpenVPN UDP"}, {"openvpn-tcp", "OpenVPN TCP"},
}

// addKinds adds the chosen protocols a server does not have yet. All are stored first and applied together, so
// people who are connected are interrupted once, not once per protocol. One that cannot be added does not stop the rest.
func (a *App) addKinds(server int64, want []string) (M, error) {
	added, skipped := []M{}, []M{}
	skip := func(kind string, err error) { skipped = append(skipped, M{"kind": kind, "why": err.Error()}) }
	target, news := "", []*Inbound{}
	for _, k := range kindOrder {
		if !slices.Contains(want, k.kind) || slices.ContainsFunc(a.st.Inbounds(), func(o *Inbound) bool { return o.Server == server && o.Kind == k.kind }) {
			continue
		}
		in := &Inbound{Server: server, Kind: k.kind, Name: k.name, Enabled: true}
		if in.Info().Reality {
			in.Target = target // finding a good site takes seconds; one search serves them all
		}
		err := a.prepare(in)
		if tcp, udp := in.uses(); err == nil && server == 0 && !in.Info().Tunnel && k.kind != "flux" && (tcp && !portFree(in.Port, false) || udp && !portFree(in.Port, true)) {
			err = bad("port %d is already used by another program on this server", in.Port)
		}
		if err == nil {
			err = a.st.PutInbound(in)
		}
		if err != nil {
			skip(k.kind, err)
			continue
		}
		if in.Info().Reality {
			target = in.Target
		}
		news = append(news, in)
	}
	if len(news) == 0 {
		return M{"added": added, "skipped": skipped}, nil
	}
	err := a.Sync()
	if err == nil && server != 0 {
		err = a.syncRemote(server, false, false, true)
	}
	if err != nil { // something was refused: take them all back and find out which one it was
		for _, in := range news {
			a.st.DeleteInbound(in.ID)
		}
		a.Sync()
		ok := news[:0:0]
		for _, in := range news {
			in.ID = 0
			err := a.putInbound(in, nil)
			if err != nil && server != 0 && !in.Info().Tunnel && in.Kind != "flux" && in.Kind != "ikev2" && strings.Contains(err.Error(), "port") {
				in.ID, in.Port = 0, 40000+int(randBytes(1)[0])*70+int(randBytes(1)[0])%70
				err = a.putInbound(in, nil)
			}
			if err != nil {
				skip(in.Kind, err)
				continue
			}
			ok = append(ok, in)
		}
		news = ok
	}
	ids := []int64{}
	for _, in := range news {
		added, ids = append(added, portInfo(in)), append(ids, in.ID)
	}
	return M{"added": added, "skipped": skipped}, a.shareNew(server, ids)
}

func (a *App) settingsView() M {
	s := a.st.Settings()
	b, _ := json.Marshal(s)
	var m M
	json.Unmarshal(b, &m)
	delete(m, "tunnelToken")
	delete(m, "tgToken")
	delete(m, "arvanKey")
	ad := a.st.Admin()
	delete(m, "vpnCAKey")
	delete(m, "pushKey")
	delete(m, "supportId")
	delete(m, "vpnCA")
	m["hasTunnelToken"], m["hasTgToken"], m["admin"], m["has2fa"] = s.TunnelToken != "", s.TGToken != "", ad.Name, ad.TOTP != ""
	return m
}

var baseRe = regexp.MustCompile(`^[A-Za-z0-9_-]{6,64}$`)
var countryRe = regexp.MustCompile(`^[a-z]{2}$`)

func validAddr(h string) bool { return net.ParseIP(h) != nil || hostNameRe.MatchString(h) }

func (a *App) patchSettings(r *http.Request) (any, error) {
	return a.changeSettings(func(n *Settings) error {
		host, key, push, sites, help, ext := n.ArvanHost, n.ArvanKey, n.PushKey, n.Sites, n.SupportID, n.ExtPort // these have a request of their own, or are chosen here
		err := body(r, n)
		n.ArvanHost, n.ArvanKey, n.PushKey, n.Sites, n.SupportID, n.ExtPort = host, key, push, sites, help, ext
		return err
	})
}

func (t *TunnelConf) check() error {
	t.TunnelHost, t.TunnelToken = strings.ToLower(strings.TrimSpace(t.TunnelHost)), strings.TrimSpace(t.TunnelToken)
	switch {
	case !slices.Contains([]string{"off", "quick", "token"}, t.TunnelMode):
		return bad("unknown tunnel mode")
	case !slices.Contains([]string{"auto", "quic", "http2"}, t.TunnelProto):
		return bad("unknown tunnel protocol")
	case t.TunnelMode == "token" && (t.TunnelToken == "" || !hostNameRe.MatchString(t.TunnelHost)):
		return bad("a permanent tunnel needs its token and its public hostname")
	}
	return nil
}

type serverInput struct {
	Code    string  `json:"code"`
	Name    *string `json:"name"`
	Country *string `json:"country"`
	City    *string `json:"city"`
	Addr    *string `json:"addr"`
	Enabled *bool   `json:"enabled"`
	Bridge  *bool   `json:"bridge"`
	Exit    *int64  `json:"exit"`
	Onion   *bool   `json:"onion"`

	TunnelMode  *string `json:"tunnelMode"`
	TunnelToken *string `json:"tunnelToken"`
	TunnelHost  *string `json:"tunnelHost"`
	TunnelProto *string `json:"tunnelProto"`
}

func (in serverInput) apply(v *Server) error {
	for _, p := range []struct{ from, to *string }{{in.Name, &v.Name}, {in.Country, &v.Country}, {in.City, &v.City}, {in.Addr, &v.Addr}, {in.TunnelMode, &v.TunnelMode},
		{in.TunnelToken, &v.TunnelToken}, {in.TunnelHost, &v.TunnelHost}, {in.TunnelProto, &v.TunnelProto}} {
		if p.from != nil {
			*p.to = strings.TrimSpace(*p.from)
		}
	}
	v.City = strings.Join(strings.Fields(v.City), " ")
	if len([]rune(v.City)) > 40 || strings.ContainsAny(v.City, "|/#") {
		return bad("the city name can have up to 40 letters, without | / or #")
	}
	if in.Enabled != nil {
		v.Enabled = *in.Enabled
	}
	if in.Bridge != nil {
		v.Bridge = *in.Bridge
	}
	if in.Exit != nil {
		v.Exit = *in.Exit
	}
	if in.Onion != nil {
		v.Onion = *in.Onion
	}
	v.Country = strings.ToUpper(v.Country)
	switch {
	case v.Name == "" || len(v.Name) > 60:
		return bad("give the location a name")
	case !countryRe.MatchString(strings.ToLower(v.Country)):
		return bad("choose the country of this location")
	case !validAddr(v.Addr):
		return bad("the address must be an IP address or a host name")
	}
	return v.TunnelConf.check()
}

func (a *App) addServer(r *http.Request) (any, error) {
	var in serverInput
	if err := body(r, &in); err != nil {
		return nil, err
	}
	j, err := parseJoin(in.Code)
	if err != nil {
		return nil, err
	}
	v := &Server{Host: j.Host, Addr: j.Host, Port: j.Port, Fingerprint: j.Print, Token: j.Token, Country: j.Country, Enabled: true, TunnelConf: TunnelConf{TunnelMode: "off", TunnelProto: "auto"}}
	if in.Country != nil && *in.Country == "" {
		in.Country = nil
	}
	if err := in.apply(v); err != nil {
		return nil, err
	}
	for _, o := range a.st.Servers() {
		if o.Fingerprint == v.Fingerprint {
			return nil, bad("this server is already connected as %q", o.Name)
		}
	}
	// Check that it answers before saving anything.
	c := &remote{http: pinnedClient(v.Fingerprint)}
	if _, err := c.call(v, syncReq{Hash: "hello"}); err != nil {
		return nil, bad("the new server did not answer: %v. Check that port %d is open in its firewall.", err, v.Port)
	}
	if err := a.st.edit(func(d *Data) error {
		d.NextID++
		v.ID = d.NextID
		n := *v
		d.Servers = append(d.Servers, &n)
		return nil
	}); err != nil {
		return nil, err
	}
	a.startRemote(v)
	a.st.Event("location", "Connected "+v.Name)
	return M{"id": v.ID}, nil
}

func (a *App) patchServer(r *http.Request) (any, error) {
	var in serverInput
	if err := body(r, &in); err != nil {
		return nil, err
	}
	if id(r) == 0 {
		in.Enabled = nil
		_, err := a.changeSettings(func(n *Settings) error {
			v := &Server{Name: n.LocationName, Country: n.Country, City: n.City, Addr: n.ServerAddr, Onion: n.Onion, TunnelConf: n.TunnelConf}
			if err := in.apply(v); err != nil {
				return err
			}
			n.LocationName, n.Country, n.City, n.ServerAddr, n.Onion, n.TunnelConf = v.Name, v.Country, v.City, v.Addr, v.Onion, v.TunnelConf
			return nil
		})
		return nil, err
	}
	old, err := a.st.Server(id(r))
	if err != nil {
		return nil, err
	}
	if in.Bridge != nil && *in.Bridge {
		if in.Exit == nil {
			in.Exit = &old.Exit
		}
		if err := a.checkExit(old, *in.Exit); err != nil {
			return nil, err
		}
	}
	if err := a.st.EditServer(old.ID, in.apply); err != nil {
		return nil, err
	}
	if in.Bridge != nil {
		if err := a.Sync(); err != nil { // the exit has to know its bridges
			return nil, bad("%v", err)
		}
	}
	if err := a.syncRemote(old.ID, false, false, true); err != nil && in.TunnelMode != nil {
		a.st.EditServer(old.ID, func(v *Server) error { v.TunnelConf = old.TunnelConf; return nil })
		return nil, bad("%v", err)
	}
	return nil, nil
}

// checkExit makes sure a bridge ends somewhere that can take its traffic.
func (a *App) checkExit(v *Server, exit int64) error {
	x, err := a.st.Server(exit)
	switch {
	case err != nil || x.ID == v.ID:
		return bad("choose another location for this bridge to send traffic to")
	case x.Bridge:
		return bad("%s is a bridge itself; choose a location outside the filtered country", x.Name)
	case len(a.bridgesInto(v.ID)) > 0:
		return bad("another bridge already sends its traffic to %s", v.Name)
	case !slices.ContainsFunc(a.st.Inbounds(), func(i *Inbound) bool { return i.Server == exit && i.Kind == "flux" && i.Enabled }):
		return bad("add a Flux connection to %s first", x.Name)
	}
	return nil
}

func (a *App) deleteServer(r *http.Request) (any, error) {
	v, err := a.st.Server(id(r))
	if err != nil {
		return nil, err
	}
	if v.ID == 0 {
		return nil, bad("the main server cannot be removed")
	}
	if b := a.bridgesInto(v.ID); len(b) > 0 {
		x, _ := a.st.Server(b[0])
		return nil, bad("the bridge %s sends its traffic here; choose another exit for it first", x.Name)
	}
	a.st.EditServer(v.ID, func(x *Server) error { x.Enabled = false; return nil })
	a.syncRemote(v.ID, false, false, true) // closes its connections if it can be reached
	a.stopRemote(v.ID)
	return nil, a.after(a.st.edit(func(d *Data) error {
		d.Servers = slices.DeleteFunc(d.Servers, func(o *Server) bool { return o.ID == v.ID })
		d.Inbounds = slices.DeleteFunc(d.Inbounds, func(i *Inbound) bool { return i.Server == v.ID })
		d.prune()
		return nil
	}))
}

func (a *App) changeSettings(f func(n *Settings) error) (any, error) {
	old := a.st.Settings()
	n := old
	// Decoding into a slice reuses its memory, so detach the lists first.
	n.CDNAddrs, n.BlockCountries, n.DNS = slices.Clone(old.CDNAddrs), slices.Clone(old.BlockCountries), slices.Clone(old.DNS)
	n.ExtraOutbounds, n.ExtraRules = slices.Clone(old.ExtraOutbounds), slices.Clone(old.ExtraRules)
	if err := f(&n); err != nil {
		return nil, err
	}
	if err := n.TunnelConf.check(); err != nil {
		return nil, err
	}
	n.Country = strings.ToUpper(strings.TrimSpace(n.Country))
	n.EdgePort, n.PanelPort, n.SetupDone = old.EdgePort, old.PanelPort, old.SetupDone
	n.ServerName = strings.TrimSpace(n.ServerName)
	n.SubHost = strings.ToLower(strings.TrimSpace(n.SubHost))
	n.ExtChrome, n.ExtFirefox = strings.TrimSpace(n.ExtChrome), strings.TrimSpace(n.ExtFirefox)
	switch {
	case n.SubHost != "" && !validAddr(n.SubHost):
		return nil, bad("the link address must be a host name such as sub.example.com")
	case n.ExtChrome != "" && !chromeStore.MatchString(n.ExtChrome):
		return nil, bad("that is not the address of a page in the Chrome Web Store")
	case n.ExtFirefox != "" && !firefoxStore.MatchString(n.ExtFirefox):
		return nil, bad("that is not the address of a page in Firefox Add-ons")
	case n.ServerName == "" || len(n.ServerName) > 60:
		return nil, bad("give your service a name")
	case !validAddr(n.ServerAddr):
		return nil, bad("the server address must be an IP address or a host name")
	case n.Country != "" && !countryRe.MatchString(strings.ToLower(n.Country)):
		return nil, bad("%q is not a two-letter country code", n.Country)
	case strings.TrimSpace(n.ConfigName) == "" || strings.TrimSpace(n.SubName) == "" || len(n.ConfigName)+len(n.SubName) > 400:
		return nil, bad("the name patterns cannot be empty")
	case !baseRe.MatchString(n.BasePath) || n.BasePath == "assets":
		return nil, bad("the secret path needs at least 6 letters or numbers")
	case !slices.Contains([]string{"firefox", "chrome", "safari", "edge", "ios", "android", "random"}, n.Fingerprint):
		return nil, bad("unknown browser")
	case n.SubHours < 1 || n.SubHours > 168:
		return nil, bad("the update interval must be between 1 and 168 hours")
	case len(n.DNS) == 0:
		return nil, bad("add at least one DNS server")
	}
	for _, c := range n.CDNAddrs {
		if !validAddr(c) {
			return nil, bad("%q is not an IP address or host name", c)
		}
	}
	for _, c := range n.BlockCountries {
		if !countryRe.MatchString(c) {
			return nil, bad("%q is not a two-letter country code", c)
		}
	}
	for _, i := range a.st.Inbounds() {
		if (i.Info().Tunnel || i.Kind == "flux") && (i.Path == "/"+n.BasePath || strings.HasPrefix(i.Path, "/"+n.BasePath+"/")) {
			return nil, bad("the secret path is already used by a connection")
		}
	}
	if err := a.st.SaveSettings(n); err != nil {
		return nil, err
	}
	if err := a.Sync(); err != nil {
		a.st.SaveSettings(old)
		a.Sync()
		return nil, bad("%v", err)
	}
	if err := a.tun.Apply(n, false); err != nil {
		a.st.SaveSettings(old)
		a.tun.Apply(old, false)
		return nil, bad("%v", err)
	}
	if n.BasePath != old.BasePath {
		a.buildPanel()
	}
	return a.settingsView(), nil
}

// setup creates a working server in one step.
func (a *App) setup(r *http.Request) (any, error) {
	var b struct {
		Tunnel  bool
		User    string
		Service string
		Country string
	}
	if err := body(r, &b); err != nil {
		return nil, err
	}
	s := a.st.Settings()
	if s.SetupDone {
		return nil, bad("setup has already been completed")
	}
	if b.Service = strings.TrimSpace(b.Service); b.Service != "" && len(b.Service) <= 60 {
		s.ServerName = b.Service
	}
	if !countryRe.MatchString(strings.ToLower(b.Country)) {
		return nil, bad("choose the country this server is in")
	}
	s.Country = strings.ToUpper(b.Country)
	u := &User{UUID: newUUID(), Token: randHex(16), Enabled: true, Inbounds: []int64{}, CreatedAt: time.Now().Unix()}
	if err := (userInput{Name: &b.User}).apply(u); err != nil {
		return nil, err
	}
	if _, err := a.addBest(0); err != nil {
		return nil, err
	}
	if b.Tunnel {
		s.TunnelMode = "quick"
		if err := a.tun.Apply(s, false); err != nil {
			return nil, err
		}
	}
	if err := a.st.AddUsers([]*User{u}); err != nil {
		return nil, bad("%v", err)
	}
	s.SetupDone = true
	if err := a.st.SaveSettings(s); err != nil {
		return nil, err
	}
	return M{"user": u.ID}, a.Sync()
}

func (a *App) logs(r *http.Request) (any, error) {
	b, _ := os.ReadFile(filepath.Join(a.st.dir, "tunnel.log"))
	t := strings.Split(strings.TrimSpace(string(b)), "\n")
	a.st.mu.RLock()
	ev := append([]Event{}, a.st.d.Events[max(0, len(a.st.d.Events)-200):]...)
	a.st.mu.RUnlock()
	slices.Reverse(ev)
	return M{"xray": a.xr.log.all(), "tunnel": t[max(0, len(t)-300):], "events": ev}, nil
}

func (a *App) changePassword(r *http.Request) (any, error) {
	var b struct{ Current, Name, Password string }
	if err := body(r, &b); err != nil {
		return nil, err
	}
	if !checkPassword(b.Current, a.st.Admin().Hash) {
		return nil, bad("the current password is wrong")
	}
	if len(b.Password) < 10 {
		return nil, bad("use at least 10 characters")
	}
	if b.Name = strings.TrimSpace(b.Name); b.Name == "" {
		return nil, bad("enter a username")
	}
	keep := ""
	if c, err := r.Cookie(cookieName); err == nil {
		keep = sha(c.Value)
	}
	return nil, a.st.edit(func(d *Data) error {
		d.Admin.Name, d.Admin.Hash = b.Name, hashPassword(b.Password)
		for k := range d.Sessions { // sign out everywhere else
			if k != keep {
				delete(d.Sessions, k)
			}
		}
		return nil
	})
}

func (a *App) totp(r *http.Request) (any, error) {
	var b struct{ Action, Code, Password string }
	if err := body(r, &b); err != nil {
		return nil, err
	}
	a.loginM.Lock()
	defer a.loginM.Unlock()
	switch b.Action {
	case "start":
		a.totpNw = base32.StdEncoding.WithPadding(base32.NoPadding).EncodeToString(randBytes(20))
		n := a.st.Settings().ServerName
		return M{"secret": a.totpNw, "url": "otpauth://totp/" + url.PathEscape(n+":"+a.st.Admin().Name) + "?secret=" + a.totpNw + "&issuer=" + url.PathEscape(n)}, nil
	case "enable":
		if a.totpNw == "" || matchTOTP(a.totpNw, b.Code, time.Now()) == 0 {
			return nil, bad("that code is not right; check the time on your phone")
		}
		sec := a.totpNw
		a.totpNw = ""
		return nil, a.st.edit(func(d *Data) error { d.Admin.TOTP = sec; return nil })
	case "disable":
		if !checkPassword(b.Password, a.st.Admin().Hash) {
			return nil, bad("the password is wrong")
		}
		return nil, a.st.edit(func(d *Data) error { d.Admin.TOTP = ""; return nil })
	}
	return nil, bad("unknown action")
}

// restore replaces users, connections and settings. This server keeps its own address, ports and administrator.
func (a *App) restore(r *http.Request) (any, error) {
	b, err := io.ReadAll(http.MaxBytesReader(nil, r.Body, 64<<20))
	if err != nil {
		return nil, bad("the file is too large")
	}
	n, err := parseData(b)
	if err != nil {
		return nil, bad("this is not an AcclineVPN backup: %v", err)
	}
	for _, i := range n.Inbounds {
		if _, ok := kinds[i.Kind]; !ok {
			return nil, bad("the backup has an unknown connection type %q", i.Kind)
		}
	}
	prev := a.st.Snapshot()
	put := func(n Data) error {
		return a.st.edit(func(d *Data) error {
			n.Settings.ServerAddr, n.Settings.PanelPort, n.Settings.EdgePort, n.Settings.BasePath = d.Settings.ServerAddr, d.Settings.PanelPort, d.Settings.EdgePort, d.Settings.BasePath
			n.Admin, n.Sessions, n.Tokens = d.Admin, d.Sessions, d.Tokens
			*d = n
			return nil
		})
	}
	os.WriteFile(filepath.Join(a.st.dir, "before-restore.json"), prev, 0o600)
	if err := put(n); err != nil {
		return nil, err
	}
	if err := a.Sync(); err != nil {
		if o, e := parseData(prev); e == nil {
			put(o)
			a.Sync()
		}
		return nil, bad("the backup was not restored: %v", err)
	}
	a.restartRemotes()
	a.st.Event("backup", "Restored a backup")
	return nil, a.tun.Apply(a.st.Settings(), false)
}

func (a *App) restartRemotes() {
	a.remMu.Lock()
	for id, r := range a.rem {
		r.stop()
		delete(a.rem, id)
	}
	a.remMu.Unlock()
	for _, v := range a.st.Servers()[1:] {
		a.startRemote(v)
	}
}
