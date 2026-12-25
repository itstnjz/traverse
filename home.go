package main

import (
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"html/template"
	"net"
	"net/http"
	"net/url"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	_ "embed"
)

// Traverse on an iPhone's Home Screen. Apple allows VPN apps only from paid accounts, so this is a page that opens full
// screen from its own icon, and the iPhone's own IKEv2 client does the work. A profile carries the icon and one rule:
// when anything opens an address under homeTrigger, iOS starts the VPN that is ticked in its settings. That is what the
// Connect button does. Disconnect asks the server to end the phone's session. The page itself is the real app, built from
// the same source (app/src/clip.jsx) into web/dist/home.

const (
	homeFile    = "traverse.mobileconfig"
	homeTrigger = "traverse.internal" // .internal is never a public name, so it cannot be opened without the VPN
)

var (
	//go:embed web/icon.png
	homeIcon []byte
	//go:embed web/home.html
	homeHTML string
	//go:embed web/home-sw.js
	homeSW  string
	homeTpl = template.Must(template.New("h").Parse(homeHTML))
	homeRe  = regexp.MustCompile(`^(app\.js|app\.css|onest\.woff2|vazir\.woff2|earth/[a-z]+\.png|flags/[A-Z]{2}\.svg)$`)
	homeVer = func() string { // changes with every build, so that a phone never mixes two of them
		h := sha256.New()
		for _, n := range []string{"app.js", "app.css"} {
			b, _ := distFS.ReadFile("web/dist/home/" + n)
			h.Write(b)
		}
		return hex.EncodeToString(h.Sum(nil)[:6])
	}()
)

const homeRules = `<key>OnDemandEnabled</key><integer>1</integer><key>OnDemandRules</key><array><dict><key>Action</key><string>EvaluateConnection</string><key>ActionParameters</key><array><dict><key>Domains</key><array><string>*.` + homeTrigger + `</string></array><key>DomainAction</key><string>ConnectIfNeeded</string></dict></array></dict></array>`

// homeProfile is the iPhone profile with the Connect rule and the Home Screen icon. It has the same identifiers as the
// plain one, so either replaces the other.
func (a *App) homeProfile(u *User, lang string) ([]byte, bool) {
	link := a.subURL(u)
	if link == "" {
		return nil, false
	}
	if link += "/home/"; lang == "fa" || lang == "en" {
		link += "?l=" + lang
	}
	id := strings.ToUpper(id2("iphoneclip" + u.UUID))
	return a.appleProfile(u, homeRules, `
<dict><key>PayloadType</key><string>com.apple.webClip.managed</string><key>PayloadIdentifier</key><string>ac.accountor.traverse.iphone.clip.`+id+`</string><key>PayloadUUID</key><string>`+id+`</string><key>PayloadVersion</key><integer>1</integer><key>PayloadDisplayName</key><string>Traverse</string><key>Label</key><string>Traverse</string><key>URL</key><string>`+xmlEsc(link)+`</string><key>FullScreen</key><true/><key>IsRemovable</key><true/><key>Precomposed</key><true/><key>IgnoreManifestScope</key><true/><key>Icon</key><data>`+base64.StdEncoding.EncodeToString(homeIcon)+`</data></dict>`)
}

