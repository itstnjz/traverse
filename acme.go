package main

import (
	"bytes"
	"context"
	"crypto"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"crypto/tls"
	"crypto/x509"
	"encoding/base64"
	"encoding/json"
	"encoding/pem"
	"errors"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"
)

// The permanent subscription link. Its address is this server's own IP (or a name the admin owns), so unlike the free
// Cloudflare address it never changes. Let's Encrypt gives the certificate that makes apps accept it, also for a plain IP.
// A certificate for an IP lasts six days, one for a name some months. Both are renewed here halfway through.

var (
	acmeURL    = "https://acme-v02.api.letsencrypt.org/directory"
	acmeListen = ":80" // Let's Encrypt looks for its answer here; the port is open only during the check
	acmeRoots  *x509.CertPool
	acmeLocal  bool // tests may use private addresses
)

type fixedLink struct {
	dir  string
	busy sync.Mutex
	mu   sync.RWMutex
	cert *tls.Certificate
	host string
	err  string
	at   int64
	next time.Time
	warn bool
}

func (f *fixedLink) file(n string) string { return filepath.Join(f.dir, n) }

func (f *fixedLink) load() {
	if c, err := tls.LoadX509KeyPair(f.file("fixed.crt"), f.file("fixed.key")); err == nil {
		f.use(&c)
	}
}

func (f *fixedLink) use(c *tls.Certificate) {
	l, err := x509.ParseCertificate(c.Certificate[0])
	if err != nil {
		return
	}
	c.Leaf = l
	h := ""
	if len(l.IPAddresses) > 0 {
		h = l.IPAddresses[0].String()
	} else if len(l.DNSNames) > 0 {
		h = l.DNSNames[0]
	}
	f.mu.Lock()
	f.cert, f.host = c, h
	f.mu.Unlock()
}

// fixedHost is the address of the permanent link.
func (s Settings) fixedHost() string {
	if s.SubHost != "" {
		return s.SubHost
	}
	return s.ServerAddr
}

// ready tells whether apps can use the permanent link right now.
func (f *fixedLink) ready(host string) bool {
	f.mu.RLock()
	defer f.mu.RUnlock()
	return f.cert != nil && f.host == normHost(host) && time.Now().Before(f.cert.Leaf.NotAfter.Add(-time.Hour))
}

func normHost(h string) string {
	if ip := net.ParseIP(h); ip != nil {
		return ip.String()
	}
	return strings.ToLower(h)
}

// certFor picks the certificate for a visitor of the panel's port: the public one when it fits, otherwise the panel's own.
func (f *fixedLink) certFor(own *tls.Certificate) func(*tls.ClientHelloInfo) (*tls.Certificate, error) {
	return func(h *tls.ClientHelloInfo) (*tls.Certificate, error) {
		f.mu.RLock()
		defer f.mu.RUnlock()
		if f.cert != nil && time.Now().Before(f.cert.Leaf.NotAfter) {
			if n := strings.ToLower(h.ServerName); n == f.host || n == "" && net.ParseIP(f.host) != nil { // apps send no name for an IP
				return f.cert, nil
			}
		}
		return own, nil
	}
}

// keep gets or renews the certificate when it is time. force skips the pause after a failure.
func (a *App) keepFixed(ctx context.Context, force bool) {
	f, host := a.fixed, a.st.Settings().fixedHost()
	f.busy.Lock()
	defer f.busy.Unlock()
	f.mu.RLock()
	c, fits, next := f.cert, f.host == normHost(host), f.next
	f.mu.RUnlock()
	if c != nil && fits && time.Until(c.Leaf.NotAfter) > c.Leaf.NotAfter.Sub(c.Leaf.NotBefore)/2 || !force && time.Now().Before(next) {
		return
	}
	n, err := f.obtain(ctx, host)
	now := time.Now()
	f.mu.Lock()
	f.at, f.err, f.next = now.Unix(), "", now
	if err != nil {
		f.err, f.next = err.Error(), now.Add(3*time.Hour)
		if c == nil || !fits || time.Until(c.Leaf.NotAfter) < 48*time.Hour { // people are about to be locked out
			f.next = now.Add(30 * time.Minute)
		}
	}
	ending := err != nil && c != nil && fits && time.Until(c.Leaf.NotAfter) < 48*time.Hour && !f.warn
	f.warn = err != nil && (f.warn || ending)
	f.mu.Unlock()
	if err != nil {
		log.Print("permanent link: ", err)
		if ending {
			a.notify("tunnel", "The permanent link's certificate could not be renewed: "+err.Error())
		}
		return
	}
	f.use(n)
	if c == nil || !fits {
		a.st.Event("tunnel", "The permanent subscription link is ready at "+host)
	}
}

