package main

import (
	"cmp"
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"crypto/tls"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/hex"
	"encoding/pem"
	"math/big"
	"net"
	"slices"
	"sync"
	"time"
)

// targetPool are large ordinary sites REALITY can imitate. Search engines and phone makers' sites that
// censors watch closely are left out, and so are sites served by Cloudflare, whose edge would then be
// reachable through this server.
var targetPool = []string{"www.asus.com", "www.nvidia.com", "www.amd.com", "www.logitech.com", "www.cisco.com", "www.oracle.com",
	"www.sony.com", "www.tesla.com", "www.lenovo.com", "www.samsung.com", "www.hp.com", "www.dell.com", "www.python.org", "addons.mozilla.org",
	"www.bosch.com", "www.siemens.com", "www.philips.com", "www.yamaha.com"}

type probeResult struct {
	Host  string `json:"host"`
	Ms    int64  `json:"ms"`
	Error string `json:"error"`
}

// probeTarget makes sure a site offers what REALITY relies on: TLS 1.3, HTTP/2 and X25519, with a valid certificate.
func probeTarget(t string) probeResult {
	host, dest := splitTarget(t)
	r := probeResult{Host: t}
	d := tls.Dialer{NetDialer: &net.Dialer{Timeout: 4 * time.Second}, Config: &tls.Config{ServerName: host, MinVersion: tls.VersionTLS13,
		NextProtos: []string{"h2"}, CurvePreferences: []tls.CurveID{tls.X25519MLKEM768, tls.X25519}}}
	best := time.Hour
	for range 2 { // the faster of two tries, so one lost packet does not decide
		ctx, c := context.WithTimeout(context.Background(), 6*time.Second)
		b := time.Now()
		cn, err := d.DialContext(ctx, "tcp", dest)
		c()
		if err != nil {
			r.Error = err.Error()
			return r
		}
		p := cn.(*tls.Conn).ConnectionState().NegotiatedProtocol
		cn.Close()
		if p != "h2" {
			r.Error = "it does not support HTTP/2"
			return r
		}
		best = min(best, time.Since(b))
	}
	r.Ms = best.Milliseconds()
	return r
}

// probeTargets tests sites side by side and returns them best first.
func probeTargets(hosts []string) []probeResult {
	out := make([]probeResult, len(hosts))
	var wg sync.WaitGroup
	for n, h := range hosts {
		if name, _ := splitTarget(h); !hostNameRe.MatchString(name) {
			out[n] = probeResult{Host: h, Error: "not a site name"}
			continue
		}
		wg.Add(1)
		go func() { defer wg.Done(); out[n] = probeTarget(h) }()
	}
	wg.Wait()
	slices.SortStableFunc(out, func(a, b probeResult) int {
		if (a.Error == "") != (b.Error == "") {
			if a.Error == "" {
				return -1
			}
			return 1
		}
		return cmp.Compare(a.Ms, b.Ms)
	})
	return out
}

// probe runs the test from the location that will use the site.
func (a *App) probe(v *Server, hosts []string) []probeResult {
	if v.ID == 0 {
		return probeTargets(hosts)
	}
	out := []probeResult{}
	if r := a.remote(v.ID); r != nil {
		r.post(v, "/agent/probe", hosts, &out)
	}
	return out
}

func (a *App) bestTarget(v *Server) string {
	if l := a.probe(v, targetPool); len(l) > 0 && l[0].Error == "" {
		return l[0].Host
	}
	return targetPool[0]
}

func selfSigned(name string) (cert, key string, err error) {
	k, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return
	}
	sn, _ := rand.Int(rand.Reader, big.NewInt(1<<62))
	t := &x509.Certificate{SerialNumber: sn, Subject: pkix.Name{CommonName: name}, DNSNames: []string{name}, NotBefore: time.Now().Add(-24 * time.Hour),
		NotAfter: time.Now().AddDate(10, 0, 0), KeyUsage: x509.KeyUsageDigitalSignature, ExtKeyUsage: []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth}, IsCA: true, BasicConstraintsValid: true}
	der, err := x509.CreateCertificate(rand.Reader, t, t, &k.PublicKey, k)
	if err != nil {
		return
	}
	kb, err := x509.MarshalECPrivateKey(k)
	return string(pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der})), string(pem.EncodeToMemory(&pem.Block{Type: "EC PRIVATE KEY", Bytes: kb})), err
}

// certPin is the SHA-256 of the certificate, which apps check instead of a public authority.
func certPin(p string) string {
	b, _ := pem.Decode([]byte(p))
	if b == nil {
		return ""
	}
	h := sha256.Sum256(b.Bytes)
	return hex.EncodeToString(h[:])
}
