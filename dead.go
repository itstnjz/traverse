package main

import (
	"fmt"
	"html"
	"net"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
)

// What happens with subscription links that no longer lead to anyone, or that were damaged on their way.

// profileType is what an iPhone, iPad or Mac takes as a profile to install.
const profileType = "application/x-apple-aspen-config"

// Retired is a link that worked once.
type Retired struct {
	Token string `json:"token"`
	Name  string `json:"name"`
	Why   string `json:"why"` // new, gone
	At    int64  `json:"at"`
	Told  int64  `json:"told,omitempty"` // when the panel last mentioned that someone opened it
}

func (d *Data) retire(u *User, why string) {
	if u.Token == "" {
		return
	}
	d.Retired = append(d.Retired, &Retired{Token: u.Token, Name: u.Name, Why: why, At: time.Now().Unix()})
	if n := len(d.Retired) - 5000; n > 0 {
		d.Retired = append([]*Retired(nil), d.Retired[n:]...)
	}
}

var linkRe = regexp.MustCompile(`^[^0-9A-Za-z]*([0-9A-Fa-f]{32})(?:[^0-9A-Za-z].*)?$`)

// cleanToken finds the token in what messengers and mail programs make of a link: capital letters, a full stop or bracket
// at the end, invisible characters. It returns "" when there is none.
func cleanToken(s string) string {
	if m := linkRe.FindStringSubmatch(s); m != nil {
		return strings.ToLower(m[1])
	}
	return ""
}

// secureSub sends a link that begins with http:// to the encrypted address of the same link.
func (a *App) secureSub(w http.ResponseWriter, r *http.Request) {
	s := a.st.Settings()
	host := r.Host
	if h, _, err := net.SplitHostPort(host); err == nil {
		host = h
	}
	host = strings.Trim(host, "[]")
	port := s.PanelPort
	if h := s.fixedHost(); a.fixed.ready(h) {
		host = h
	} else if h := a.tun.Status(s).Host; h != "" {
		host, port = h, 443
	}
	u := url.URL{Scheme: "https", Host: net.JoinHostPort(host, strconv.Itoa(port)), Path: r.URL.Path, RawQuery: r.URL.RawQuery}
	if port == 443 {
		u.Host = strings.TrimSuffix(u.Host, ":443")
	}
	w.Header().Set("Cache-Control", "no-store")
	http.Redirect(w, r, u.String(), http.StatusTemporaryRedirect)
}

// deadLink answers a link that belongs to nobody. A link that worked once is explained, and the admin hears about it once a day.
func (a *App) deadLink(w http.ResponseWriter, r *http.Request, token string) {
	if len(token) != 32 { // a scanner, not a customer
		notFound(w)
		return
	}
	var x Retired
	now := time.Now().Unix()
	a.st.mu.RLock()
	for _, o := range a.st.d.Retired {
		if o.Token == token {
			x = *o
		}
	}
	a.st.mu.RUnlock()
	if x.Token != "" && now-x.Told > 86400 {
		a.st.edit(func(d *Data) error {
			for _, o := range d.Retired {
				if o.Token == token {
					o.Told = now
				}
			}
			return nil
		})
		why := "This user was deleted."
		if x.Why == "new" {
			why = "The link was replaced on " + time.Unix(x.At, 0).UTC().Format("2006-01-02") + "; send them the new one."
		}
		a.st.Event("user", fmt.Sprintf("Someone opened the old link of %s. %s", x.Name, why))
	}
	if x.Token == "" && a.strangers.first(token) {
		a.st.Event("user", "Someone opened a link that no user has (it ends in "+token[28:]+"). It may be from before a user was deleted or got a new link.")
	}
	kind := "unknown"
	if x.Why != "" {
		kind = x.Why
	}
	sorry(w, r, kind)
}

var sorryText = map[string][4]string{ // English title and text, then Persian
	"new":     {"This link was replaced", "A newer link was made for this subscription. Ask your seller for it, or look in your latest email or message from them.", "این لینک عوض شده است", "برای این اشتراک لینک تازه‌ای ساخته شده است. لینک جدید را از فروشنده بگیرید یا در آخرین ایمیل یا پیام او پیدا کنید."},
	"gone":    {"This link is no longer active", "The subscription behind this link has been removed. Ask your seller for a new one.", "این لینک دیگر فعال نیست", "اشتراک این لینک حذف شده است. برای لینک جدید به فروشنده پیام دهید."},
	"unknown": {"This link does not work", "Part of it may be missing. Open the whole link again, or ask your seller for a new one.", "این لینک کار نمی‌کند", "شاید بخشی از لینک جا افتاده باشد. لینک کامل را دوباره باز کنید یا از فروشنده لینک جدید بگیرید."},
	"ended":   {"This plan has ended", "Renew the plan, then come back and try again.", "این اشتراک تمام شده است", "اشتراک را تمدید کنید و دوباره همین‌جا امتحان کنید."},
}

// sorry is a plain page for a person, and one line of text for an app. The status stays 404 for both.
func sorry(w http.ResponseWriter, r *http.Request, kind string) {
	t, h := sorryText[kind], w.Header()
	h.Set("Cache-Control", "no-store")
	h.Set("X-Robots-Tag", "noindex")
	h.Set("Referrer-Policy", "no-referrer")
	if !strings.Contains(r.Header.Get("Accept"), "text/html") {
		http.Error(w, t[0]+". "+t[1], 404)
		return
	}
	h.Set("Content-Type", "text/html; charset=utf-8")
	h.Set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'")
	w.WriteHeader(404)
	e := html.EscapeString
	fmt.Fprintf(w, `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><title>%s</title>
<style>:root{--b:#f4f5f7;--c:#fff;--t:#17181c;--m:#5d6068;--l:rgba(0,0,0,.07)}@media(prefers-color-scheme:dark){:root{--b:#0c0d0f;--c:#191a1d;--t:#f3f4f6;--m:#a0a3ab;--l:rgba(255,255,255,.08)}}
*{margin:0;box-sizing:border-box}body{min-height:100vh;display:grid;place-items:center;padding:20px;background:var(--b);color:var(--t);font:16px/1.65 system-ui,-apple-system,"Segoe UI",Roboto,Tahoma,sans-serif}
main{width:100%%;max-width:420px;display:grid;gap:12px}section{background:var(--c);border:1px solid var(--l);border-radius:20px;padding:22px 24px}h1{font-size:19px;line-height:1.4;font-weight:700;margin-bottom:6px}p{color:var(--m)}</style>
<main><section lang="fa" dir="rtl"><h1>%s</h1><p>%s</p></section><section><h1>%s</h1><p>%s</p></section></main></html>`, e(t[0]), e(t[2]), e(t[3]), e(t[0]), e(t[1]))
}

// strangers remembers which unknown links were mentioned today: each once, and only a few, so a scanner cannot fill the list.
type strangers struct {
	mu   sync.Mutex
	day  int64
	seen map[string]bool
}

func (s *strangers) first(t string) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	if d := time.Now().Unix() / 86400; d != s.day {
		s.day, s.seen = d, map[string]bool{}
	}
	if s.seen[t] || len(s.seen) >= 5 {
		return false
	}
	s.seen[t] = true
	return true
}
