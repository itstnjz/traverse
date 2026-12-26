package main

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestOldLinks(t *testing.T) {
	st, err := openStore(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	st.edit(func(d *Data) error { d.Settings.ServerAddr, d.Settings.PanelPort, d.Settings.DirectSub = "9.9.9.9", 8443, false; return nil })
	a := newApp(st, t.TempDir())
	mk := func(name string) *User {
		u := &User{Name: name, UUID: newUUID(), Token: randHex(16), Enabled: true}
		if err := st.AddUsers([]*User{u}); err != nil {
			t.Fatal(err)
		}
		for _, x := range st.Users() {
			if x.Name == name {
				return x
			}
		}
		return nil
	}
	get := func(path, accept string, secure bool) *httptest.ResponseRecorder {
		r := httptest.NewRequest("GET", "http://9.9.9.9:8443"+path, nil)
		if secure {
			r = httptest.NewRequest("GET", "https://9.9.9.9:8443"+path, nil)
		}
		r.Header.Set("Accept", accept)
		w := httptest.NewRecorder()
		a.public().ServeHTTP(w, r)
		return w
	}
	const page = "text/html,*/*"
	ali, sara := mk("ali"), mk("sara")
	// A link that begins with http:// goes to the encrypted address, with all that follows it.
	if w := get("/s/"+ali.Token+"?f=page", page, false); w.Code != http.StatusTemporaryRedirect || w.Header().Get("Location") != "https://9.9.9.9:8443/s/"+ali.Token+"?f=page" {
		t.Fatal(w.Code, w.Header())
	}
	if w := get("/s/"+ali.Token, page, true); w.Code != 200 {
		t.Fatal(w.Code)
	}
	// What mail programs and messengers do to a link.
	for _, x := range []string{strings.ToUpper(ali.Token), ali.Token + ".", ali.Token + ")", ali.Token + "%E2%80%8C", "%E2%80%8E" + ali.Token, ali.Token + "%20hello", ali.Token + "%3E"} {
		if w := get("/s/"+x, page, true); w.Code != http.StatusFound || w.Header().Get("Location") != "/s/"+ali.Token {
			t.Fatal(x, w.Code, w.Header())
		}
		if w := get("/s/"+x, "*/*", true); w.Code != 200 {
			t.Fatal("an app with", x, w.Code)
		}
	}
	// Replaced and deleted links explain themselves, once a day also to the admin.
	old := ali.Token
	if err := st.EditUser(ali.ID, func(u *User) error { return act(u, "new-link", 0, 0) }); err != nil {
		t.Fatal(err)
	}
	st.DeleteUser(sara.ID)
	told := func(s string) (n int) {
		for _, e := range st.d.Events {
			if strings.Contains(e.Text, s) {
				n++
			}
		}
		return
	}
	for range 3 {
		if w := get("/s/"+old, page, true); w.Code != 404 || !strings.Contains(w.Body.String(), "This link was replaced") || !strings.Contains(w.Body.String(), "عوض شده") {
			t.Fatal(w.Code, w.Body)
		}
		if w := get("/s/"+sara.Token, page, true); w.Code != 404 || !strings.Contains(w.Body.String(), "no longer active") {
			t.Fatal(w.Code, w.Body)
		}
	}
	if told("old link of ali. The link was replaced") != 1 || told("old link of sara. This user was deleted") != 1 {
		t.Fatal(st.d.Events)
	}
	if w := get("/s/"+old, "*/*", true); w.Code != 404 || strings.Contains(w.Body.String(), "<") {
		t.Fatal(w.Code, w.Body)
	}
	// Links nobody ever had: a person gets a page, a scanner nothing at all, and the list stays short.
	for range 20 {
		if w := get("/s/"+randHex(16), page, true); w.Code != 404 || !strings.Contains(w.Body.String(), "does not work") {
			t.Fatal(w.Code)
		}
	}
	if n := told("a link that no user has"); n != 5 {
		t.Fatal(n)
	}
	for _, x := range []string{"", "x", "admin", old[:20], "wp-login.php"} {
		if w := get("/s/"+x, page, true); w.Code != 404 || strings.Contains(w.Body.String(), "<") {
			t.Fatal(x, w.Code, w.Body)
		}
	}
	// A profile must not be called an attachment, or an iPhone keeps it as a file.
	st.edit(func(d *Data) error { d.Settings.VPNCA, d.Settings.VPNCAKey, _ = newVPNCA("vpn.example.com"); return nil })
	reza := mk("reza")
	st.EditUser(reza.ID, func(u *User) error { u.ExpiresAt = time.Now().Unix() - 9; return nil })
	if w := get("/s/"+reza.Token+"/"+homeFile, page, true); w.Code != 404 || !strings.Contains(w.Body.String(), "plan has ended") {
		t.Fatal(w.Code, w.Body)
	}
	if get("/"+st.Settings().BasePath+"x", page, false).Code == 200 {
		t.Fatal("the panel over http")
	}
}

func TestHiddenWireGuard(t *testing.T) {
	st, _ := openStore(t.TempDir())
	a := newApp(st, t.TempDir())
	old := &Inbound{Kind: "wireguard", Name: "WireGuard", Port: 51820, Enabled: true} // from before 2.24
	old.Private, old.Public = newWGKeys()
	st.PutInbound(old)
	a.hideWG()
	i := st.Inbounds()[0]
	if len(i.UDP) != 1 || i.UDP[0] == 51820 || i.ServerKey == "" {
		t.Fatal(i)
	}
	a.hideWG() // and it stays as it is
	if j := st.Inbounds()[0]; j.UDP[0] != i.UDP[0] || j.ServerKey != i.ServerKey {
		t.Fatal(j)
	}
	if _, u := i.ports(); len(u) != 2 || !i.clash(&Inbound{Kind: "hysteria2", Port: i.UDP[0]}) {
		t.Fatal(u)
	}
	u := &User{ID: 7, Name: "a", UUID: newUUID(), Enabled: true}
	c, err := buildConfig(defaultSettings(), []*Inbound{i}, []*User{u}, allower(nil), nil, 1, 0)
	if err != nil {
		t.Fatal(err)
	}
	l := c["inbounds"].([]M)
	if len(l) < 2 || l[0]["tag"] != "in-1" || l[1]["tag"] != "in-1-udp" || l[0]["streamSettings"].(M)["finalmask"] != nil || l[1]["streamSettings"].(M)["finalmask"] == nil {
		t.Fatal(l)
	}
	n := 0
	for _, p := range publicPorts(c) {
		if p.UDP && (p.Port == 51820 && !p.Spare || p.Port == i.UDP[0] && p.Spare) {
			n++
		}
	}
	if n != 2 {
		t.Fatal(publicPorts(c))
	}
	e := Endpoint{Name: "x", Addr: "9.9.9.9", Port: i.Port, In: i, User: u}
	if strings.Contains(e.Link(), "mask") {
		t.Fatal("other apps get an ordinary link", e.Link())
	}
	if e.User = u.as("win"); !strings.Contains(e.Link(), "mask="+i.ServerKey) || !strings.Contains(e.Link(), "@9.9.9.9:51820?") {
		t.Fatal(e.Link())
	}
}
