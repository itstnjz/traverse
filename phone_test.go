package main

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"encoding/xml"
	"errors"
	"net/http/httptest"
	"os"
	"regexp"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"
)

func TestWhichApp(t *testing.T) {
	for ua, want := range map[string][2]string{
		"Traverse/2.15 (android) v2ray": {"android", ""}, "Traverse/2.15 (win) v2ray": {"win", ""}, "Traverse/2.15 (mac) v2ray": {"mac", ""}, "Traverse/2.0 v2ray": {"app", ""}, "Traverse/2.28.0 (linux) v2ray": {"linux", ""},
		"v2rayNG/1.10.5": {"v2ray", "v2rayNG"}, "v2rayN/7.1": {"v2ray", "v2rayN"}, "HiddifyNext/2.5.7 (android) like ClashMeta v2ray sing-box": {"v2ray", "Hiddify"}, "Happ/1.2 (iPhone)": {"v2ray", "Happ"},
		"Streisand/1.6 CFNetwork/1410": {"v2ray", "Streisand"}, "Some New App/3": {"v2ray", "some new app"},
		"Mozilla/5.0 (iPhone)": {}, "TelegramBot (like TwitterBot)": {}, "curl/8": {}, "": {}, "<script>": {}, "Go-http-client/1.1": {},
	} {
		if k, n := whichApp(ua); k != want[0] || n != want[1] {
			t.Error(ua, k, n)
		}
	}
}

