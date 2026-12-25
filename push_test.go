package main

import (
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/ecdh"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/hkdf"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"io"
	"math/big"
	"net/http"
	"net/http/httptest"
	"regexp"
	"strings"
	"sync"
	"testing"
	"time"
)

var phoneName = regexp.MustCompile(`iphone-[0-9a-f]{10}`)

// receiver is a phone with its push service.
type receiver struct {
	key  *ecdh.PrivateKey
	auth []byte
	mu   sync.Mutex
	got  []M
	code int
	t    *testing.T
}

func (p *receiver) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	b, _ := io.ReadAll(r.Body)
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.code != 0 {
		w.WriteHeader(p.code)
		return
	}
	// the sender proves who it is
	h := strings.TrimPrefix(r.Header.Get("Authorization"), "vapid t=")
	tok, k, _ := strings.Cut(h, ", k=")
	s := strings.Split(tok, ".")
	pub, sig, claims := unb64(k), unb64(s[2]), M{}
	json.Unmarshal(unb64(s[1]), &claims)
	d := sha256.Sum256([]byte(s[0] + "." + s[1]))
	v := &ecdsa.PublicKey{Curve: elliptic.P256(), X: new(big.Int).SetBytes(pub[1:33]), Y: new(big.Int).SetBytes(pub[33:])}
	if !ecdsa.Verify(v, d[:], new(big.Int).SetBytes(sig[:32]), new(big.Int).SetBytes(sig[32:])) || claims["aud"] != "https://"+r.Host || r.Header.Get("TTL") == "" {
		p.t.Error("not signed properly", claims, r.Header)
	}
	// RFC 8291, from the phone's side
	salt, n := b[:16], int(b[20])
	from, err := ecdh.P256().NewPublicKey(b[21 : 21+n])
	if err != nil {
		p.t.Error(err)
		return
	}
	secret, _ := p.key.ECDH(from)
	ikm, _ := hkdf.Key(sha256.New, secret, p.auth, "WebPush: info\x00"+string(p.key.PublicKey().Bytes())+string(b[21:21+n]), 32)
	cek, _ := hkdf.Key(sha256.New, ikm, salt, "Content-Encoding: aes128gcm\x00", 16)
	nonce, _ := hkdf.Key(sha256.New, ikm, salt, "Content-Encoding: nonce\x00", 12)
	c, _ := aes.NewCipher(cek)
	g, _ := cipher.NewGCM(c)
	x, err := g.Open(nil, nonce, b[21+n:], nil)
	if err != nil || x[len(x)-1] != 2 {
		p.t.Error("cannot be read", err)
		return
	}
	m := M{}
	json.Unmarshal(x[:len(x)-1], &m)
	p.got = append(p.got, m)
	w.WriteHeader(201)
}
func (p *receiver) kinds() (l string) {
	time.Sleep(150 * time.Millisecond)
	p.mu.Lock()
	defer p.mu.Unlock()
	for _, m := range p.got {
		l += m["kind"].(string) + " "
	}
	return
}

