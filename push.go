package main

// Notifications for the iPhone app. The page cannot watch anything while it is closed, but the server sees when a phone's VPN
// ends. It then sends a message through Apple's push service, encrypted for that one phone (RFC 8291), with a key of the
// panel's own (RFC 8292).

import (
	"bytes"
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
	"encoding/binary"
	"encoding/json"
	"fmt"
	"io"
	"math/big"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"
)

// PushSub is where one phone receives its notifications.
type PushSub struct {
	Endpoint string `json:"endpoint"`
	Key      string `json:"key"`
	Auth     string `json:"auth"`
	Lang     string `json:"lang"`
}

var pushHosts = func(h string) bool { return h == "web.push.apple.com" || strings.HasSuffix(h, ".push.apple.com") }

// pushKey is the panel's own key for notifications, made when the first phone asks for them.
func (a *App) pushKey() (*ecdh.PrivateKey, error) {
	if s := a.st.Settings().PushKey; s != "" {
		b, err := base64.RawURLEncoding.DecodeString(s)
		if err != nil {
			return nil, err
		}
		return ecdh.P256().NewPrivateKey(b)
	}
	k, err := ecdh.P256().GenerateKey(rand.Reader)
	if err != nil {
		return nil, err
	}
	err = a.st.edit(func(d *Data) error {
		if d.Settings.PushKey == "" {
			d.Settings.PushKey = base64.RawURLEncoding.EncodeToString(k.Bytes())
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	b, _ := base64.RawURLEncoding.DecodeString(a.st.Settings().PushKey) // two phones may have asked at once
	return ecdh.P256().NewPrivateKey(b)
}

func unb64(s string) []byte {
	b, _ := base64.RawURLEncoding.DecodeString(strings.TrimRight(strings.NewReplacer("+", "-", "/", "_").Replace(s), "="))
	return b
}

func (s *PushSub) check() error {
	u, err := url.Parse(s.Endpoint)
	if err != nil || u.Scheme != "https" || !pushHosts(u.Hostname()) || len(s.Endpoint) > 1024 {
		return bad("this phone's notification address is not one of Apple's")
	}
	if _, err := ecdh.P256().NewPublicKey(unb64(s.Key)); err != nil || len(unb64(s.Auth)) != 16 {
		return bad("this phone's notification key is not valid")
	}
	return nil
}

// seal encrypts a message so that only the phone can read it.
func (s *PushSub) seal(text []byte) ([]byte, error) {
	theirs, err := ecdh.P256().NewPublicKey(unb64(s.Key))
	if err != nil {
		return nil, err
	}
	mine, err := ecdh.P256().GenerateKey(rand.Reader)
	if err != nil {
		return nil, err
	}
	secret, err := mine.ECDH(theirs)
	if err != nil {
		return nil, err
	}
	pub, salt := mine.PublicKey().Bytes(), randBytes(16)
	ikm, err := hkdf.Key(sha256.New, secret, unb64(s.Auth), "WebPush: info\x00"+string(theirs.Bytes())+string(pub), 32)
	if err != nil {
		return nil, err
	}
	key, err := hkdf.Key(sha256.New, ikm, salt, "Content-Encoding: aes128gcm\x00", 16)
	if err != nil {
		return nil, err
	}
	nonce, err := hkdf.Key(sha256.New, ikm, salt, "Content-Encoding: nonce\x00", 12)
	if err != nil {
		return nil, err
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	g, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}
	out := binary.BigEndian.AppendUint32(append([]byte{}, salt...), 4096)
	out = append(append(out, byte(len(pub))), pub...)
	return g.Seal(out, nonce, append(text, 2), nil), nil
}

// vapid shows the push service that a message comes from the panel that the phone allowed.
func vapid(k *ecdh.PrivateKey, endpoint string, now time.Time) (string, error) {
	u, err := url.Parse(endpoint)
	if err != nil {
		return "", err
	}
	pub := k.PublicKey().Bytes() // 4, x, y
	p := &ecdsa.PrivateKey{D: new(big.Int).SetBytes(k.Bytes()), PublicKey: ecdsa.PublicKey{Curve: elliptic.P256(), X: new(big.Int).SetBytes(pub[1:33]), Y: new(big.Int).SetBytes(pub[33:])}}
	e := base64.RawURLEncoding
	c, _ := json.Marshal(M{"aud": u.Scheme + "://" + u.Host, "exp": now.Add(12 * time.Hour).Unix(), "sub": "https://github.com/itstnjz/traverse"})
	t := e.EncodeToString([]byte(`{"typ":"JWT","alg":"ES256"}`)) + "." + e.EncodeToString(c)
	h := sha256.Sum256([]byte(t))
	r, s, err := ecdsa.Sign(rand.Reader, p, h[:])
	if err != nil {
		return "", err
	}
	sig := make([]byte, 64)
	r.FillBytes(sig[:32])
	s.FillBytes(sig[32:])
	return "vapid t=" + t + "." + e.EncodeToString(sig) + ", k=" + e.EncodeToString(pub), nil
}

var pushHTTP = &http.Client{Timeout: 20 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}

// pushTo sends one message. gone means that the phone no longer takes them.
func (a *App) pushTo(s *PushSub, kind string) (gone bool, err error) {
	k, err := a.pushKey()
	if err != nil {
		return false, err
	}
	w := pushWords[kind]
	n := w[0]
	if s.Lang == "fa" {
		n = w[1]
	}
	text, _ := json.Marshal(M{"title": n[0], "body": n[1], "kind": kind, "lang": s.Lang})
	b, err := s.seal(text)
	if err != nil {
		return false, err
	}
	who, err := vapid(k, s.Endpoint, time.Now())
	if err != nil {
		return false, err
	}
	q, err := http.NewRequest("POST", s.Endpoint, bytes.NewReader(b))
	if err != nil {
		return false, err
	}
	q.Header.Set("Authorization", who)
	q.Header.Set("Content-Encoding", "aes128gcm")
	q.Header.Set("Content-Type", "application/octet-stream")
	q.Header.Set("TTL", "3600") // a phone without internet is told when it is back
	q.Header.Set("Urgency", "high")
	q.Header.Set("Topic", "traverse-vpn") // only the newest one waits
	r, err := pushHTTP.Do(q)
	if err != nil {
		return false, err
	}
	defer r.Body.Close()
	m, _ := io.ReadAll(io.LimitReader(r.Body, 300))
	if r.StatusCode == 404 || r.StatusCode == 410 {
		return true, fmt.Errorf("the phone no longer takes notifications")
	}
	if r.StatusCode >= 300 {
		return false, fmt.Errorf("Apple answered %d: %s", r.StatusCode, m)
	}
	return false, nil
}

var pushWords = map[string][2][2]string{
	"on":   {{"Notifications are on", "You will be told here when the VPN is interrupted."}, {"اعلان‌ها روشن شد", "اگر VPN قطع شود، همین‌جا به شما خبر می‌دهیم."}},
	"end":  {{"VPN disconnected", "The VPN has stopped, so you are not protected now. Tap to connect again."}, {"VPN قطع شد", "VPN متوقف شده و الان محافظت نمی‌شوید. برای اتصال دوباره بزنید."}},
	"plan": {{"VPN disconnected", "Your plan has ended or its data is used up, so you are not protected now."}, {"VPN قطع شد", "اشتراک یا حجم شما تمام شده و الان محافظت نمی‌شوید."}},
}

// setPush stores where a phone wants its notifications, or forgets it. The first message shows that they arrive.
func (a *App) setPush(u *User, dev string, s *PushSub) error {
	if s.Endpoint == "" {
		a.phoneOf(u.ID, dev, func(p *Phone) { p.Push = nil })
		return nil
	}
	if s.Lang != "fa" {
		s.Lang = "en"
	}
	if err := s.check(); err != nil {
		return err
	}
	if _, err := a.pushTo(s, "on"); err != nil {
		return bad("the notification could not be sent: %v", err)
	}
	a.phoneOf(u.ID, dev, func(p *Phone) { p.Push = s })
	return nil
}

type phoneWatch struct {
	mu  sync.Mutex
	on  map[string]int       // connected phones, and how many looks in a row they were missing
	off map[string]time.Time // switched off in the app
}

func (w *phoneWatch) quit(dev string) {
	w.mu.Lock()
	defer w.mu.Unlock()
	if w.off == nil {
		w.off = map[string]time.Time{}
	}
	w.off[dev] = time.Now()
}

// devsOn lists the phones that are signed in on an entry server. ok is false when it could not be asked.
func (a *App) devsOn(e *Server) (l []string, ok bool) {
	if e.ID == 0 {
		return a.xr.devs()
	}
	r := a.remote(e.ID)
	return l, r != nil && r.post(e, "/agent/vpn-devs", M{}, &l) == nil
}

// watchPhones tells people whose VPN ended without them.
func (a *App) watchPhones(context.Context) {
	type who struct {
		id    int64
		can   bool
		phone Phone
	}
	at, all := map[int64][]who{}, map[string]bool{}
	servers := map[int64]*Server{}
	for _, u := range a.st.Users() {
		_, phones := u.copyUse()
		for _, p := range phones {
			if p.Push == nil {
				continue
			}
			if e := a.entry(u); e != nil {
				servers[e.ID] = e
				at[e.ID] = append(at[e.ID], who{u.ID, u.CanConnect(time.Now().Unix()), p})
				all[p.ID] = true
			}
		}
	}
	w := &a.phones
	w.mu.Lock()
	for d := range w.on {
		if !all[d] {
			delete(w.on, d)
		}
	}
	for d, t := range w.off {
		if time.Since(t) > 2*time.Minute {
			delete(w.off, d)
		}
	}
	w.mu.Unlock()
	for id, l := range at {
		up, ok := a.devsOn(servers[id])
		if !ok {
			continue
		}
		here := map[string]bool{}
		for _, d := range up {
			here[d] = true
		}
		for _, x := range l {
			w.mu.Lock()
			if w.on == nil {
				w.on = map[string]int{}
			}
			n, was := w.on[x.phone.ID]
			_, quit := w.off[x.phone.ID]
			tell := false
			switch {
			case here[x.phone.ID]:
				w.on[x.phone.ID] = 0
			case was && (quit || n >= 2): // a change of network brings the session back within seconds
				delete(w.on, x.phone.ID)
				tell = !quit
			case was:
				w.on[x.phone.ID] = n + 1
			}
			w.mu.Unlock()
			if !tell {
				continue
			}
			go func() {
				kind := "end"
				if !x.can {
					kind = "plan"
				}
				if gone, err := a.pushTo(x.phone.Push, kind); gone {
					a.phoneOf(x.id, x.phone.ID, func(p *Phone) { p.Push = nil })
				} else if err != nil {
					a.xr.log.add(time.Now().Format("2006/01/02 15:04:05") + " [AcclineVPN] a notification for an iPhone was not sent: " + err.Error())
				}
			}()
		}
	}
}

// devs lists the names of the phones with a session here.
func (x *Xray) devs() (l []string, ok bool) {
	all := x.ikeSessions(func(s session) bool { return s.dev != "" })
	if all == nil {
		return nil, false
	}
	for _, s := range all {
		l = append(l, s.dev)
	}
	return l, true
}
