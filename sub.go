package main

import (
	"bytes"
	"compress/gzip"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"html/template"
	"io"
	"maps"
	"net"
	"net/http"
	"net/url"
	"path"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	_ "embed"
)

// Endpoint is one server entry in a user's app.
type Endpoint struct {
	Name   string
	Addr   string
	Port   int
	In     *Inbound
	Host   string // tunnel hostname
	User   *User
	Srv    int64
	FP     string // browser fingerprint
	Bridge bool
	Arvan  string // the name at ArvanCloud, for a Flux link
}

func flagEmoji(cc string) string {
	if len(cc) != 2 {
		return ""
	}
	cc = strings.ToUpper(cc)
	return string([]rune{rune(cc[0]) - 'A' + 0x1F1E6, rune(cc[1]) - 'A' + 0x1F1E6})
}

func short(n int64) string { // 12.4, 50, 0.3
	v := float64(n) / (1 << 30)
	if v >= 100 {
		return strconv.FormatFloat(v, 'f', 0, 64)
	}
	return strings.TrimSuffix(strconv.FormatFloat(v, 'f', 1, 64), ".0")
}

// usageText is what {traffic} shows: "12.4/50GB" with a data limit, "12.4GB" without.
func usageText(u *User) string {
	if u.Quota > 0 {
		return short(min(u.Used, u.Quota)) + "/" + short(u.Quota) + "GB"
	}
	return sizeText(u.Used)
}
func sizeText(n int64) string {
	if n < 1<<30 {
		return strconv.FormatInt(n>>20, 10) + "MB"
	}
	return short(n) + "GB"
}

// render fills a naming template.
func render(tpl string, s Settings, u *User, v *Server, conn string) string {
	left, days := "∞", "∞"
	if u.Quota > 0 {
		left = sizeText(max(u.Quota-u.Used, 0))
	}
	if u.ExpiresAt > 0 {
		days = strconv.FormatInt(max((u.ExpiresAt-time.Now().Unix()+86399)/86400, 0), 10)
	} else if u.StartDays > 0 {
		days = strconv.FormatInt(u.StartDays, 10)
	}
	cc, loc, city := "", "", ""
	if v != nil {
		cc, loc, city = strings.ToUpper(v.Country), v.Name, v.City
	}
	if city != "" && !strings.Contains(tpl, "{city}") { // a pattern from before cities: the city follows the flag, or else the country
		for _, x := range []string{"{flag}", "{country}"} {
			if strings.Contains(tpl, x) {
				tpl = strings.Replace(tpl, x, x+" {city}", 1)
				break
			}
		}
	}
	t := strings.NewReplacer("{service}", s.ServerName, "{country}", cc, "{flag}", flagEmoji(cc), "{location}", loc, "{city}", city, "{connection}", conn,
		"{traffic}", usageText(u), "{left}", left, "{days}", days, "{user}", u.Name).Replace(tpl)
	return strings.Join(strings.Fields(t), " ")
}