func (f *fixedLink) obtain(ctx context.Context, host string) (*tls.Certificate, error) {
	ip := net.ParseIP(host)
	if ip != nil && !acmeLocal && (ip.IsPrivate() || ip.IsLoopback() || !ip.IsGlobalUnicast()) {
		return nil, errors.New("this server's address is not a public one")
	}
	ctx, stop := context.WithTimeout(ctx, 3*time.Minute)
	defer stop()
	ln, err := net.Listen("tcp", acmeListen)
	if err != nil { // most often one of this panel's own connections: port 80 is among the doors that people come in through
		if ln, err = net.Listen("tcp", ":0"); err != nil {
			return nil, err
		}
		back, err := borrowPort(ln.Addr().(*net.TCPAddr).Port)
		if err != nil {
			ln.Close()
			return nil, errors.New("another program on this server uses port 80")
		}
		defer back()
	}
	c := &acme{http: &http.Client{Timeout: 30 * time.Second, Transport: &http.Transport{Proxy: http.ProxyFromEnvironment, TLSClientConfig: &tls.Config{RootCAs: acmeRoots}}}, answers: map[string]string{}}
	srv := &http.Server{ReadHeaderTimeout: 10 * time.Second, Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		c.mu.Lock()
		v, ok := c.answers[r.URL.Path]
		c.mu.Unlock()
		if !ok {
			notFound(w)
			return
		}
		w.Write([]byte(v))
	})}
	go srv.Serve(ln)
	defer srv.Close()
	if o, err := exec.Command("ufw", "status").Output(); err == nil && strings.HasPrefix(string(o), "Status: active") && !strings.Contains(string(o), "80/tcp") {
		exec.Command("ufw", "allow", "80/tcp").Run()
	}
	if c.key, err = loadKey(f.file("fixed-account.key")); err != nil {
		return nil, err
	}
	crt, key, err := c.certificate(ctx, host, ip)
	if err != nil {
		return nil, err
	}
	pair, err := tls.X509KeyPair(crt, key)
	if err != nil {
		return nil, errors.New("Let's Encrypt sent a certificate that does not fit")
	}
	if err := os.WriteFile(f.file("fixed.key"), key, 0o600); err != nil {
		return nil, err
	}
	return &pair, os.WriteFile(f.file("fixed.crt"), crt, 0o600)
}

// borrowPort sends new visitors of port 80 to another port for the few seconds of the check. Connections that are already
// open stay with the program that has the port, and so does traffic that only passes through this server.
var borrowPort = func(port int) (back func(), err error) {
	const chain = "TRAVERSE-ACME"
	to, done := strconv.Itoa(port), []func(){}
	back = func() {
		for _, f := range slices.Backward(done) {
			f()
		}
	}
	ok := false
	for _, t := range []string{"iptables", "ip6tables"} { // the address may be an IPv6 one
		jump := []string{"PREROUTING", "-p", "tcp", "--dport", "80", "-m", "addrtype", "--dst-type", "LOCAL", "-j", chain}
		allow := []string{"INPUT", "-p", "tcp", "--dport", to, "-j", "ACCEPT"}
		clean := func() {
			sysRun(t, "-w", "-t", "nat", "-F", chain)
			sysRun(t, append([]string{"-w", "-t", "nat", "-D"}, jump...)...)
			sysRun(t, "-w", "-t", "nat", "-X", chain)
		}
		clean() // left over, if this program was stopped halfway
		sysRun(t, "-w", "-t", "nat", "-N", chain)
		if _, e := sysRun(t, "-w", "-t", "nat", "-A", chain, "-p", "tcp", "-j", "REDIRECT", "--to-ports", to); e != nil {
			clean()
			continue
		}
		if _, e := sysRun(t, append([]string{"-w", "-t", "nat", "-I"}, jump...)...); e != nil {
			clean()
			continue
		}
		sysRun(t, append([]string{"-w", "-I"}, allow...)...)
		done = append(done, func() { clean(); sysRun(t, append([]string{"-w", "-D"}, allow...)...) })
		ok = ok || t == "iptables"
	}
	if !ok {
		back()
		return nil, errors.New("iptables")
	}
	return back, nil
}

