package main

import (
	"compress/gzip"
	"crypto/sha256"
	"embed"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"html/template"
	"io"
	"net"
	"net/http"
	"net/url"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"
)

// AcclineVPN on an iPhone's Home Screen. Apple allows VPN apps only from paid accounts, so this is a page that opens full
// screen from its own icon, and the iPhone's own IKEv2 client does the work. A profile carries the icon and one rule:
// when anything opens an address under homeTrigger, iOS starts the VPN that is ticked in its settings. That is what the
// Connect button does. Disconnect asks the server to end the phone's session. The page itself is the real app, built from
// the same source (app/src/clip.jsx) into web/dist/home.

const (
	homeFile    = "acclinevpn.mobileconfig"
	devCookie   = "tv-phone"          // the phone's name, in the browser that installed the profile
	homeTrigger = "traverse.internal" // .internal is never a public name, so it cannot be opened without the VPN
)

var (
	//go:embed web/home-icons/*.png
	homeIcons embed.FS // the Home Screen icon in the color of every palette
	//go:embed web/home.html
	homeHTML string
	//go:embed web/home-sw.js
	homeSW    string
	homeTpl   = template.Must(template.New("h").Parse(homeHTML))
	homeRe    = regexp.MustCompile(`^(app\.js|app\.css|vazir\.woff2|earth/[a-z]+\.png|flags/[A-Z]{2}\.svg)$`)
	paletteRe = regexp.MustCompile(`^[a-z]{3,12}$`)
	homeVer   = func() string { // changes with every build, so that a phone never mixes two of them
		h := sha256.New()
		for _, n := range []string{"app.js", "app.css"} {
			b, _ := distFS.ReadFile("web/dist/home/" + n)
			h.Write(b)
		}
		return hex.EncodeToString(h.Sum(nil)[:6])
	}()
)

// homeDoors are the names that start the VPN. Some versions of iOS do not match a name with a star, so a number of them is
// also written out, and the page uses those in turn.
var homeDoors = func() string {
	s := "<string>" + homeTrigger + "</string><string>*." + homeTrigger + "</string>"
	for i := range 40 {
		s += fmt.Sprintf("<string>k%d.%s</string>", i, homeTrigger)
	}
	return s
}()

// homeRules lets the page start the VPN. "If needed" means that the name could not be looked up, but some providers answer
// every name with an address of their own, and iOS then sees no need. So it also has to reach a website that is never there.
// Switching the VPN in Settings can switch the rule off with it. The person must be able to switch it on again, so it is not locked.
var homeRules = `<key>OnDemandEnabled</key><integer>1</integer><key>OnDemandRules</key><array><dict><key>Action</key><string>EvaluateConnection</string><key>ActionParameters</key><array><dict><key>Domains</key><array>` + homeDoors + `</array><key>DomainAction</key><string>ConnectIfNeeded</string><key>RequiredURLStringProbe</key><string>https://127.0.0.1:9/</string></dict></array></dict></array>`

// homeProfile is the iPhone profile: one VPN entry with the Connect rule, and the Home Screen icon. It has the same
// identifiers as the plain one, so either replaces the other. dev is the name the phone goes by from now on.
func (a *App) homeProfile(u *User, lang, dev, palette string) ([]byte, bool) {
	link, e := a.subURL(u), a.entry(u)
	if link == "" || e == nil {
		return nil, false
	}
	if !paletteRe.MatchString(palette) {
		palette = "sky"
	}
	if link += "/home/?d=" + dev + "&v=" + a.profileVer(u) + "&c=" + palette; lang == "fa" || lang == "en" {
		link += "&l=" + lang
	}
	id := strings.ToUpper(id2("iphoneclip" + u.UUID))
	return a.appleProfile(u, homeRules, `
<dict><key>PayloadType</key><string>com.apple.webClip.managed</string><key>PayloadIdentifier</key><string>ac.accountor.traverse.iphone.clip.`+id+`</string><key>PayloadUUID</key><string>`+id+`</string><key>PayloadVersion</key><integer>1</integer><key>PayloadDisplayName</key><string>AcclineVPN</string><key>Label</key><string>AcclineVPN</string><key>URL</key><string>`+xmlEsc(link)+`</string><key>FullScreen</key><true/><key>IsRemovable</key><true/><key>Precomposed</key><true/><key>IgnoreManifestScope</key><true/><key>Icon</key><data>`+base64.StdEncoding.EncodeToString(homeIcon(palette))+`</data></dict>`, dev, e.ID)
}

