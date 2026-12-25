package main

import (
	"bytes"
	"encoding/base64"
	"html/template"
	"net"
	"net/http"
	"strings"
	"sync"
	"time"

	_ "embed"
)

// Traverse on an iPhone's Home Screen. Apple allows VPN apps only from paid accounts, so this is a page that opens full
// screen from its own icon, and the iPhone's own IKEv2 client does the work. A profile carries the icon and one rule:
// when anything opens an address under homeTrigger, iOS starts the VPN that is ticked in its settings. That is what the
// Connect button does. Disconnect asks the server to end the phone's session.

const (
	homeFile    = "traverse.mobileconfig"
	homeTrigger = "traverse.internal" // .internal is never a public name, so it cannot be opened without the VPN
)

var (
	//go:embed web/icon.png
	homeIcon []byte
	//go:embed web/home.html
	homeHTML string
	//go:embed web/home.css
	homeCSS string
	//go:embed web/home.js
	homeJS string
	//go:embed web/home-sw.js
	homeSW  string
	homeTpl = template.Must(template.New("h").Parse(homeHTML))
)

const homeRules = `<key>OnDemandEnabled</key><integer>1</integer><key>OnDemandRules</key><array><dict><key>Action</key><string>EvaluateConnection</string><key>ActionParameters</key><array><dict><key>Domains</key><array><string>*.` + homeTrigger + `</string></array><key>DomainAction</key><string>ConnectIfNeeded</string></dict></array></dict></array>`

// homeProfile is the iPhone profile with the Connect rule and the Home Screen icon. It has the same identifiers as the
// plain one, so either replaces the other.
func (a *App) homeProfile(u *User, lang string) ([]byte, bool) {
	link := a.subURL(u)
	if link == "" {
		return nil, false
	}
	if link += "/home"; lang == "fa" || lang == "en" {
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
	case "home":
		_, ok := a.iphoneProfile(u)
		nonce := randHex(12)
		h.Set("Content-Type", "text/html; charset=utf-8")
		h.Set("Cache-Control", "no-store")
		h.Set("X-Robots-Tag", "noindex")
		h.Set("Referrer-Policy", "no-referrer")
		h.Set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self' https://*."+homeTrigger+"; worker-src 'self'; script-src 'nonce-"+nonce+"'; frame-ancestors 'none'")
		homeTpl.Execute(w, M{"Nonce": nonce, "Base": "/s/" + u.Token, "CSS": template.CSS(homeCSS), "JS": template.JS(homeJS), "Data": M{
			"server": a.st.Settings().ServerName, "ready": ok || !u.CanConnect(time.Now().Unix()), "trigger": homeTrigger, "now": a.homeState(u, clientIP(r))}})
	case "home-sw.js":
		h.Set("Content-Type", "text/javascript")
		h.Set("Cache-Control", "no-cache")
		w.Write([]byte(homeSW))
	case "state":
		h.Set("Cache-Control", "no-store")
		reply(w, 200, a.homeState(u, clientIP(r)))
	case "off":
		if r.Method != "POST" {
			http.Error(w, "use POST", http.StatusMethodNotAllowed)
			return true
		}
		h.Set("Cache-Control", "no-store")
		reply(w, 200, M{"ended": a.homeOff(u, clientIP(r), r.URL.Query().Get("ip"))})
	default:
		return false
	}
	return true
}

// homeState tells the page about the plan and whether this phone's traffic comes through one of the servers.
func (a *App) homeState(u *User, ip string) M {
	out := M{"status": u.Status, "can": u.CanConnect(time.Now().Unix()), "used": u.Used, "quota": u.Quota, "expires": u.ExpiresAt, "days": u.StartDays, "ip": ip, "on": false}
	if v := a.homeServer(u, ip); v != nil {
		out["on"], out["cc"], out["city"], out["id"] = true, strings.ToUpper(v.Country), v.City, v.ID
	}
	return out
}

// homeServer finds the server a phone is connected to. Through a location, the panel sees that location's address. On
// the panel's own server iOS keeps traffic to the VPN server outside the tunnel, so there the live sessions decide.
func (a *App) homeServer(u *User, ip string) *Server {
	p := net.ParseIP(ip)
	if p == nil {
		return nil
	}
	_, inside, _ := net.ParseCIDR(vpnNet)
	var main *Server
	for _, v := range a.st.Servers() {
		if v.ID == 0 {
			main = v
		}
		if v.Enabled && !v.Bridge && hostIs(v.Addr, p) {
			return v
		}
	}
	if main == nil {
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
func (a *App) homeOff(u *User, ip, own string) int {
	v := a.homeServer(u, ip)
	if v == nil {
		return 0
	}
	q := vpnOff{Login: vpnLogins(a.st.Users())[u.ID], IP: own}
	if v.ID == 0 {
		if p := net.ParseIP(ip); p != nil && !bytes.HasPrefix(p.To4(), []byte{10, 66}) {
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
		if s.login == login && (ip == "" || s.ip == ip) {
			l = append(l, s)
		}
	}
	return
}

// vpnOff ends one phone's session: the one from its address, or else the user's only one. Someone's other devices are
// never signed out by guessing.
func (x *Xray) vpnOff(q vpnOff) int {
	var l []session
	if q.IP != "" {
		l = x.phones(q.Login, q.IP)
	}
	if len(l) == 0 {
		if l = x.phones(q.Login, ""); len(l) != 1 {
			return 0
		}
	}
	go func() {
		time.Sleep(400 * time.Millisecond) // the answer may travel through the session itself
		for _, s := range l {
			sysRun("swanctl", "--terminate", "--ike-id", s.kill, "--force")
		}
	}()
	return len(l)
}