func loadKey(p string) (*ecdsa.PrivateKey, error) {
	if b, err := os.ReadFile(p); err == nil {
		if d, _ := pem.Decode(b); d != nil {
			if k, err := x509.ParseECPrivateKey(d.Bytes); err == nil {
				return k, nil
			}
		}
	}
	k, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return nil, err
	}
	b, _ := x509.MarshalECPrivateKey(k)
	return k, os.WriteFile(p, pem.EncodeToMemory(&pem.Block{Type: "EC PRIVATE KEY", Bytes: b}), 0o600)
}

// acme is a small client for the protocol of Let's Encrypt (RFC 8555), with IP addresses (RFC 8738) and profiles.
type acme struct {
	http  *http.Client
	key   *ecdsa.PrivateKey
	kid   string
	nonce string
	dir   struct{ NewNonce, NewAccount, NewOrder string }

	mu      sync.Mutex
	answers map[string]string
}

type acmeProblem struct {
	Type, Detail string
	Status       int
}

func jose(b []byte) string { return base64.RawURLEncoding.EncodeToString(b) }

func (c *acme) jwk() string { // the exact form its fingerprint is made from
	x, y := make([]byte, 32), make([]byte, 32)
	return `{"crv":"P-256","kty":"EC","x":"` + jose(c.key.X.FillBytes(x)) + `","y":"` + jose(c.key.Y.FillBytes(y)) + `"}`
}

// post sends a signed request. A nil body only reads.
func (c *acme) post(ctx context.Context, u string, in, out any) (http.Header, []byte, error) {
	for try := 0; ; try++ {
		if c.nonce == "" {
			q, _ := http.NewRequestWithContext(ctx, "HEAD", c.dir.NewNonce, nil)
			r, err := c.http.Do(q)
			if err != nil {
				return nil, nil, errors.New("Let's Encrypt did not answer")
			}
			r.Body.Close()
			c.nonce = r.Header.Get("Replay-Nonce")
		}
		h := M{"alg": "ES256", "nonce": c.nonce, "url": u}
		if c.nonce = ""; c.kid != "" {
			h["kid"] = c.kid
		} else {
			h["jwk"] = json.RawMessage(c.jwk())
		}
		hb, _ := json.Marshal(h)
		body := ""
		if in != nil {
			b, _ := json.Marshal(in)
			body = jose(b)
		}
		sum := sha256.Sum256([]byte(jose(hb) + "." + body))
		r, s, err := ecdsa.Sign(rand.Reader, c.key, sum[:])
		if err != nil {
			return nil, nil, err
		}
		sig := make([]byte, 64)
		r.FillBytes(sig[:32])
		s.FillBytes(sig[32:])
		b, _ := json.Marshal(M{"protected": jose(hb), "payload": body, "signature": jose(sig)})
		q, err := http.NewRequestWithContext(ctx, "POST", u, bytes.NewReader(b))
		if err != nil {
			return nil, nil, err
		}
		q.Header.Set("Content-Type", "application/jose+json")
		q.Header.Set("User-Agent", "traverse/"+version)
		res, err := c.http.Do(q)
		if err != nil {
			return nil, nil, errors.New("Let's Encrypt did not answer")
		}
		o, _ := io.ReadAll(io.LimitReader(res.Body, 1<<20))
		res.Body.Close()
		c.nonce = res.Header.Get("Replay-Nonce")
		if res.StatusCode >= 400 {
			var p acmeProblem
			json.Unmarshal(o, &p)
			if strings.HasSuffix(p.Type, ":badNonce") && try < 4 {
				continue
			}
			return nil, nil, fmt.Errorf("Let's Encrypt answered: %s", p.Detail)
		}
		if out != nil {
			if err := json.Unmarshal(o, out); err != nil {
				return nil, nil, errors.New("Let's Encrypt sent an answer that could not be read")
			}
		}
		return res.Header, o, nil
	}
}