// profileRev grows when the profile itself has to be installed anew on every iPhone, such as for another name or icon.
const profileRev = 5

// profileVer changes when an installed profile no longer fits: another server, certificate, login, name or address. The icon
// opens the page with the one that it was made for, so the page notices.
func (a *App) profileVer(u *User) string {
	s, e := a.st.Settings(), a.entry(u)
	if e == nil {
		return ""
	}
	link := a.subURL(u)
	if x, err := url.Parse(link); err == nil && strings.HasSuffix(x.Hostname(), ".trycloudflare.com") {
		link = "" // changes by itself, and the page finds its way
	}
	return strconv.Itoa(profileRev) + "." + sha(strings.Join([]string{e.Addr, s.ServerName, s.VPNCA, vpnLogins(a.st.Users())[u.ID], vpnPass(u), link}, "|"))[:10]
}

// homeInfo describes the page's app: its version and what is new.
var homeInfo = func() (m M) {
	b, _ := distFS.ReadFile("web/dist/home/ver.json")
	json.Unmarshal(b, &m)
	return
}()

// homeIcon is the icon in the palette that the phone uses. iOS keeps the one that it was installed with, so the page offers
// to install the profile again after a change of colors.
func homeIcon(palette string) []byte {
	if b, err := homeIcons.ReadFile("web/home-icons/" + palette + ".png"); err == nil {
		return b
	}
	b, _ := homeIcons.ReadFile("web/home-icons/sky.png")
	return b
}