func TestPush(t *testing.T) {
	has, run, root, look, hosts, client := sysHas, sysRun, vpnRoot, sysWatch, pushHosts, pushHTTP
	defer func() {
		sysHas, sysRun, vpnRoot, sysWatch, pushHosts, pushHTTP = has, run, root, look, hosts, client
	}()
	if pushHosts("evil.com") || pushHosts("push.apple.com.evil.com") || pushHosts("127.0.0.1") || !pushHosts("web.push.apple.com") {
		t.Fatal("any address would be called")
	}
	vpnRoot, sysHas = t.TempDir(), func(string) bool { return true }
	sysWatch = func(context.Context, func(string), string, ...string) { select {} }
	var mu sync.Mutex
	sas, broken := "", false
	sysRun = func(n string, args ...string) (string, error) {
		mu.Lock()
		defer mu.Unlock()
		if n == "swanctl" && args[0] == "--list-sas" {
			if broken {
				return "", io.EOF
			}
			return sas, nil
		}
		return "", nil
	}
	st, _ := openStore(t.TempDir())
	a := newApp(st, t.TempDir())
	st.edit(func(d *Data) error {
		d.Settings.ServerAddr, d.Settings.Country, d.Settings.DirectSub = "9.9.9.9", "DE", true
		d.Users = []*User{{ID: 7, Name: "sara", UUID: newUUID(), Token: "tok", Enabled: true}}
		return nil
	})
	in := &Inbound{Kind: "ikev2", Name: "IKEv2", Enabled: true}
	if err := a.prepare(in); err != nil {
		t.Fatal(err)
	}
	st.PutInbound(in)
	a.Sync()
	ph := &receiver{auth: randBytes(16), t: t}
	ph.key, _ = ecdh.P256().GenerateKey(rand.Reader)
	apple := httptest.NewTLSServer(ph)
	defer apple.Close()
	pushHTTP, pushHosts = apple.Client(), func(string) bool { return true }
	call := func(path, body string) *httptest.ResponseRecorder {
		w := httptest.NewRecorder()
		a.serveSub(w, httptest.NewRequest("POST", "/s/tok"+path, strings.NewReader(body)))
		return w
	}
	// The profile names the phone and says which version it is.
	w := httptest.NewRecorder()
	a.serveSub(w, httptest.NewRequest("GET", "/s/tok/"+homeFile, nil))
	dev := phoneName.FindString(w.Body.String())
	u := st.Users()[0]
	ver := a.profileVer(u)
	if dev == "" || !strings.Contains(w.Body.String(), "&amp;v="+ver) {
		t.Fatal(w.Body.String())
	}
	w = httptest.NewRecorder()
	a.serveSub(w, httptest.NewRequest("GET", "/s/tok/"+homeFile+"?d="+dev, nil))
	if phoneName.FindString(w.Body.String()) != dev || len(st.Users()[0].Phones) != 1 {
		t.Fatal("an update makes another phone of it")
	}
	w = httptest.NewRecorder()
	a.serveSub(w, httptest.NewRequest("GET", "/s/tok/"+homeFile+"?d=iphone-0123456789", nil))
	if strings.Contains(w.Body.String(), "iphone-0123456789") {
		t.Fatal("a name that nobody gave out was accepted")
	}
	w = httptest.NewRecorder()
	a.serveSub(w, httptest.NewRequest("GET", "/s/tok/"+homeFile+"?d="+dev+"&c=emerald", nil))
	if string(homeIcon("emerald")) == string(homeIcon("../sky")) || string(homeIcon("nothing")) != string(homeIcon("sky")) || !strings.Contains(w.Body.String(), "&amp;c=emerald") || !strings.Contains(w.Body.String(), base64.StdEncoding.EncodeToString(homeIcon("emerald"))) {
		t.Fatal("the icon is not in the chosen color")
	}
	st.edit(func(d *Data) error { d.Settings.ServerName = "Another"; return nil })
	if a.profileVer(u) == ver {
		t.Fatal("the change was not noticed")
	}
	a.phones.off = nil

	e := base64.RawURLEncoding
	sub := `{"endpoint":"` + apple.URL + `/x","key":"` + e.EncodeToString(ph.key.PublicKey().Bytes()) + `","auth":"` + e.EncodeToString(ph.auth) + `","lang":"fa"}`
	if w := call("/push?d="+dev, sub); w.Code != 200 || ph.kinds() != "on " || ph.got[0]["title"] != "اعلان‌ها روشن شد" {
		t.Fatal(w.Code, w.Body, ph.got)
	}
	if b, _ := json.Marshal(a.settingsView()); strings.Contains(string(b), st.Settings().PushKey) || st.Settings().PushKey == "" {
		t.Fatal("the key is shown")
	}
	step := func(on bool, times int) {
		mu.Lock()
		if sas = ""; on {
			sas = `list-sa event {traverse {uniqueid=5 state=ESTABLISHED remote-host=5.5.5.5 remote-id=` + dev + ` remote-eap-id=sara remote-vips=[10.66.128.1] child-sas {}}}`
		}
		mu.Unlock()
		for range times {
			a.watchPhones(context.Background())
		}
	}
	step(false, 5) // never connected: nothing to say
	step(true, 2)
	step(false, 2) // a moment without it is a change of network
	step(true, 1)
	if k := ph.kinds(); k != "on " {
		t.Fatal("told too early", k)
	}
	mu.Lock()
	broken = true
	mu.Unlock()
	step(true, 6)
	mu.Lock()
	broken = false
	mu.Unlock()
	if k := ph.kinds(); k != "on " {
		t.Fatal("told without knowing", k)
	}
	step(false, 6)
	if k := ph.kinds(); k != "on end " {
		t.Fatal(k)
	}
	step(true, 1) // switched off in the app: they know
	call("/off?d="+dev, "")
	step(false, 6)
	if k := ph.kinds(); k != "on end " {
		t.Fatal(k)
	}
	a.phones.off = nil
	step(true, 1)
	st.edit(func(d *Data) error { d.Users[0].ExpiresAt = 5; return nil })
	step(false, 4)
	if k := ph.kinds(); k != "on end plan " {
		t.Fatal(k)
	}
	step(true, 1)
	ph.mu.Lock()
	ph.code = 410
	ph.mu.Unlock()
	step(false, 4)
	time.Sleep(200 * time.Millisecond)
	if st.Users()[0].Phones[0].Push != nil {
		t.Fatal("a phone that is gone is still told")
	}
	pushHosts = hosts
	if w := call("/push?d="+dev, sub); w.Code != 409 {
		t.Fatal("another address was accepted")
	}
	if w := call("/push?d="+dev, `{}`); w.Code != 200 {
		t.Fatal(w.Code)
	}
}