// endpoints lists what a user can connect to, in location order.
func (a *App) endpoints(u *User, flux bool) []Endpoint {
	s, ins, allow, out := a.st.Settings(), a.st.Inbounds(), allower(a.st.Groups()), []Endpoint{}
	srvs := a.st.Servers()
	for _, v := range srvs {
		host := a.tunnelHost(v)
		seen := v // a bridge is shown as the country its traffic comes out in
		if v.Bridge {
			for _, x := range srvs {
				if x.ID == v.Exit {
					seen = x
				}
			}
		}
		for _, i := range ins {
			if i.system() {
				continue
			}
			if i.Kind == "proxy" { // not encrypted, so it is offered by itself and never picked by an app
				continue
			}
			if i.Server != v.ID || !v.Enabled || !i.Enabled || !allow(u, i.ID) {
				continue
			}
			name := render(s.ConfigName, s, u, seen, i.Name)
			if i.Kind == "flux" && flux {
				out = append(out, Endpoint{name, v.Addr, i.Port, i, host, u, v.ID, s.Fingerprint, v.Bridge, v.ArvanHost})
				continue
			}
			doors := i.doors()
			if i.Kind == "wireguard" { // the hidden door is part of the same link
				doors = doors[:1]
			}
			for _, i := range doors {
				if !i.Info().Tunnel {
					out = append(out, Endpoint{name, v.Addr, i.Port, i, "", u, v.ID, s.Fingerprint, v.Bridge, v.ArvanHost})
					continue
				}
				if host != "" {
					addrs := s.CDNAddrs
					if len(addrs) == 0 {
						addrs = []string{host}
					}
					for _, x := range addrs {
						out = append(out, Endpoint{name, x, 443, i, host, u, v.ID, s.Fingerprint, v.Bridge, ""})
					}
				}
				if x := v.ArvanHost; x != "" {
					out = append(out, Endpoint{name, x, 443, i, x, u, v.ID, s.Fingerprint, v.Bridge, ""})
				}
			}
		}
	}
	uniqueNames(out)
	return out
}

func (e Endpoint) Link() string {
	if e.In.recent() {
		return e.moreLink()
	}
	k, u, i := e.In.Info(), e.User, e.In
	hp := net.JoinHostPort(e.Addr, strconv.Itoa(e.Port))
	tag := url.PathEscape(e.Name)
	switch k.Proto {
	case "vmess":
		b, _ := json.Marshal(M{"v": "2", "ps": e.Name, "add": e.Addr, "port": strconv.Itoa(e.Port), "id": u.UUID, "aid": "0", "scy": "auto",
			"net": "ws", "type": "none", "host": e.Host, "path": i.Path, "tls": "tls", "sni": e.Host, "fp": e.FP, "alpn": "http/1.1"})
		return "vmess://" + base64.StdEncoding.EncodeToString(b)
	case "shadowsocks":
		return "ss://" + base64.RawURLEncoding.EncodeToString([]byte(ssMethod+":"+i.ServerKey+":"+ssUserKey(u.UUID))) + "@" + hp + "#" + tag // some apps read only this form
	}
	if k.Proto == "hysteria" {
		q := url.Values{"sni": {i.SNI}, "alpn": {"h3"}, "obfs": {"salamander"}, "obfs-password": {i.ServerKey}, "pinSHA256": {certPin(i.Cert)}}
		return "hysteria2://" + u.UUID + "@" + hp + "/?" + q.Encode() + "#" + tag
	}
	q := url.Values{"fp": {e.FP}}
	if k.Net == "raw" {
		q.Set("type", "tcp")
	} else if k.Net == "grpc" {
		q.Set("type", "grpc")
		q.Set("serviceName", strings.TrimPrefix(i.Path, "/"))
	} else {
		q.Set("type", k.Net)
		q.Set("path", i.Path)
	}
	if k.Proto == "vless" {
		q.Set("encryption", "none")
		if i.Kind == "reality-enc" {
			q.Set("encryption", "mlkem768x25519plus.native.0rtt."+i.Enc)
		}
	}
	if k.Reality {
		h, _ := splitTarget(i.Target)
		q.Set("security", "reality")
		q.Set("sni", h)
		q.Set("pbk", i.Public)
		q.Set("sid", i.ShortID)
		if i.Kind == "reality" || i.Kind == "reality-enc" {
			q.Set("flow", vision)
		}
	} else {
		q.Set("security", "tls")
		q.Set("sni", e.Host)
		q.Set("host", e.Host)
		if k.Net != "xhttp" {
			q.Set("alpn", "http/1.1")
		}
	}
	if k.Net == "xhttp" {
		q.Set("mode", "auto")
		if k.Reality { // one stream each way and few connections, which looks like a normal page visit
			q.Set("mode", "stream-one")
			q.Set("extra", `{"xmux":{"maxConnections":2,"cMaxReuseTimes":0,"hMaxRequestTimes":"600-900","hMaxReusableSecs":"1800-3000"}}`)
		}
	}
	return k.Proto + "://" + u.UUID + "@" + hp + "?" + strings.ReplaceAll(q.Encode(), "+", "%20") + "#" + tag
}