// serveHome answers the Home Screen page's own addresses, and reports whether file was one of them.
func (a *App) serveHome(w http.ResponseWriter, r *http.Request, u *User, file string) bool {
	h := w.Header()
	switch file {
	case homeFile, "traverse.mobileconfig":
		if !u.CanConnect(time.Now().Unix()) {
			sorry(w, r, "ended")
			return true
		}
		dev, known := devOf(r), false // an update keeps the phone's name, and with it the location and settings
		if c, err := r.Cookie(devCookie); dev == "" && err == nil && phoneRe.MatchString(c.Value) {
			dev = c.Value // installed again from Safari: with another name, an icon that is still there would watch a phone that is gone
		}
		_, phones := u.copyUse()
		for _, p := range phones {
			known = known || p.ID == dev
		}
		if known {
			a.phones.quit(dev) // iOS ends the VPN while it takes the new profile
		} else {
			dev = "iphone-" + randHex(5)
		}
		b, ok := a.homeProfile(u, r.URL.Query().Get("l"), dev, r.URL.Query().Get("c"))
		if !ok {
			notFound(w)
			return true
		}
		ver := a.profileVer(u) // before the store is locked
		a.phoneOf(u.ID, dev, func(p *Phone) { p.Ver = ver })
		http.SetCookie(w, &http.Cookie{Name: devCookie, Value: dev, Path: "/s/" + u.Token + "/", MaxAge: 400 * 86400, Secure: true, HttpOnly: true, SameSite: http.SameSiteLaxMode})
		h.Set("Content-Type", profileType) // and nothing that says "attachment": Safari would keep it as a file
		h.Set("Cache-Control", "no-store")
		w.Write(b)
	case "home": // icons from before 2.16 open this address
		to := "/s/" + u.Token + "/home/"
		if q := r.URL.RawQuery; q != "" {
			to += "?" + q
		}
		http.Redirect(w, r, to, http.StatusFound)
	case "home/":
		// Nothing here waits for another server: the page opens first and asks about the connection afterwards.
		dev := devOf(r)
		_, ok := a.iphoneProfile(u)
		if dev != "" {
			a.phoneOf(u.ID, dev, nil)
		}
		nonce := randHex(12)
		h.Set("Content-Type", "text/html; charset=utf-8")
		h.Set("Cache-Control", "no-store")
		h.Set("X-Robots-Tag", "noindex")
		h.Set("Referrer-Policy", "no-referrer")
		h.Set("Content-Security-Policy", "default-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://*."+homeTrigger+"; frame-src https://*."+homeTrigger+"; font-src 'self'; connect-src 'self' https://*.cloudflare.com https://*."+homeTrigger+"; worker-src 'self'; manifest-src 'self'; script-src 'self' 'nonce-"+nonce+"'; frame-ancestors 'none'")
		var out io.Writer = w
		if strings.Contains(r.Header.Get("Accept-Encoding"), "gzip") {
			h.Set("Content-Encoding", "gzip")
			z := gzip.NewWriter(w)
			defer z.Close()
			out = z
		}
		key := ""
		if k, err := a.pushKey(); err == nil {
			key = base64.RawURLEncoding.EncodeToString(k.PublicKey().Bytes())
		}
		homeTpl.Execute(out, M{"Nonce": nonce, "V": homeVer, "Q": template.URL(r.URL.RawQuery), "Data": M{
			"server": a.st.Settings().ServerName, "ready": ok || !u.CanConnect(time.Now().Unix()), "trigger": homeTrigger, "at": time.Now().Unix(), "now": a.planState(u, clientIP(r)), "outs": a.phoneOuts(u), "sub": a.homeSub(u, dev), "v": homeVer, "profile": a.profileVer(u), "push": key}})
	case "home/ver":
		h.Set("Cache-Control", "no-store")
		mine := ""
		for _, p := range u.Phones {
			if p.ID == devOf(r) {
				mine = p.Ver
			}
		}
		reply(w, 200, M{"v": homeVer, "version": homeInfo["version"], "notes": homeInfo["notes"], "profile": a.profileVer(u), "mine": mine})
	case "home/manifest.json":
		h.Set("Content-Type", "application/manifest+json")
		h.Set("Cache-Control", "no-cache")
		b, _ := json.Marshal(M{"name": "AcclineVPN", "short_name": "AcclineVPN", "display": "standalone", "start_url": "./?" + r.URL.RawQuery, "scope": "./", "background_color": "#f3f5f8", "theme_color": "#f3f5f8",
			"icons": []M{{"src": "icon.png?c=" + url.QueryEscape(r.URL.Query().Get("c")), "type": "image/png", "sizes": "180x180"}}})
		w.Write(b)
	case "home/sub":
		h.Set("Cache-Control", "no-store")
		a.zoned(u, r)
		reply(w, 200, a.homeSub(u, devOf(r)))
	case "home/more":
		h.Set("Cache-Control", "no-store")
		reply(w, 200, a.homeMore(u))
	case "home/icon.png":
		h.Set("Cache-Control", "max-age=86400")
		sendAsset(w, r, "icon.png", homeIcon(r.URL.Query().Get("c")))
	case "home/kalameh-400.ttf":
		a.font(w, r)
	case "home-sw.js":
		h.Set("Content-Type", "text/javascript")
		h.Set("Cache-Control", "no-cache")
		w.Write([]byte(homeSW))
	case "state":
		h.Set("Cache-Control", "no-store")
		q := r.URL.Query()
		if dev := devOf(r); dev != "" {
			reply(w, 200, a.phoneState(a.planState(u, clientIP(r)), u, dev, clientIP(r), q.Get("exit")))
			return true
		}
		reply(w, 200, a.homeState(u, clientIP(r), q.Get("exit"), q.Get("ip")))
	case "go":
		dev := devOf(r)
		if r.Method != "POST" || dev == "" {
			http.Error(w, "use POST", http.StatusMethodNotAllowed)
			return true
		}
		h.Set("Cache-Control", "no-store")
		if err := a.phoneGo(u, dev, r.URL.Query().Get("to")); err != nil {
			reply(w, 409, M{"error": err.Error()})
			return true
		}
		reply(w, 200, M{"ok": true})
	case "set":
		dev := devOf(r)
		if r.Method != "POST" || dev == "" {
			http.Error(w, "use POST", http.StatusMethodNotAllowed)
			return true
		}
		h.Set("Cache-Control", "no-store")
		var s PhoneSet
		err := body(r, &s)
		if err == nil {
			err = a.phoneSet(u, dev, s)
		}
		if err != nil {
			reply(w, 409, M{"error": err.Error()})
			return true
		}
		reply(w, 200, M{"ok": true})
	case "push":
		dev := devOf(r)
		if r.Method != "POST" || dev == "" {
			http.Error(w, "use POST", http.StatusMethodNotAllowed)
			return true
		}
		h.Set("Cache-Control", "no-store")
		var s PushSub
		err := body(r, &s)
		if err == nil {
			err = a.setPush(u, dev, &s)
		}
		if err != nil {
			reply(w, 409, M{"error": err.Error()})
			return true
		}
		reply(w, 200, M{"ok": true})
	case "off":
		if r.Method != "POST" {
			http.Error(w, "use POST", http.StatusMethodNotAllowed)
			return true
		}
		h.Set("Cache-Control", "no-store")
		q := r.URL.Query()
		if dev := devOf(r); dev != "" {
			a.phones.quit(dev)
			reply(w, 200, M{"ended": a.phoneOff(u, dev)})
			return true
		}
		reply(w, 200, M{"ended": a.homeOff(u, clientIP(r), q.Get("exit"), q.Get("ip"))})
	default:
		n, ok := strings.CutPrefix(file, "home/")
		if !ok {
			return false
		}
		b, err := distFS.ReadFile("web/dist/home/" + n)
		if !homeRe.MatchString(n) || err != nil {
			notFound(w)
			return true
		}
		h.Set("Cache-Control", "max-age=31536000, immutable")
		sendAsset(w, r, n, b)
	}
	return true
}