func TestPhones(t *testing.T) {
	has, run, root, look := sysHas, sysRun, vpnRoot, sysWatch
	defer func() { sysHas, sysRun, vpnRoot, sysWatch = has, run, root, look }()
	vpnRoot, sysHas = t.TempDir(), func(string) bool { return true }
	sysWatch = func(context.Context, func(string), string, ...string) { select {} }
	var mu sync.Mutex
	ran, sas := []string{}, ""
	sysRun = func(n string, args ...string) (string, error) {
		mu.Lock()
		defer mu.Unlock()
		if slices.Contains(args, "--list-sas") {
			return sas, nil
		}
		ran = append(ran, n+" "+strings.Join(args, " "))
		return "", nil
	}
	set := func(s string) { mu.Lock(); sas = s; mu.Unlock() }
	did := func(s string) bool {
		mu.Lock()
		defer mu.Unlock()
		return slices.ContainsFunc(ran, func(x string) bool { return strings.Contains(x, s) })
	}

	st, _ := openStore(t.TempDir())
	a := newApp(st, t.TempDir())
	st.edit(func(d *Data) error {
		d.Settings.ServerAddr, d.Settings.Country, d.Settings.DirectSub = "9.9.9.9", "DE", true
		for _, v := range d.Servers {
			if v.ID == 0 {
				v.Addr, v.Country, v.City = "9.9.9.9", "DE", "Frankfurt"
			}
		}
		d.Servers = append(d.Servers, &Server{ID: 50, Name: "US", City: "New York", Country: "US", Addr: "8.8.8.8", Enabled: true}, &Server{ID: 51, Name: "NL", City: "Amsterdam", Country: "NL", Addr: "7.7.7.7", Enabled: true})
		d.Users = []*User{{ID: 1, Name: "sara", UUID: "bbe44117-15ee-4d33-a6ff-31efc106ba0e", Token: "tok", Enabled: true}, {ID: 2, Name: "reza", UUID: "cbe44117-15ee-4d33-a6ff-31efc106ba0e", Token: "tik", Enabled: true}}
		return nil
	})
	for _, i := range []*Inbound{{Kind: "ikev2"}, {Kind: "flux", Target: "www.asus.com"}, {Kind: "flux", Server: 50, Target: "www.asus.com"}, {Kind: "flux", Server: 51, Target: "www.asus.com"}} {
		i.Name, i.Enabled = i.Kind, true
		if err := a.prepare(i); err != nil {
			t.Fatal(err)
		}
		if err := st.PutInbound(i); err != nil {
			t.Fatal(err)
		}
	}
	call := func(method, p, ua string) *httptest.ResponseRecorder {
		method, text, _ := strings.Cut(method, " ")
		r := httptest.NewRequest(method, "/s/tok"+p, strings.NewReader(text))
		r.RemoteAddr = "5.5.5.5:5555"
		r.Header.Set("User-Agent", ua)
		w := httptest.NewRecorder()
		a.serveSub(w, r)
		return w
	}
	user := func() *User { u, _ := st.User(1); return u }

	// The profile: one VPN entry, named for the phone, that starts from the page.
	p := call("GET", "/"+homeFile, "x").Body.String()
	dev := regexp.MustCompile(`iphone-[0-9a-f]{10}`).FindString(p)
	if xml.Unmarshal([]byte(p), new(any)) != nil || strings.Count(p, "com.apple.vpn.managed") != 1 || !strings.Contains(p, "<key>LocalIdentifier</key><string>"+dev+"</string>") || !strings.Contains(p, "<key>AuthName</key><string>sara</string>") || strings.Count(p, dev) != 2 {
		t.Fatal(p)
	}
	if u := user(); len(u.Phones) != 1 || u.Phones[0].ID != dev || u.Apps["ios"] == nil {
		t.Fatal(u.Phones, u.Apps)
	}
	b := call("GET", "/home/?d="+dev, "x").Body.String()
	for _, x := range []string{"ikev2://iphone:settings@9.9.9.9#", "@8.8.8.8#", "@7.7.7.7#"} {
		if !strings.Contains(b, x) {
			t.Fatal(x, b)
		}
	}

	// The entry server has a way to each location; nothing is steered until a phone asks for it.
	c, err := a.configFor(0)
	if err != nil {
		t.Fatal(err)
	}
	v := vpnOf(c)
	raw, _ := json.Marshal(c)
	if len(v.Exits) != 2 || v.Exits[0] != (vpnExit{50, exitBase, exitBase + turboShift}) || len(v.Phones) != 0 || !strings.Contains(string(raw), `"tproxy":"tproxy"`) || !strings.Contains(string(raw), `"balancerTag":"to50"`) || strings.Contains(string(raw), "to0") || !strings.Contains(string(raw), `"xtls-rprx-vision-udp443"`) {
		t.Fatal(v.Exits, v.Phones, string(raw))
	}
	far, _ := a.configFor(50)
	if raw, _ := json.Marshal(far); !strings.Contains(string(raw), `"bridge0"`) || strings.Contains(string(raw), "tproxy") {
		t.Fatal(string(raw))
	}

	// Choosing a location moves a phone that is connected, and nobody else.
	sa := func(id, dev, vip, bytes, idle string) string {
		return "list-sa event {traverse {uniqueid=" + id + " version=2 state=ESTABLISHED established=65 remote-host=5.5.5.5 remote-port=4500 remote-id=" + dev + " remote-eap-id=sara remote-vips=[" + vip + "] child-sas {net-1 {" + bytes + " use-in=" + idle + " packets-in=2}}}}\n"
	}
	set(sa("7", dev, "10.66.128.1", "bytes-in=300 bytes-out=900", "1") + sa("8", "sara", "10.66.128.2", "bytes-in=5 bytes-out=6", "0"))
	a.xr.vpn = &vpnMgr{dir: t.TempDir(), log: func(s string) { t.Log(s) }}
	if w := call("POST", "/go?d="+dev+"&to=8.8.8.8", "x"); w.Code != 200 { // Xray itself does not run here
		if !strings.Contains(w.Body.String(), "Xray") {
			t.Fatal(w.Code, w.Body)
		}
	}
	rules := func() string { return readFile(t, a.xr.vpn.dir+"/exits.rules") }
	if r := rules(); strings.Count(r, "10.66.128.1/32") != 2 || !strings.Contains(r, "--on-port 30200") || strings.Contains(r, "128.2/") || !did("--monitor-sa") && !did("fwmark") {
		t.Fatal(r, ran)
	}
	if s := call("GET", "/state?d="+dev+"&exit=8.8.8.8&ip=5.5.5.5", "x").Body.String(); !strings.Contains(s, `"on":true`) || !strings.Contains(s, "New York") || !strings.Contains(s, `"down":900`) {
		t.Fatal(s)
	}
	if s := call("GET", "/state?d="+dev+"&exit=&ip=", "x").Body.String(); !strings.Contains(s, `"out":"8.8.8.8"`) || !strings.Contains(s, `"loc":"US"`) {
		t.Fatal("the address that sites see", s)
	}
	// What iOS cannot do by itself, the entry server does for this phone only.
	if c, s := setPhone(call, dev, `{"dns":"94.140.14.14","noquic":true,"turbo":true}`); c != 200 && !strings.Contains(s, "Xray") {
		t.Fatal(c, s)
	}
	for _, x := range []string{"-A TRAVERSE-DNS -s 10.66.128.1/32 -d 10.66.255.53/32 -p udp --dport 53 -j DNAT --to-destination 94.140.14.14", "-A TRAVERSE-PHONE -s 10.66.128.1/32 -p udp --dport 443 -j REJECT", "-s 10.66.128.1/32 -p udp --dport 443 -j RETURN\n-A TRAVERSE-EXIT -s 10.66.128.1/32 -p tcp -j TPROXY --on-port 30250"} {
		if r := rules(); !strings.Contains(r, x) || strings.Contains(r, "128.2/") {
			t.Fatal(x, r)
		}
	}
	for _, x := range []string{"10.0.0.5", "127.0.0.1", "::1", "169.254.169.254", "1.1.1.1; rm", "100.64.0.1", "224.0.0.1"} {
		if c, _ := setPhone(call, dev, `{"dns":"`+x+`"}`); c != 409 {
			t.Fatal("accepted", x)
		}
	}
	setPhone(call, dev, `{}`)
	if r := rules(); strings.Contains(r, "DNAT") || strings.Contains(r, "REJECT") || !strings.Contains(r, "--on-port 30200") {
		t.Fatal(r)
	}
	call("POST", "/go?d="+dev+"&to=9.9.9.9", "x")
	if r := rules(); strings.Contains(r, "TPROXY") || !did("ss -K dst 10.66.128.1") {
		t.Fatal(r, ran)
	}
	if w := call("POST", "/go?d="+dev+"&to=1.2.3.4", "x"); w.Code != 409 {
		t.Fatal(w.Code)
	}
	if w := call("POST", "/go?d=iphone-x&to=8.8.8.8", "x"); w.Code != 405 {
		t.Fatal(w.Code)
	}

	// Connected or not: the phone's own session decides, and a dead one that is still listed does not count.
	for _, x := range []struct {
		idle, q string
		on      bool
	}{{"1", "&exit=9.9.9.9&ip=5.5.5.5", true}, {"1", "&exit=&ip=", true}, {"1", "&exit=5.5.5.5&ip=5.5.5.5", true}, {"40", "&exit=5.5.5.5&ip=5.5.5.5", false}, {"40", "&exit=&ip=", false}, {"40", "&exit=9.9.9.9&ip=5.5.5.5", true}} {
		set(sa("7", dev, "10.66.128.1", "bytes-in=300 bytes-out=900", x.idle))
		if s := call("GET", "/state?d="+dev+x.q, "x").Body.String(); strings.Contains(s, `"on":true`) != x.on {
			t.Error(x, s)
		}
	}
	// Disconnect ends this phone's sessions, wherever it calls from, and leaves the others alone.
	set(sa("7", dev, "10.66.128.1", "bytes-in=300 bytes-out=900", "1") + sa("9", dev, "10.66.128.4", "bytes-in=1 bytes-out=1", "90") + sa("8", "sara", "10.66.128.2", "bytes-in=5 bytes-out=6", "0"))
	if s := call("POST", "/off?d="+dev, "x").Body.String(); !strings.Contains(s, `"ended":2`) {
		t.Fatal(s)
	}
	time.Sleep(500 * time.Millisecond)
	if !did("--ike-id 7 --timeout") || !did("--ike-id 9 --timeout") || did("--ike-id 8") || did("--ike-id 7 --force") {
		t.Fatal(ran)
	}

	// Traffic is booked under the kind of app that carried it.
	us := map[string]*traffic{}
	a.xr.vpn.stats(us, map[string]*traffic{})
	if us["u1-ios"] == nil || us["u1-ios"].Down != 901 || us["u1-vpn"] == nil || us["u1-vpn"].Up != 5 {
		t.Fatal(us)
	}
	// A session that ended between two readings is counted too, once.
	set("")
	a.xr.vpn.gone = map[string]session{"ike/7": {key: "ike/7", login: "sara", dev: dev, kind: "ikev2", in: 1300, out: 900}, "ike/30": {key: "ike/30", login: "sara", kind: "ikev2", in: 7, out: 9}}
	for _, want := range []int64{1000, 0} {
		x := map[string]*traffic{}
		a.xr.vpn.stats(x, map[string]*traffic{})
		if want > 0 && (x["u1-ios"].Up != want || x["u1-vpn"].Down != 9) || want == 0 && len(x) > 0 {
			t.Fatal(x["u1-ios"], x["u1-vpn"])
		}
	}
	us["u1"], us["u1-android"], us["u2"] = &traffic{1, 2}, &traffic{10, 20}, &traffic{0, 0}
	a.account(0, time.Now(), 10, us, nil, map[string][]string{"u1": {"1.1.1.1"}, "u1-android": {"2.2.2.2"}}, 0)
	u := user()
	if u.Used != 901+301+11+3+30 || u.Apps["android"].Down != 20 || u.Apps["v2ray"].Up != 1 || u.Apps["vpn"].Seen == 0 || len(a.live[0].ips[1]) != 2 {
		b, _ := json.Marshal(u)
		t.Fatal(string(b))
	}
	if x, _ := st.User(2); len(x.Apps) != 0 || x.Used != 0 {
		t.Fatal(x)
	}

	// A AcclineVPN app signs in under its own identity, on the servers that already know it.
	base := user().UUID
	links := func(ua string) string { return decode64(t, call("GET", "", ua).Body.String()) }
	l := links("Traverse/2.15 (win) v2ray")
	own := user().as("win").UUID
	if strings.Count(l, own) != 1 || strings.Count(l, base) != 2 || !strings.Contains(l, "sara+win:") {
		t.Fatal(own, l)
	}
	for _, id := range []int64{50, 51} {
		a.rem[id] = &remote{synced: time.Now()}
	}
	if l = links("Traverse/2.15 (win) v2ray"); strings.Count(l, own) != 3 || strings.Contains(l, base) {
		t.Fatal(l)
	}
	a.rem = map[int64]*remote{}
	if l = links("v2rayNG/1.9"); strings.Contains(l, own) || !strings.Contains(l, base) || user().Apps["v2ray"].Names["v2rayNG"] == 0 {
		t.Fatal(l)
	}
	links("Mozilla/5.0")
	c, _ = a.configFor(0)
	if raw, _ := json.Marshal(c); !strings.Contains(string(raw), own) || !strings.Contains(string(raw), `"u1-win"`) || !strings.Contains(string(raw), "sara+win") {
		t.Fatal("the identity is not on the server")
	}
	if l := a.limited(); len(l) != 0 {
		t.Fatal(l)
	}
	for range maxPhones + 3 {
		call("GET", "/"+homeFile, "x")
	}
	if n := len(user().Phones); n != maxPhones {
		t.Fatal(n)
	}

	// Without IKEv2 on this server, phones enter through the first location that has it.
	st.edit(func(d *Data) error {
		for _, i := range d.Inbounds {
			if i.Kind == "ikev2" {
				i.Server = 51
			}
		}
		return nil
	})
	if e := a.entry(user()); e == nil || e.ID != 51 {
		t.Fatal(e)
	}
	if l := a.phonePlaces(user(), a.entry(user())); len(l) != 3 || l[0].ID != 51 {
		t.Fatal(l)
	}
}