// Clash returns a mihomo proxy, or nil where that app has no matching transport.
func (e Endpoint) Clash() M {
	k, i := e.In.Info(), e.In
	p := M{"name": e.Name, "server": e.Addr, "port": e.Port, "udp": true}
	if e.In.recent() {
		return e.moreClash(p)
	}
	if k.Net == "xhttp" || k.Reality && k.Proto == "trojan" {
		return nil
	}
	switch k.Proto {
	case "shadowsocks":
		p["type"], p["cipher"], p["password"] = "ss", ssMethod, i.ServerKey+":"+ssUserKey(e.User.UUID)
		return p
	case "hysteria":
		p["type"], p["password"], p["sni"], p["alpn"] = "hysteria2", e.User.UUID, i.SNI, []string{"h3"}
		p["obfs"], p["obfs-password"], p["fingerprint"] = "salamander", i.ServerKey, certPin(i.Cert)
		return p
	case "trojan":
		p["type"], p["password"], p["sni"] = "trojan", e.User.UUID, e.Host
	case "vmess":
		p["type"], p["uuid"], p["alterId"], p["cipher"], p["tls"], p["servername"] = "vmess", e.User.UUID, 0, "auto", true, e.Host
	default:
		p["type"], p["uuid"], p["tls"], p["servername"] = "vless", e.User.UUID, true, e.Host
	}
	p["client-fingerprint"] = e.FP
	if k.Reality {
		h, _ := splitTarget(i.Target)
		p["servername"], p["network"], p["flow"] = h, "tcp", vision
		p["reality-opts"] = M{"public-key": i.Public, "short-id": i.ShortID}
		if k.Net == "grpc" {
			p["network"], p["grpc-opts"] = "grpc", M{"grpc-service-name": strings.TrimPrefix(i.Path, "/")}
			delete(p, "flow")
		}
		return p
	}
	o := M{"path": i.Path, "headers": M{"Host": e.Host}}
	if k.Net == "httpupgrade" {
		o["v2ray-http-upgrade"] = true
	}
	p["network"], p["ws-opts"], p["alpn"] = "ws", o, []string{"http/1.1"}
	return p
}

// SingBox returns a sing-box outbound, or nil where it has no matching transport.
func (e Endpoint) SingBox() M {
	k, i := e.In.Info(), e.In
	if k.Net == "xhttp" || k.Net == "grpc" || k.Reality && k.Proto == "trojan" {
		return nil
	}
	p := M{"type": k.Proto, "tag": e.Name, "server": e.Addr, "server_port": e.Port}
	if e.In.recent() {
		return e.moreSingBox(p)
	}
	switch k.Proto {
	case "shadowsocks":
		p["method"], p["password"] = ssMethod, i.ServerKey+":"+ssUserKey(e.User.UUID)
		return p
	case "hysteria":
		p["type"], p["password"], p["obfs"] = "hysteria2", e.User.UUID, M{"type": "salamander", "password": i.ServerKey}
		p["tls"] = M{"enabled": true, "server_name": i.SNI, "alpn": []string{"h3"}, "certificate": pemLines(i.Cert)}
		return p
	case "trojan":
		p["password"] = e.User.UUID
	default:
		p["uuid"] = e.User.UUID
	}
	tls := M{"enabled": true, "server_name": e.Host, "utls": M{"enabled": true, "fingerprint": e.FP}}
	p["tls"] = tls
	if k.Reality {
		h, _ := splitTarget(i.Target)
		tls["server_name"], tls["reality"], p["flow"] = h, M{"enabled": true, "public_key": i.Public, "short_id": i.ShortID}, vision
		return p
	}
	if k.Net == "ws" {
		p["transport"] = M{"type": "ws", "path": i.Path, "headers": M{"Host": e.Host}}
	} else {
		p["transport"] = M{"type": "httpupgrade", "path": i.Path, "host": e.Host}
	}
	return p
}