// homeSub is the user's subscription as the page's app reads it: the locations that this phone can choose, or, for a profile
// from before 2.17, those that its own VPN settings list.
func (a *App) homeSub(u *User, dev string) M {
	links, at := []string{}, []int64{}
	if u.CanConnect(time.Now().Unix()) && dev != "" {
		for _, v := range a.phonePlaces(u, a.entry(u)) {
			x := url.URL{Scheme: "ikev2", User: url.UserPassword("iphone", "settings"), Host: v.Addr, Fragment: render(a.st.Settings().ConfigName, a.st.Settings(), u, v, "IKEv2")}
			links, at = append(links, x.String()), append(at, v.ID)
		}
	} else if u.CanConnect(time.Now().Unix()) {
		l, w := a.nativeLinks(u, "")
		for i, x := range l {
			if strings.HasPrefix(x, "ikev2://") {
				if y, err := url.Parse(x); err == nil { // the page needs neither the password nor the certificate
					y.User, y.RawQuery = url.UserPassword("iphone", "settings"), ""
					x = y.String()
				}
				links, at = append(links, x), append(at, w[i])
			}
		}
	}
	h := a.subHeaders(u)
	h["traverse-places"] = a.places(at)
	return M{"body": strings.Join(links, "\n"), "headers": h}
}

// homeMore lists what the page itself cannot run and opens in other apps instead.
func (a *App) homeMore(u *User) M {
	ks := []string{}
	if u.CanConnect(time.Now().Unix()) {
		for _, e := range a.endpoints(u, false) {
			if !slices.Contains(ks, e.In.Kind) {
				ks = append(ks, e.In.Kind)
			}
		}
	}
	vpn := a.vpnFiles(u)
	if vpn == nil {
		vpn = []M{}
	}
	return M{"server": a.st.Settings().ServerName, "sub": a.subURL(u), "kinds": ks, "vpn": vpn, "login": vpnLogins(a.st.Users())[u.ID], "pass": vpnPass(u)}
}