func (c *acme) certificate(ctx context.Context, host string, ip net.IP) (crt, key []byte, err error) {
	q, _ := http.NewRequestWithContext(ctx, "GET", acmeURL, nil)
	r, err := c.http.Do(q)
	if err != nil {
		return nil, nil, errors.New("Let's Encrypt did not answer")
	}
	err = json.NewDecoder(io.LimitReader(r.Body, 1<<20)).Decode(&c.dir)
	r.Body.Close()
	if err != nil || c.dir.NewOrder == "" {
		return nil, nil, errors.New("Let's Encrypt did not answer")
	}
	h, _, err := c.post(ctx, c.dir.NewAccount, M{"termsOfServiceAgreed": true}, nil)
	if err != nil {
		return nil, nil, err
	}
	c.kid = h.Get("Location")
	id := M{"type": "dns", "value": host}
	if ip != nil {
		id = M{"type": "ip", "value": ip.String()}
	}
	ask := M{"identifiers": []M{id}}
	if ip != nil { // the only kind there is for an IP; a name gets the usual, longer one
		ask["profile"] = "shortlived"
	}
	var order struct {
		Status                string
		Authorizations        []string
		Finalize, Certificate string
	}
	if h, _, err = c.post(ctx, c.dir.NewOrder, ask, &order); err != nil {
		return nil, nil, err
	}
	at := h.Get("Location")
	pause := func() error {
		select {
		case <-ctx.Done():
			return errors.New("Let's Encrypt took too long")
		case <-time.After(1500 * time.Millisecond):
			return nil
		}
	}
	for _, u := range order.Authorizations {
		type challenge struct {
			Type, URL, Token string
			Error            *acmeProblem
		}
		var z struct {
			Status     string
			Challenges []challenge
		}
		if _, _, err = c.post(ctx, u, nil, &z); err != nil {
			return nil, nil, err
		}
		if z.Status == "valid" {
			continue
		}
		i := slices.IndexFunc(z.Challenges, func(x challenge) bool { return x.Type == "http-01" })
		if i < 0 {
			return nil, nil, errors.New("Let's Encrypt offers no check that this server can answer")
		}
		sum := sha256.Sum256([]byte(c.jwk()))
		c.mu.Lock()
		c.answers["/.well-known/acme-challenge/"+z.Challenges[i].Token] = z.Challenges[i].Token + "." + jose(sum[:])
		c.mu.Unlock()
		if _, _, err = c.post(ctx, z.Challenges[i].URL, M{}, nil); err != nil {
			return nil, nil, err
		}
		for z.Status != "valid" {
			if err = pause(); err != nil {
				return nil, nil, err
			}
			if _, _, err = c.post(ctx, u, nil, &z); err != nil {
				return nil, nil, err
			}
			if z.Status == "invalid" {
				return nil, nil, errors.New("Let's Encrypt could not reach port 80 of " + host + ". Open port 80 (TCP) in your hosting provider's firewall.")
			}
		}
	}
	k, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return nil, nil, err
	}
	t := &x509.CertificateRequest{}
	if ip != nil {
		t.IPAddresses = []net.IP{ip}
	} else {
		t.DNSNames = []string{host}
	}
	csr, err := x509.CreateCertificateRequest(rand.Reader, t, crypto.Signer(k))
	if err != nil {
		return nil, nil, err
	}
	if _, _, err = c.post(ctx, order.Finalize, M{"csr": jose(csr)}, &order); err != nil {
		return nil, nil, err
	}
	for order.Status != "valid" {
		if order.Status == "invalid" {
			return nil, nil, errors.New("Let's Encrypt refused the certificate")
		}
		if err = pause(); err != nil {
			return nil, nil, err
		}
		if _, _, err = c.post(ctx, at, nil, &order); err != nil {
			return nil, nil, err
		}
	}
	if _, crt, err = c.post(ctx, order.Certificate, nil, nil); err != nil {
		return nil, nil, err
	}
	b, _ := x509.MarshalECPrivateKey(k)
	return crt, pem.EncodeToMemory(&pem.Block{Type: "EC PRIVATE KEY", Bytes: b}), nil
}

/* ---------- the addresses of a subscription ---------- */

// insideHost reaches this panel from inside any VPN connection, on every location. A AcclineVPN app whose link has died
// asks here, so it finds the new address as long as one connection still works.
const insideHost = "sub.traverse.internal"

func (a *App) fixedURL(u *User) string {
	s := a.st.Settings()
	if !a.fixed.ready(s.fixedHost()) {
		return ""
	}
	return "https://" + net.JoinHostPort(s.fixedHost(), strconv.Itoa(s.PanelPort)) + "/s/" + u.Token
}