func uniqueNames(l []Endpoint) {
	seen := map[string]int{}
	for i := range l {
		seen[l[i].Name]++
		if n := seen[l[i].Name]; n > 1 {
			l[i].Name += fmt.Sprintf(" #%d", n)
		}
	}
}

func clashConfig(l []Endpoint) string {
	var b strings.Builder
	names := []string{}
	b.WriteString("mixed-port: 7890\nmode: rule\nlog-level: warning\ndns:\n  enable: true\n  enhanced-mode: fake-ip\n  nameserver: [https://1.1.1.1/dns-query, https://8.8.8.8/dns-query]\nproxies:\n")
	for _, e := range l {
		if p := e.Clash(); p != nil {
			j, _ := json.Marshal(p) // JSON is valid YAML
			b.WriteString("  - " + string(j) + "\n")
			names = append(names, e.Name)
		}
	}
	if len(names) == 0 {
		return "proxies: []\nrules: [\"MATCH,DIRECT\"]\n"
	}
	n, _ := json.Marshal(append([]string{"Auto"}, names...))
	a, _ := json.Marshal(names)
	fmt.Fprintf(&b, "proxy-groups:\n  - {name: Proxy, type: select, proxies: %s}\n  - {name: Auto, type: url-test, url: \"https://www.gstatic.com/generate_204\", interval: 180, tolerance: 50, proxies: %s}\n", n, a)
	b.WriteString("rules:\n  - \"IP-CIDR,127.0.0.0/8,DIRECT,no-resolve\"\n  - \"IP-CIDR,192.168.0.0/16,DIRECT,no-resolve\"\n  - \"IP-CIDR,10.0.0.0/8,DIRECT,no-resolve\"\n  - \"MATCH,Proxy\"\n")
	return b.String()
}

func singBoxConfig(l []Endpoint) []byte {
	outs, ends, names := []M{}, []M{}, []string{}
	for _, e := range l {
		if p := e.SingBox(); p != nil {
			if p["type"] == "wireguard" {
				ends = append(ends, p)
			} else {
				outs = append(outs, p)
			}
			names = append(names, e.Name)
		}
	}
	all, final := []M{}, "direct"
	if len(names) > 0 {
		all = append(all, M{"type": "selector", "tag": "proxy", "outbounds": append([]string{"auto"}, names...)}, M{"type": "urltest", "tag": "auto", "outbounds": names, "interval": "3m", "tolerance": 50})
		final = "proxy"
	}
	all = append(append(all, outs...), M{"type": "direct", "tag": "direct"})
	b, _ := json.MarshalIndent(M{
		"log":       M{"level": "warn"},
		"dns":       M{"servers": []M{{"type": "https", "tag": "remote", "server": "1.1.1.1", "detour": final}, {"type": "local", "tag": "local"}}, "final": "remote"},
		"inbounds":  []M{{"type": "tun", "tag": "tun-in", "address": []string{"172.19.0.1/30", "fdfe:dcba:9876::1/126"}, "auto_route": true, "strict_route": true}},
		"outbounds": all, "endpoints": ends,
		"route": M{"rules": []M{{"action": "sniff"}, {"protocol": "dns", "action": "hijack-dns"}, {"ip_is_private": true, "outbound": "direct"}},
			"final": final, "auto_detect_interface": true, "default_domain_resolver": "local"},
	}, "", " ")
	return b
}