func (a *App) planState(u *User, ip string) M {
	return M{"time": time.Now().Unix(), "status": u.Status, "can": u.CanConnect(time.Now().Unix()), "used": u.Used, "quota": u.Quota, "expires": u.ExpiresAt, "days": u.StartDays, "ip": ip, "on": false, "out": ip, "loc": a.countryOf(ip)}
}

// homeState tells the page about the plan and whether this phone's traffic comes through one of the servers.
func (a *App) homeState(u *User, ip, exit, own string) M {
	out := a.planState(u, ip)
	if v := a.homeServer(u, ip, exit); v != nil {
		out["on"], out["cc"], out["city"], out["id"] = true, strings.ToUpper(v.Country), v.City, v.ID
		out["addr"] = v.Addr
		out["out"], out["loc"] = a.seenAs(v)
		if x := a.homeUse(u, v, ip, own); x.Secs > 0 || x.In+x.Out > 0 {
			out["up"], out["down"], out["secs"] = x.In, x.Out, x.Secs // what the server received is what the phone sent
		}
	}
	return out
}

// homeServer finds the server a phone is connected to. Through a location, the panel sees that location's address. On
// the panel's own server iOS keeps traffic to the VPN server outside the tunnel, so the panel sees the phone's real one.
// exit is the address other sites see, which the page looks up itself. Without it the live sessions decide, but those
// can also belong to another device on the same network, or to a phone that dropped off without saying so.
func (a *App) homeServer(u *User, ip, exit string) *Server {
	p, x := net.ParseIP(ip), net.ParseIP(exit)
	if p == nil {
		return nil
	}
	_, inside, _ := net.ParseCIDR(vpnNet)
	var main *Server
	for _, v := range a.st.Servers() {
		if v.ID == 0 {
			main = v
		}
		if v.Enabled && !v.Bridge && (hostIs(v.Addr, p) || x != nil && hostIs(v.Addr, x)) {
			return v
		}
	}
	if main == nil || x != nil && x.Equal(p) {
		return nil
	}
	if inside.Contains(p) || len(a.xr.phones(vpnLogins(a.st.Users())[u.ID], ip)) > 0 {
		return main
	}
	return nil
}

var hostSeen sync.Map // name -> hostIPs

type hostIPs struct {
	at time.Time
	l  []net.IP
}

func hostIs(host string, ip net.IP) bool {
	if x := net.ParseIP(host); x != nil {
		return x.Equal(ip)
	}
	c, ok := hostSeen.Load(host)
	if !ok || time.Since(c.(hostIPs).at) > 5*time.Minute {
		l, _ := net.LookupIP(host)
		c = hostIPs{time.Now(), l}
		hostSeen.Store(host, c)
	}
	for _, x := range c.(hostIPs).l {
		if x.Equal(ip) {
			return true
		}
	}
	return false
}

// homeOff ends the phone's session on the server it is connected to. own is the phone's address without the VPN.
func (a *App) homeOff(u *User, ip, exit, own string) int {
	v := a.homeServer(u, ip, exit)
	if v == nil {
		return 0
	}
	q := vpnOff{Login: vpnLogins(a.st.Users())[u.ID], IP: own}
	if v.ID == 0 {
		if len(a.xr.phones(q.Login, ip)) > 0 {
			q.IP = ip
		}
		return a.xr.vpnOff(q)
	}
	n := 0
	if r := a.remote(v.ID); r != nil {
		r.post(v, "/agent/vpn-off", q, &n) // a location from before 2.14 does not know this and ends nothing
	}
	return n
}

// vpnOff names a phone, by the name in its profile, or else by its login and address.
type vpnOff struct {
	Login, IP, Dev string
	From           string // where the question came from
}