// serveHome answers the Home Screen page's own addresses, and reports whether file was one of them.
func (a *App) serveHome(w http.ResponseWriter, r *http.Request, u *User, file string) bool {
	h := w.Header()
	switch file {
	case homeFile:
		b, ok := a.homeProfile(u, r.URL.Query().Get("l"))
		if !ok {
			notFound(w)
			return true
		}
		h.Set("Content-Type", "application/x-apple-aspen-config")
		h.Set("Content-Disposition", `attachment; filename="`+homeFile+`"`)
		h.Set("Cache-Control", "no-store")
		w.Write(b)
	case "home": // icons from before 2.16 open this address
		to := "/s/" + u.Token + "/home/"
		if q := r.URL.RawQuery; q != "" {
			to += "?" + q
		}
		http.Redirect(w, r, to, http.StatusFound)
	case "home/":
		_, ok := a.iphoneProfile(u)
		nonce := randHex(12)
		h.Set("Content-Type", "text/html; charset=utf-8")
		h.Set("Cache-Control", "no-store")
		h.Set("X-Robots-Tag", "noindex")
		h.Set("Referrer-Policy", "no-referrer")
		h.Set("Content-Security-Policy", "default-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self' https://www.cloudflare.com https://speed.cloudflare.com https://*."+homeTrigger+"; worker-src 'self'; script-src 'self' 'nonce-"+nonce+"'; frame-ancestors 'none'")
		homeTpl.Execute(w, M{"Nonce": nonce, "V": homeVer, "Data": M{
			"server": a.st.Settings().ServerName, "ready": ok || !u.CanConnect(time.Now().Unix()), "trigger": homeTrigger, "now": a.homeState(u, clientIP(r), "", ""), "sub": a.homeSub(u)}})
	case "home/sub":
		h.Set("Cache-Control", "no-store")
		reply(w, 200, a.homeSub(u))
	case "home/icon.png":
		subAsset(w, r, "icon.png")
	case "home/kalameh-400.ttf":
		a.font(w, r)
	case "home-sw.js":
		h.Set("Content-Type", "text/javascript")
		h.Set("Cache-Control", "no-cache")
		w.Write([]byte(homeSW))
	case "state":
		h.Set("Cache-Control", "no-store")
		reply(w, 200, a.homeState(u, clientIP(r), r.URL.Query().Get("exit"), r.URL.Query().Get("ip")))
	case "off":
		if r.Method != "POST" {
			http.Error(w, "use POST", http.StatusMethodNotAllowed)
			return true
		}
		h.Set("Cache-Control", "no-store")
		q := r.URL.Query()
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

// homeSub is the user's subscription as the page's app reads it: only the locations that the iPhone's own VPN can use.
func (a *App) homeSub(u *User) M {
	links, at := []string{}, []int64{}
	if u.CanConnect(time.Now().Unix()) {
		l, w := a.nativeLinks(u)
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

// homeState tells the page about the plan and whether this phone's traffic comes through one of the servers.
func (a *App) homeState(u *User, ip, exit, own string) M {
	out := M{"status": u.Status, "can": u.CanConnect(time.Now().Unix()), "used": u.Used, "quota": u.Quota, "expires": u.ExpiresAt, "days": u.StartDays, "ip": ip, "on": false}
	if v := a.homeServer(u, ip, exit); v != nil {
		out["on"], out["cc"], out["city"], out["id"] = true, strings.ToUpper(v.Country), v.City, v.ID
		out["addr"] = v.Addr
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

type vpnOff struct{ Login, IP string }

// vpnUse is what one phone's session has carried so far, seen from the server, and for how long.
type vpnUse struct{ In, Out, Secs int64 }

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
	if !ok {
		return vpnUse{}
	}
	return vpnUse{s.in, s.out, max(1, s.secs)}
}

// phones lists a user's IKEv2 sessions, only those from ip when it is given.
func (x *Xray) phones(login, ip string) (l []session) {
	x.mu.Lock()
	m := x.vpn
	x.mu.Unlock()
	if m == nil || login == "" {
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
	for _, s := range parseSAs(out) {
		if s.login == login && (ip == "" || s.ip == ip || s.vip == ip) {
			l = append(l, s)
		}
	}
	return
}

// phone finds one phone's session: the newest from its address, or else the user's only one.
func (x *Xray) phone(q vpnOff) (s session, ok bool) {
	var l []session
	if q.IP != "" {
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
	s, ok := x.phone(q)
	if !ok {
		return 0
	}
	go func() {
		time.Sleep(400 * time.Millisecond) // the answer may travel through the session itself
		sysRun("swanctl", "--terminate", "--ike-id", s.kill, "--force")
	}()
	return 1
}