func (a *App) subURL(u *User) string {
	s := a.st.Settings()
	if x := a.fixedURL(u); x != "" && (s.FixedLink || s.DirectSub && s.SubHost != "") {
		return x
	}
	if s.DirectSub && s.SubHost != "" { // a name the admin owns: it stays the same when the tunnel's address changes
		return "http://" + net.JoinHostPort(s.SubHost, strconv.Itoa(s.PanelPort)) + "/s/" + u.Token
	}
	if h := a.tun.Status(s).Host; h != "" {
		return "https://" + h + "/s/" + u.Token
	}
	if s.DirectSub {
		return "http://" + net.JoinHostPort(s.ServerAddr, strconv.Itoa(s.PanelPort)) + "/s/" + u.Token
	}
	return ""
}

// subHeaders tell apps about the plan.
func (a *App) subHeaders(u *User) map[string]string {
	s := a.st.Settings()
	info := fmt.Sprintf("upload=0; download=%d; total=%d", u.Used, u.Quota)
	if u.ExpiresAt > 0 {
		info += fmt.Sprintf("; expire=%d", u.ExpiresAt)
	}
	h := map[string]string{"Subscription-Userinfo": info, "Profile-Update-Interval": strconv.Itoa(s.SubHours), "Traverse-Days": a.dayList(u), "Profile-Title": "base64:" + base64.StdEncoding.EncodeToString([]byte(render(s.SubName, s, u, nil, "")))}
	if s.Sites == "users" {
		h["Traverse-Notes"] = "sites" // the apps tell their user
	}
	return h
}

