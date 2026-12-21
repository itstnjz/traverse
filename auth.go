package main

import (
	"crypto/ecdh"
	"crypto/hmac"
	"crypto/pbkdf2"
	"crypto/rand"
	"crypto/sha1"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base32"
	"encoding/base64"
	"encoding/binary"
	"encoding/hex"
	"fmt"
	"net/http"
	"strings"
	"sync"
	"time"
)

func randBytes(n int) []byte {
	b := make([]byte, n)
	if _, err := rand.Read(b); err != nil {
		panic(err)
	}
	return b
}
func randHex(n int) string { return hex.EncodeToString(randBytes(n)) }
func newUUID() string {
	b := randBytes(16)
	b[6], b[8] = b[6]&0x0f|0x40, b[8]&0x3f|0x80
	return fmt.Sprintf("%x-%x-%x-%x-%x", b[:4], b[4:6], b[6:8], b[8:10], b[10:])
}
func newRealityKeys() (priv, pub string) {
	k, err := ecdh.X25519().GenerateKey(rand.Reader)
	if err != nil {
		panic(err)
	}
	e := base64.RawURLEncoding
	return e.EncodeToString(k.Bytes()), e.EncodeToString(k.PublicKey().Bytes())
}
func sha(s string) string { h := sha256.Sum256([]byte(s)); return hex.EncodeToString(h[:]) }

const pbkdf2Rounds = 600000

func derive(p string, salt []byte) []byte {
	k, err := pbkdf2.Key(sha256.New, p, salt, pbkdf2Rounds, 32)
	if err != nil {
		panic(err)
	}
	return k
}
func hashPassword(p string) string {
	salt := randBytes(16)
	return hex.EncodeToString(salt) + "$" + hex.EncodeToString(derive(p, salt))
}
func checkPassword(p, stored string) bool {
	a, b, ok := strings.Cut(stored, "$")
	if !ok {
		return false
	}
	salt, _ := hex.DecodeString(a)
	want, _ := hex.DecodeString(b)
	return len(want) == 32 && subtle.ConstantTimeCompare(derive(p, salt), want) == 1
}

func totpAt(secret string, step int64) string {
	k, err := base32.StdEncoding.WithPadding(base32.NoPadding).DecodeString(secret)
	if err != nil {
		return ""
	}
	m := hmac.New(sha1.New, k)
	binary.Write(m, binary.BigEndian, step)
	h := m.Sum(nil)
	o := h[19] & 15
	return fmt.Sprintf("%06d", (binary.BigEndian.Uint32(h[o:])&0x7fffffff)%1000000)
}

// matchTOTP returns the matching time step, or 0. Steps are remembered so a code works once.
func matchTOTP(secret, code string, now time.Time) int64 {
	for d := int64(-1); d <= 1; d++ {
		st := now.Unix()/30 + d
		if c := totpAt(secret, st); c != "" && subtle.ConstantTimeCompare([]byte(c), []byte(strings.TrimSpace(code))) == 1 {
			return st
		}
	}
	return 0
}

// throttle blocks an address for 15 minutes after 5 failed sign-ins.
type throttle struct {
	mu sync.Mutex
	m  map[string]*struct {
		n     int
		until time.Time
	}
}

func (t *throttle) blocked(ip string) bool {
	t.mu.Lock()
	defer t.mu.Unlock()
	e := t.m[ip]
	return e != nil && e.n >= 5 && time.Now().Before(e.until)
}
func (t *throttle) fail(ip string) {
	t.mu.Lock()
	defer t.mu.Unlock()
	if t.m == nil || len(t.m) > 10000 {
		t.m = map[string]*struct {
			n     int
			until time.Time
		}{}
	}
	e := t.m[ip]
	if e == nil || time.Now().After(e.until) {
		e = &struct {
			n     int
			until time.Time
		}{}
		t.m[ip] = e
	}
	e.n++
	e.until = time.Now().Add(15 * time.Minute)
}
func (t *throttle) clear(ip string) { t.mu.Lock(); delete(t.m, ip); t.mu.Unlock() }

const cookieName = "traverse_session"

func (a *App) newSession(w http.ResponseWriter, r *http.Request) {
	tok, exp := randHex(32), time.Now().Add(7*24*time.Hour)
	a.st.edit(func(d *Data) error {
		for k, e := range d.Sessions {
			if e < time.Now().Unix() {
				delete(d.Sessions, k)
			}
		}
		d.Sessions[sha(tok)] = exp.Unix()
		return nil
	})
	http.SetCookie(w, &http.Cookie{Name: cookieName, Value: tok, Path: "/" + a.st.Settings().BasePath + "/", Expires: exp,
		HttpOnly: true, Secure: true, SameSite: http.SameSiteStrictMode})
}

// authed accepts a browser session or an API token. Browser writes need a custom header, which other sites cannot send.
func (a *App) authed(r *http.Request) bool {
	if h := r.Header.Get("Authorization"); strings.HasPrefix(h, "Bearer ") {
		k := sha(h[7:])
		a.st.mu.Lock()
		defer a.st.mu.Unlock()
		for _, t := range a.st.d.Tokens {
			if t.Hash == k {
				t.LastUsed, a.st.dirty = time.Now().Unix(), true
				return true
			}
		}
		return false
	}
	c, err := r.Cookie(cookieName)
	if err != nil {
		return false
	}
	if r.Method != "GET" && r.Header.Get("X-Traverse") != "1" {
		return false
	}
	a.st.mu.RLock()
	defer a.st.mu.RUnlock()
	return a.st.d.Sessions[sha(c.Value)] > time.Now().Unix()
}

func b64(b []byte) string { return base64.StdEncoding.EncodeToString(b) }