// vpnUse is what one phone's session has carried so far, seen from the server, and for how long.
type vpnUse struct {
	In, Out, Secs, Idle int64
	Up                  bool
	Lost                bool `json:",omitempty"` // the sessions could not be read, which says nothing about the phone
	Try                 bool // a phone at the asked address is just connecting, and has not said yet which one it is
}

func (a *App) homeUse(u *User, v *Server, ip, own string) (n vpnUse) {
	q := vpnOff{Login: vpnLogins(a.st.Users())[u.ID], IP: own}
	if v.ID == 0 {
		if len(a.xr.phones(q.Login, ip)) > 0 {
			q.IP = ip
		}
		return a.xr.vpnUse(q)
	}
	if r := a.remote(v.ID); r != nil {
		r.post(v, "/agent/vpn-use", q, &n) // a location from before 2.16 does not know this
	}
	return
}

func (x *Xray) vpnUse(q vpnOff) vpnUse {
	s, ok := x.phone(q)
	if !ok && x.ikeSessions(func(session) bool { return false }) == nil {
		return vpnUse{Lost: true}
	}
	if !ok {
		return vpnUse{Try: q.From != "" && x.dialing(q.From)}
	}
	return vpnUse{In: s.in, Out: s.out, Secs: max(1, s.secs), Idle: s.idle, Up: true}
}

// phones lists a user's IKEv2 sessions, only those from ip when it is given.
func (x *Xray) phones(login, ip string) []session {
	if login == "" {
		return nil
	}
	return x.ikeSessions(func(s session) bool { return s.login == login && (ip == "" || s.ip == ip || s.vip == ip) })
}

func (x *Xray) ikeSessions(ok func(session) bool) (l []session) {
	x.mu.Lock()
	m := x.vpn
	x.mu.Unlock()
	if m == nil {
		return nil
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.last == nil || !m.last.has("ikev2") {
		return nil
	}
	out, err := sysRun("swanctl", "--list-sas", "--raw")
	if err != nil {
		return nil
	}
	l = []session{} // not nil: it could be asked
	for _, s := range parseSAs(out) {
		if ok(s) {
			l = append(l, s)
		}
	}
	return
}

func (x *Xray) dialing(ip string) bool {
	x.mu.Lock()
	m := x.vpn
	x.mu.Unlock()
	if m == nil {
		return false
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.last == nil || !m.last.has("ikev2") {
		return false
	}
	out, err := sysRun("swanctl", "--list-sas", "--raw")
	return err == nil && connecting(out, ip)
}

func (x *Xray) byName(dev string) []session {
	return x.ikeSessions(func(s session) bool { return s.dev == dev })
}

// phone finds one phone's session: the newest from its address, or else the user's only one.
func (x *Xray) phone(q vpnOff) (s session, ok bool) {
	var l []session
	if q.Dev != "" {
		if l = x.byName(q.Dev); len(l) == 0 {
			return s, false
		}
	} else if q.IP != "" {
		l = x.phones(q.Login, q.IP)
	}
	if len(l) == 0 {
		if l = x.phones(q.Login, ""); len(l) != 1 {
			return s, false
		}
	}
	return slices.MaxFunc(l, func(a, b session) int { x, _ := strconv.Atoi(a.kill); y, _ := strconv.Atoi(b.kill); return x - y }), true
}

// vpnOff ends one phone's session. Someone's devices elsewhere are never signed out by guessing.
func (x *Xray) vpnOff(q vpnOff) int {
	var l []session
	if q.Dev != "" { // all of them: one may be left over from before the phone changed networks
		l = x.byName(q.Dev)
	} else if s, ok := x.phone(q); ok {
		l = []session{s}
	}
	for _, s := range l {
		go func() {
			time.Sleep(300 * time.Millisecond) // the answer may travel through the session itself
			hangUp(s.kill)
		}()
	}
	return len(l)
}