func (a *App) serveSub(w http.ResponseWriter, r *http.Request) {
	token, file, _ := strings.Cut(strings.TrimPrefix(r.URL.Path, "/s/"), "/")
	if token == supportFile && file == "" {
		a.serveSupport(w)
		return
	}
	u, err := a.st.UserByToken(token)
	if err != nil {
		clean := cleanToken(token)
		if u, err = a.st.UserByToken(clean); err != nil {
			a.deadLink(w, r, clean)
			return
		}
		if to := (&url.URL{Path: "/s/" + clean, RawQuery: r.URL.RawQuery}); file == "" && strings.Contains(r.Header.Get("Accept"), "text/html") {
			http.Redirect(w, r, to.String(), http.StatusFound) // so that the address they keep is the right one
			return
		}
	}
	if name, ok := strings.CutPrefix(file, "app/"); ok {
		a.apps.serve(w, r, name)
		return
	}
	if name, ok := strings.CutPrefix(file, "page/"); ok {
		if name == "kalameh.ttf" {
			a.font(w, r)
			return
		}
		subAsset(w, r, name)
		return
	}
	if a.serveHome(w, r, u, file) {
		return
	}
	if file == "acclinevpn-chrome.zip" || file == "acclinevpn-firefox.zip" {
		b, err := distFS.ReadFile("web/dist/ext/" + file)
		if err != nil {
			notFound(w)
			return
		}
		w.Header().Set("Content-Type", "application/zip")
		w.Header().Set("Content-Disposition", `attachment; filename="`+file+`"`)
		w.Write(b)
		return
	}
	if file == "acclinevpn.xpi" { // the one that Mozilla signed. Firefox installs it as soon as the link is pressed.
		b, err := distFS.ReadFile(signedExt)
		if err != nil {
			notFound(w)
			return
		}
		w.Header().Set("Content-Type", "application/x-xpinstall")
		w.Write(b)
		return
	}
	if file == "ext.json" {
		a.serveExt(w, u)
		return
	}
	if file != "" { // IKEv2 and OpenVPN profiles
		name, ct, b, ok := a.vpnFile(u, file)
		if !ok {
			if !u.CanConnect(time.Now().Unix()) {
				sorry(w, r, "ended")
				return
			}
			notFound(w)
			return
		}
		w.Header().Set("Content-Type", ct)
		if ct != profileType { // Safari offers to install a profile, unless it is told that it is a file to keep
			w.Header().Set("Content-Disposition", `attachment; filename="`+name+`"`)
		}
		w.Header().Set("Cache-Control", "no-store")
		w.Write(b)
		return
	}
	a.zoned(u, r)
	if r.URL.Query().Has("usage") { // only what the plan says, asked often while the app is open
		for k, v := range a.subHeaders(u) {
			w.Header().Set(k, v)
		}
		w.Header().Set("Cache-Control", "no-store")
		reply(w, 200, M{"usage": true})
		return
	}
	if linkPreview.MatchString(r.UserAgent()) && r.URL.Query().Get("f") == "" { // a chat app wants the title and the picture. The person's access is not for it.
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-Robots-Tag", "noindex")
		a.subPage(w, r, u, nil, true)
		return
	}
	s := a.st.Settings()
	l := []Endpoint{}
	if u.CanConnect(time.Now().Unix()) {
		l = a.endpoints(u, false)
	}
	if p := r.URL.Query().Get("p"); p != "" { // only some protocols, for an app that is chosen for one of them
		want := strings.Split(p, ",")
		l = slices.DeleteFunc(l, func(e Endpoint) bool { return !slices.Contains(want, e.In.Kind) })
	}
	h, ua, f := w.Header(), strings.Replace(strings.ToLower(r.UserAgent()), "acclinevpn/", "traverse/", 1), r.URL.Query().Get("f")
	h.Set("Cache-Control", "no-store")
	h.Set("X-Robots-Tag", "noindex")
	h.Set("Referrer-Policy", "no-referrer")
	if f == "" {
		switch {
		case strings.Contains(ua, "clash") || strings.Contains(ua, "mihomo") || strings.Contains(ua, "stash"):
			f = "clash"
		case strings.Contains(ua, "sing-box") || strings.HasPrefix(ua, "sfa") || strings.HasPrefix(ua, "sfi") || strings.HasPrefix(ua, "sfm"):
			f = "singbox"
		case strings.Contains(r.Header.Get("Accept"), "text/html"):
			f = "page"
		}
	}
	if f == "page" {
		a.subPage(w, r, u, l, false)
		return
	}
	for k, v := range a.subHeaders(u) {
		h.Set(k, v)
	}
	a.moved(h, r, u)
	app := strings.HasPrefix(ua, "traverse/2")
	if app {
		f = "traverse"
	}
	if v := strings.TrimPrefix(ua, "traverse/"); !app || !atLeast(v, 2, 17) {
		// Other apps send Shadowsocks' UDP, and with it their name lookups, past the CDN, where nothing answers.
		l = slices.DeleteFunc(l, func(e Endpoint) bool { return e.In.Kind == "ss-ws" })
	}
	kind, name := whichApp(ua)
	a.sawApp(u.ID, kind, name)
	if app { // each kind of AcclineVPN app signs in under its own identity, on every server that already knows it
		if x, err := a.st.User(u.ID); err == nil {
			u = x
		}
		l = a.endpoints(u, true)
		if !atLeast(strings.TrimPrefix(ua, "traverse/"), 2, 17) { // these would take it for the plain kind
			l = slices.DeleteFunc(l, func(e Endpoint) bool { return e.In.Kind == "ss-ws" || e.In.Kind == "ss-reality" })
		}
		if x := u.Apps[kind]; x != nil {
			own := u.as(kind)
			for i := range l {
				if a.knows(l[i].Srv, x.Since) {
					l[i].User = own
				}
			}
		}
	}
	switch f {
	case "clash":
		h.Set("Content-Type", "text/yaml; charset=utf-8")
		fmt.Fprint(w, clashConfig(l))
	case "singbox":
		h.Set("Content-Type", "application/json")
		w.Write(singBoxConfig(l))
	default:
		links, at := []string{}, []int64{}
		for _, e := range l {
			at = append(at, e.Srv)
			if e.In.Kind == "flux" {
				links = append(links, e.fluxLink(s.CDNAddrs))
			} else {
				links = append(links, e.Link())
			}
		}
		if app {
			n, where := a.nativeLinks(u, kind)
			links, at = append(links, n...), append(at, where...)
			h.Set("Traverse-Places", a.places(at))
		}
		h.Set("Content-Type", "text/plain; charset=utf-8")
		fmt.Fprint(w, base64.StdEncoding.EncodeToString([]byte(strings.Join(links, "\n"))))
	}
}