// homes lists every address of a user's subscription, the preferred one first. With a pin, an app accepts exactly the
// panel's own certificate there; that works even without a public one.
func (a *App) homes(u *User) []M {
	s, l, seen := a.st.Settings(), []M{}, map[string]bool{}
	add := func(link, pin string) {
		if link == "" || seen[link] {
			return
		}
		seen[link] = true
		m := M{"u": link}
		if pin != "" {
			m["pin"] = pin
		}
		l = append(l, m)
	}
	own := "https://" + net.JoinHostPort(s.ServerAddr, strconv.Itoa(s.PanelPort)) + "/s/" + u.Token
	for _, x := range []string{a.subURL(u), a.fixedURL(u)} {
		if x == own {
			add(x, a.pin)
		}
		add(x, "")
	}
	if h := a.tun.Status(s).Host; h != "" {
		add("https://"+h+"/s/"+u.Token, "")
	}
	if a.pin != "" {
		add(own, a.pin)
	}
	return l
}

// moved tells apps that understand it to replace an address that may die with the permanent one.
func (a *App) moved(h http.Header, r *http.Request, u *User) {
	b, _ := json.Marshal(a.homes(u))
	h.Set("Traverse-Home", base64.StdEncoding.EncodeToString(b))
	x := a.fixedURL(u)
	if x == "" {
		return
	}
	if p, err := url.Parse(x); err == nil && a.st.Settings().FixedLink && !strings.EqualFold(p.Host, r.Host) {
		h.Set("Moved-Permanently-To", x) // Hiddify
		h.Set("New-Url", x)              // Happ
	}
	h.Set("Fallback-Url", x) // Happ
}

func (a *App) fixedView() M {
	s, f := a.st.Settings(), a.fixed
	ok := f.ready(s.fixedHost())
	f.mu.RLock()
	defer f.mu.RUnlock()
	m := M{"ready": ok, "error": f.err, "at": f.at, "address": "https://" + net.JoinHostPort(s.fixedHost(), strconv.Itoa(s.PanelPort))}
	if ok {
		m["until"] = f.cert.Leaf.NotAfter.Unix()
		if l := a.st.Users(); len(l) > 0 { // to try before switching everyone over
			m["test"] = fmt.Sprintf("%s/s/%s", m["address"], l[0].Token)
		}
	}
	return m
}

type home struct {
	Addr  string `json:"addr"`
	Print string `json:"print"`
}

// inside sends requests for insideHost to the local router: the panel itself, or an agent that passes them on.
func inside(c M, port int) {
	c["outbounds"] = append(c["outbounds"].([]any), M{"tag": "inside", "protocol": "freedom", "settings": M{"redirect": fmt.Sprintf("127.0.0.1:%d", port),
		"finalRules": []M{{"action": "allow", "network": "tcp", "ip": []string{"127.0.0.1"}, "port": strconv.Itoa(port)}}}}) // Xray refuses local addresses otherwise
	r := c["routing"].(M)
	r["rules"] = append([]any{M{"type": "field", "domain": []string{"full:" + insideHost}, "outboundTag": "inside"}}, r["rules"].([]any)...)
}

// passHome lets an agent answer for the panel: only subscriptions, and only over a connection to the panel's own certificate.
func passHome(get func() home, next http.Handler) http.Handler {
	var mu sync.Mutex
	var cl *http.Client
	print := ""
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := get()
		if host, _, err := net.SplitHostPort(r.Host); (err == nil && host != insideHost) || (err != nil && r.Host != insideHost) || !strings.HasPrefix(r.URL.Path, "/s/") || r.Method != "GET" || h.Addr == "" {
			next.ServeHTTP(w, r)
			return
		}
		mu.Lock()
		if cl == nil || print != h.Print {
			cl, print = pinnedClient(h.Print), h.Print
			cl.Transport.(*http.Transport).TLSClientConfig.ServerName = insideHost // asks for the panel's own certificate
		}
		c := cl
		mu.Unlock()
		q, err := http.NewRequestWithContext(r.Context(), "GET", "https://"+h.Addr+r.URL.EscapedPath(), nil)
		if err != nil {
			notFound(w)
			return
		}
		q.Header.Set("User-Agent", r.UserAgent())
		s, err := c.Do(q)
		if err != nil {
			w.WriteHeader(502)
			return
		}
		defer s.Body.Close()
		for k, v := range s.Header {
			w.Header()[k] = v
		}
		w.WriteHeader(s.StatusCode)
		io.Copy(w, io.LimitReader(s.Body, 16<<20))
	})
}