func readFile(t *testing.T, p string) string {
	b, err := os.ReadFile(p)
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}
func decode64(t *testing.T, s string) string {
	b, err := base64.StdEncoding.DecodeString(s)
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

func setPhone(call func(method, path, ua string) *httptest.ResponseRecorder, dev, body string) (int, string) {
	w := call("POST "+body, "/set?d="+dev, "x")
	return w.Code, w.Body.String()
}

// What the page says has to match the iPhone's own Settings, so a phone that is only halfway in counts as well.
func TestConnecting(t *testing.T) {
	half := "list-sa event {(unnamed) {uniqueid=9 version=2 state=CONNECTING local-host=1.1.1.1 local-port=500 remote-host=5.5.5.5 remote-port=500 child-sas {}}}\n"
	full := "list-sa event {traverse {uniqueid=8 version=2 state=ESTABLISHED remote-host=6.6.6.6 remote-eap-id=sara child-sas {}}}\n"
	if !connecting(full+half, "5.5.5.5") || connecting(full+half, "6.6.6.6") || connecting(full+half, "5.5.5.50") || connecting("", "5.5.5.5") {
		t.Fatal("wrong phone")
	}
	if l := parseSAs(full + half); len(l) != 1 {
		t.Fatal("half a session is not a session yet:", l)
	}
}

// A chat app gets the title and the picture of a link, and nothing of the person's access.
func TestLinkPreview(t *testing.T) {
	st, _ := openStore(t.TempDir())
	a, u := newApp(st, t.TempDir()), &User{ID: 3, Name: "secretname", UUID: newUUID(), Token: randHex(16), Enabled: true}
	st.edit(func(d *Data) error {
		d.Settings.ServerAddr, d.Settings.ServerName, d.Settings.SetupDone = "192.0.2.1", "Accountor.ac", true
		d.Users = append(d.Users, u)
		return nil
	})
	get := func(path, ua string) (int, string) {
		r := httptest.NewRequest("GET", "/s/"+u.Token+path, nil)
		r.Header.Set("User-Agent", ua)
		r.Header.Set("Accept", "text/html")
		w := httptest.NewRecorder()
		a.serveSub(w, r)
		return w.Code, w.Body.String()
	}
	for _, ua := range []string{"TelegramBot (like TwitterBot)", "Mozilla/5.0 Chrome/140.0"} {
		_, b := get("", ua)
		card := strings.HasPrefix(ua, "Tele")
		if !strings.Contains(b, `<title>Accountor.ac | AcclineVPN</title>`) || !strings.Contains(b, `property="og:image" content="http`) || !strings.Contains(b, "/page/share.png") || !strings.Contains(b, `href="data:image/png;base64,`) || !strings.Contains(b, `name="robots" content="noindex"`) || strings.Contains(b, "ZgotmplZ") {
			t.Fatal(ua, b[:min(len(b), 4000)])
		}
		if strings.Contains(b, "secretname") == card || strings.Contains(b, "<script") == card {
			t.Fatal("the person's data", ua)
		}
	}
	for _, f := range []string{"/page/app.png", "/page/share.png", "/page/icon.png"} {
		if c, b := get(f, "x"); c != 200 || !strings.HasPrefix(b, "\x89PNG") {
			t.Fatal(f, c)
		}
	}
}

// What can't be read is not the same as a VPN that is off, and a phone keeps its name when its profile comes again.
func TestPhoneUnsure(t *testing.T) {
	old, fail := sysRun, true
	defer func() { sysRun = old }()
	sysRun = func(n string, args ...string) (string, error) {
		if slices.Contains(args, "--list-sas") && fail {
			return "", errors.New("busy")
		}
		return "", nil
	}
	x := &Xray{vpn: &vpnMgr{last: &vpnConf{Svcs: []vpnSvc{{Kind: "ikev2"}}}}}
	if n := x.vpnUse(vpnOff{Dev: "iphone-0123456789"}); !n.Lost || n.Up {
		t.Fatal(n)
	}
	fail = false
	if n := x.vpnUse(vpnOff{Dev: "iphone-0123456789"}); n.Lost || n.Up {
		t.Fatal(n)
	}
}

func TestBorrowPort(t *testing.T) {
	old := sysRun
	defer func() { sysRun = old }()
	rules, broken := map[string]int{}, ""
	sysRun = func(n string, args ...string) (string, error) {
		s := n + " " + strings.Join(args, " ")
		if broken != "" && strings.HasPrefix(s, broken) {
			return "", errors.New("no")
		}
		for _, f := range []string{" -I ", " -A "} {
			if strings.Contains(s, f) {
				rules[strings.Replace(s, f, " ", 1)]++
			}
		}
		if strings.Contains(s, " -D ") && rules[strings.Replace(s, " -D ", " ", 1)] > 0 {
			rules[strings.Replace(s, " -D ", " ", 1)]--
		}
		if strings.Contains(s, " -F ") {
			for k := range rules {
				if strings.HasPrefix(k, n+" ") && strings.Contains(k, "REDIRECT") {
					rules[k] = 0
				}
			}
		}
		return "", nil
	}
	left := func() (c int) {
		for _, v := range rules {
			c += v
		}
		return
	}
	back, err := borrowPort(4567)
	if err != nil || left() != 6 {
		t.Fatal(err, rules)
	}
	if back(); left() != 0 {
		t.Fatal("something stays behind", rules)
	}
	broken = "ip6tables"
	if back, err = borrowPort(4567); err != nil || left() != 3 {
		t.Fatal("a server without IPv6", err, rules)
	}
	back()
	broken = "iptables -w -t nat -A"
	if _, err = borrowPort(4567); err == nil || left() != 0 {
		t.Fatal(err, rules)
	}
}