// places tells the AcclineVPN apps which country and city each line of the subscription belongs to.
func (a *App) places(at []int64) string {
	srv := map[int64]*Server{}
	for _, v := range a.st.Servers() {
		srv[v.ID] = v
	}
	list, seen, idx := [][2]string{}, map[[2]string]int{}, []int{}
	onion, tor := []int{}, map[int64]bool{}
	for id, v := range srv {
		tor[id] = a.torOf(v).State == "ready"
	}
	for n, id := range at {
		v := srv[id]
		if v != nil && v.Bridge && srv[v.Exit] != nil { // a bridge counts as the place its traffic comes out in
			v = srv[v.Exit]
		}
		if v != nil && tor[v.ID] {
			onion = append(onion, n)
		}
		p := [2]string{}
		if v != nil {
			p = [2]string{strings.ToUpper(v.Country), v.City}
		}
		if _, ok := seen[p]; !ok {
			seen[p] = len(list)
			list = append(list, p)
		}
		idx = append(idx, seen[p])
	}
	m := M{"p": list, "i": idx}
	if len(onion) > 0 {
		m["o"] = onion // the lines whose server has a way into the Tor network
	}
	b, _ := json.Marshal(m)
	return base64.StdEncoding.EncodeToString(b)
}

//go:embed web/user.html
var userHTML string

//go:embed web/dist/page.css
var userCSS string

//go:embed web/dist/page.js
var userJS string
var userTpl = template.Must(template.New("u").Parse(userHTML))
var pageAsset = regexp.MustCompile(`^(icon\.png|app\.png|share\.png|vazir\.woff2|earth\.webp|how[12]-(?:en|fa)\.webp|ext[1-4]\.webp|flags/[A-Z]{2}\.svg)$`)

// subAsset serves the fonts and flags of the customer page, from under the customer's own link.
func subAsset(w http.ResponseWriter, r *http.Request, name string) {
	b, err := distFS.ReadFile("web/dist/assets/" + name)
	if name == "icon.png" {
		b, err = homeIcon("sky"), nil // pages that were open before the icon became a part of them
	}
	if !pageAsset.MatchString(name) || err != nil {
		notFound(w)
		return
	}
	w.Header().Set("Cache-Control", "max-age=604800")
	sendAsset(w, r, name, b)
}

var assetType = map[string]string{".woff2": "font/woff2", ".ttf": "font/ttf", ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8"}

// sendAsset sends a file, compressed when that makes it smaller.
func sendAsset(w http.ResponseWriter, r *http.Request, name string, b []byte) {
	h, x := w.Header(), path.Ext(name)
	h.Set("Content-Type", assetType[x])
	h.Set("X-Content-Type-Options", "nosniff")
	if (x == ".js" || x == ".css" || x == ".svg" || x == ".ttf") && strings.Contains(r.Header.Get("Accept-Encoding"), "gzip") {
		h.Set("Content-Encoding", "gzip")
		h.Set("Vary", "Accept-Encoding")
		w.Write(squeezed(b))
		return
	}
	w.Write(b)
}

var squeeze sync.Map

// squeezed compresses a file once and keeps the result. These are a few files that never change while the program runs.
func squeezed(b []byte) []byte {
	k := sha256.Sum256(b)
	if z, ok := squeeze.Load(k); ok {
		return z.([]byte)
	}
	var o bytes.Buffer
	z := gzip.NewWriter(&o)
	z.Write(b)
	z.Close()
	squeeze.Store(k, o.Bytes())
	return o.Bytes()
}

// font sends the typeface that the apps use for Persian. It is licensed, so it is not among this program's files: it is
// taken from the AcclineVPN app that this panel hands out. Without it the pages use Vazirmatn.
func (a *App) font(w http.ResponseWriter, r *http.Request) {
	b := a.apps.font()
	if b == nil {
		notFound(w)
		return
	}
	w.Header().Set("Cache-Control", "max-age=604800")
	sendAsset(w, r, "kalameh.ttf", b)
}

// linkPreview are the robots that chat apps send for the title and the picture of a link.
var linkPreview = regexp.MustCompile(`(?i)telegrambot|twitterbot|whatsapp/|facebookexternalhit|discordbot|slackbot|linkedinbot|skypeuripreview`)

// subPage is the customer's page. As a card it has only its head: title, description and picture, and nothing about the person.
func (a *App) subPage(w http.ResponseWriter, r *http.Request, u *User, l []Endpoint, card bool) {
	srv := map[int64]*Server{}
	for _, v := range a.st.Servers() {
		srv[v.ID] = v
	}
	items := []M{}
	for _, e := range l {
		v := srv[e.Srv]
		if v != nil && v.Bridge && srv[v.Exit] != nil { // shown as the place its traffic comes out in
			v = srv[v.Exit]
		}
		it := M{"name": e.Name, "link": e.Link(), "via": e.In.Name}
		if v != nil {
			it["cc"], it["city"] = strings.ToUpper(v.Country), v.City
		}
		items = append(items, it)
	}
	_, iphone := a.iphoneProfile(u)
	nonce := randHex(12)
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; font-src 'self'; script-src 'nonce-"+nonce+"'; frame-ancestors 'none'")
	var out io.Writer = w
	if strings.Contains(r.Header.Get("Accept-Encoding"), "gzip") { // a third of the size, for slow networks
		w.Header().Set("Content-Encoding", "gzip")
		z := gzip.NewWriter(w)
		defer z.Close()
		out = z
	}
	w.Header().Set("Vary", "Accept-Encoding")
	name := a.st.Settings().ServerName
	title, at := name+" | AcclineVPN", a.subURL(u)
	if strings.Contains(strings.ToLower(name), "acclinevpn") {
		title = name
	}
	if at == "" {
		at = "https://" + r.Host + "/s/" + u.Token
	}
	head := M{"Card": card, "Title": title, "About": "نصب AcclineVPN روی آیفون، اندروید، ویندوز، مک، لینوکس و Chrome، و دیدن حجم و زمان باقی‌ماندهٔ اشتراک.", "Pic": at + "/page/share.png"}
	if card {
		head["Server"], head["Nonce"], head["Base"], head["CSS"] = name, nonce, "/s/"+u.Token, ""
		userTpl.Execute(out, head)
		return
	}
	full := M{"Server": a.st.Settings().ServerName, "Nonce": nonce, "Base": "/s/" + u.Token, "CSS": template.CSS(userCSS), "JS": template.JS(userJS), "QR": template.JS(qrJS), "Data": M{
		"server": a.st.Settings().ServerName, "sites": a.st.Settings().Sites == "users", "name": u.Name, "status": u.Status, "used": u.Used, "quota": u.Quota, "expires": u.ExpiresAt, "days": u.StartDays, "sub": a.subURL(u), "items": items, "vpn": a.vpnFiles(u), "iphone": iphone, "apps": a.apps.view()["files"], "ext": a.web != nil && a.web.running() > 0 && len(a.web.places(u)) > 0, "stores": a.extStores(), "login": vpnLogins(a.st.Users())[u.ID], "pass": vpnPass(u)}}
	maps.Copy(full, head)
	userTpl.Execute(out, full)
}
