package main

// IKEv2 and OpenVPN run beside Xray, using the system's own strongSwan and OpenVPN. The panel writes their
// configuration, checks sign-ins against its own user list, counts traffic and signs out users whose
// plan has ended. They work in phones' and computers' built-in VPN settings and in the OpenVPN apps, but
// both are easy for filters to recognise: in Iran and Russia they are usually blocked within minutes.

import (
	"bufio"
	"cmp"
	"crypto/hmac"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/subtle"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/asn1"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"encoding/pem"
	"errors"
	"fmt"
	"math/big"
	"net"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"slices"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

var vpnKinds = map[string]string{"openvpn-udp": "traverse-udp", "openvpn-tcp": "traverse-tcp", "ikev2": ""}

func (i *Inbound) system() bool { _, ok := vpnKinds[i.Kind]; return ok }

const vpnNet = "10.66.0.0/16"

var vpnPool = map[string]string{"openvpn-udp": "10.66.0.0 255.255.192.0", "openvpn-tcp": "10.66.64.0 255.255.192.0", "ikev2": "10.66.128.0/18"}
var vpnMgmt = map[string]int{"openvpn-udp": 30191, "openvpn-tcp": 30192}

type vpnUser struct {
	Email string `json:"email"`
	Login string `json:"login"`
	Pass  string `json:"pass"`
}
type vpnSvc struct {
	ID       int64  `json:"id"`
	Kind     string `json:"kind"`
	Port     int    `json:"port"`
	Cert     string `json:"cert"`
	Key      string `json:"key"`
	TLSCrypt string `json:"tlsCrypt,omitempty"`
}
type vpnConf struct {
	Addr  string    `json:"addr"`
	CA    string    `json:"ca"`
	Svcs  []vpnSvc  `json:"svcs"`
	Users []vpnUser `json:"users"`

	Exits  []vpnExit  `json:"exits,omitempty"`
	Phones []vpnPhone `json:"phones,omitempty"`
}

func (c *vpnConf) has(kind string) bool {
	return c != nil && slices.ContainsFunc(c.Svcs, func(s vpnSvc) bool { return s.Kind == kind })
}
func (c *vpnConf) ports() (out []portUse) {
	if c == nil {
		return
	}
	for _, s := range c.Svcs {
		switch s.Kind {
		case "ikev2":
			out = append(out, portUse{500, true, false}, portUse{4500, true, false})
		default:
			out = append(out, portUse{s.Port, s.Kind == "openvpn-udp", false})
		}
	}
	return
}

// Logins are the user's name in plain letters; the password comes from their secret ID, so resetting
// that ID also changes the password.
var loginRe = regexp.MustCompile(`[^a-z0-9._-]+`)

func vpnLogins(users []*User) map[int64]string {
	out, seen := map[int64]string{}, map[string]int{}
	sorted := slices.Clone(users)
	sort.Slice(sorted, func(a, b int) bool { return sorted[a].ID < sorted[b].ID })
	for _, u := range sorted {
		l := strings.Trim(loginRe.ReplaceAllString(strings.ToLower(u.Name), "-"), "-._")
		if len(l) > 24 {
			l = l[:24]
		}
		if l == "" {
			l = "user"
		}
		if seen[l]++; seen[l] > 1 {
			l += "-" + strconv.FormatInt(u.ID, 10)
		}
		out[u.ID] = l
	}
	return out
}
func vpnPass(u *User) string {
	m := hmac.New(sha256.New, []byte(u.UUID))
	m.Write([]byte("traverse-vpn"))
	return hex.EncodeToString(m.Sum(nil))[:16]
}

func pemOf(kind string, b []byte) string {
	return string(pem.EncodeToMemory(&pem.Block{Type: kind, Bytes: b}))
}
func newRSA() (string, error) {
	k, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		return "", err
	}
	return pemOf("RSA PRIVATE KEY", x509.MarshalPKCS1PrivateKey(k)), nil
}
func readRSA(s string) (*rsa.PrivateKey, error) {
	b, _ := pem.Decode([]byte(s))
	if b == nil {
		return nil, errors.New("bad key")
	}
	return x509.ParsePKCS1PrivateKey(b.Bytes)
}
func readCert(s string) (*x509.Certificate, error) {
	b, _ := pem.Decode([]byte(s))
	if b == nil {
		return nil, errors.New("bad certificate")
	}
	return x509.ParseCertificate(b.Bytes)
}

// newVPNCA makes the authority that every server's certificate is signed with. Users install it once.
func newVPNCA(name string) (cert, key string, err error) {
	if key, err = newRSA(); err != nil {
		return
	}
	k, _ := readRSA(key)
	t := &x509.Certificate{SerialNumber: big.NewInt(time.Now().UnixNano()), Subject: pkix.Name{CommonName: name + " VPN"}, NotBefore: time.Now().Add(-time.Hour),
		NotAfter: time.Now().AddDate(20, 0, 0), IsCA: true, BasicConstraintsValid: true, KeyUsage: x509.KeyUsageCertSign | x509.KeyUsageCRLSign}
	b, err := x509.CreateCertificate(rand.Reader, t, t, &k.PublicKey, k)
	return pemOf("CERTIFICATE", b), key, err
}

// vpnCert signs a server's certificate for its current address. RSA signatures are deterministic, so the
// same address always gives the same certificate and nothing restarts needlessly.
func vpnCert(caPEM, caKeyPEM, keyPEM, addr string) (string, error) {
	ca, err := readCert(caPEM)
	if err != nil {
		return "", err
	}
	ck, err := readRSA(caKeyPEM)
	if err != nil {
		return "", err
	}
	k, err := readRSA(keyPEM)
	if err != nil {
		return "", err
	}
	// Apple refuses server certificates that last longer than 825 days, so a new one is made each year.
	from := time.Date(time.Now().Year(), 1, 1, 0, 0, 0, 0, time.UTC).AddDate(0, 0, -30)
	h := sha256.Sum256([]byte(addr + keyPEM + from.String()))
	t := &x509.Certificate{SerialNumber: new(big.Int).SetBytes(h[:15]), Subject: pkix.Name{CommonName: addr}, NotBefore: from, NotAfter: from.AddDate(0, 0, 820), KeyUsage: x509.KeyUsageDigitalSignature | x509.KeyUsageKeyEncipherment,
		ExtKeyUsage:        []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth},
		UnknownExtKeyUsage: []asn1.ObjectIdentifier{{1, 3, 6, 1, 5, 5, 8, 2, 2}}} // IKE intermediate, which macOS and Windows ask for
	if ip := net.ParseIP(addr); ip != nil {
		t.IPAddresses = []net.IP{ip}
	} else {
		t.DNSNames = []string{addr}
	}
	b, err := x509.CreateCertificate(rand.Reader, t, ca, &k.PublicKey, ck)
	return pemOf("CERTIFICATE", b), err
}

func tlsCryptKey() string {
	b := randBytes(256)
	h := hex.EncodeToString(b)
	var s strings.Builder
	s.WriteString("-----BEGIN OpenVPN Static key V1-----\n")
	for i := 0; i < len(h); i += 32 {
		s.WriteString(h[i:i+32] + "\n")
	}
	s.WriteString("-----END OpenVPN Static key V1-----\n")
	return s.String()
}

// vpnFor gathers what one server needs, or nil if it runs neither.
func (a *App) vpnFor(server int64, ins []*Inbound, now int64) *vpnConf {
	s, v := a.st.Settings(), (*Server)(nil)
	if x, err := a.st.Server(server); err == nil {
		v = x
	}
	if v == nil || s.VPNCA == "" {
		return nil
	}
	c := &vpnConf{Addr: v.Addr, CA: s.VPNCA}
	users, allow, logins := a.st.Users(), allower(a.st.Groups()), vpnLogins(a.st.Users())
	seen := map[int64]bool{}
	for _, i := range ins {
		if !i.Enabled || !i.system() {
			continue
		}
		cert, err := vpnCert(s.VPNCA, s.VPNCAKey, i.CertKey, v.Addr)
		if err != nil {
			continue
		}
		c.Svcs = append(c.Svcs, vpnSvc{i.ID, i.Kind, i.Port, cert, i.CertKey, i.ServerKey})
		for _, u := range users {
			if !seen[u.ID] && u.CanConnect(now) && allow(u, i.ID) {
				seen[u.ID] = true
				c.Users = append(c.Users, vpnUser{userKey(u.ID, "vpn"), logins[u.ID], vpnPass(u)})
				for _, k := range u.kinds() { // a plus sign never appears in a login of its own
					c.Users = append(c.Users, vpnUser{userKey(u.ID, k), logins[u.ID] + "+" + k, vpnPass(u)})
				}
			}
		}
	}
	if len(c.Svcs) == 0 {
		return nil
	}
	return c
}

func vpnOf(c M) *vpnConf {
	raw, ok := c["_vpn"]
	if !ok || raw == nil {
		return nil
	}
	b, _ := json.Marshal(raw)
	var v vpnConf
	if json.Unmarshal(b, &v) != nil || len(v.Svcs) == 0 {
		return nil
	}
	return &v
}

// The system side. Paths and commands can be replaced in tests.
var (
	vpnRoot = "/"
	sysRun  = func(name string, args ...string) (string, error) {
		b, err := exec.Command(name, args...).CombinedOutput()
		return string(b), err
	}
	sysHas  = func(name string) bool { _, err := exec.LookPath(name); return err == nil }
	selfBin = func() string { p, _ := os.Executable(); return p }
)

type vpnMgr struct {
	mu         sync.Mutex
	dir        string
	log        func(string)
	last       *vpnConf
	installing bool
	tidied     time.Time
	seen       map[string][2]int64 // session -> bytes in, out last time
	steered    map[string]int      // address of a phone inside the VPN -> the way it is sent
	watching   bool
	gone       map[string]session // sessions that ended since the last count
}

func (m *vpnMgr) path(p string) string { return filepath.Join(vpnRoot, p) }

// write changes a file only when its text differs, and says whether it did.
func (m *vpnMgr) write(p, s string, mode os.FileMode) bool {
	if b, err := os.ReadFile(p); err == nil && string(b) == s {
		return false
	}
	os.MkdirAll(filepath.Dir(p), 0o755)
	os.WriteFile(p, []byte(s), mode)
	return true
}

func (m *vpnMgr) apply(c *vpnConf) {
	m.mu.Lock()
	defer m.mu.Unlock()
	users := map[string]string{}
	if c != nil {
		for _, u := range c.Users {
			users[u.Login] = u.Pass
		}
	}
	b, _ := json.Marshal(users)
	m.write(filepath.Join(m.dir, "vpn-users.json"), string(b), 0o600)
	last := m.last
	m.last = c
	if c == nil && last == nil {
		return
	}
	var need []string
	if c.has("openvpn-udp") || c.has("openvpn-tcp") {
		if !sysHas("openvpn") {
			need = append(need, "openvpn")
		}
	}
	if c.has("ikev2") && !sysHas("swanctl") {
		need = append(need, "charon-systemd", "strongswan-swanctl", "libcharon-extra-plugins", "libstrongswan-extra-plugins", "libstrongswan-standard-plugins", "libcharon-extauth-plugins")
	}
	if !sysHas("iptables") {
		need = append(need, "iptables")
	}
	if len(need) > 0 {
		m.last = nil
		if !m.installing {
			m.installing = true
			m.log("installing " + strings.Join(need, ", "))
			go func() {
				out, err := sysRun("sh", "-c", "export DEBIAN_FRONTEND=noninteractive; apt-get update -qq && apt-get install -y -qq "+strings.Join(need, " "))
				if err != nil {
					m.log("could not install the VPN programs: " + lastLine(out))
				}
				m.mu.Lock()
				m.installing = false
				m.mu.Unlock()
				m.apply(c)
			}()
		}
		return
	}
	if c != nil {
		m.network()
	}
	for kind, unit := range vpnKinds {
		if kind == "ikev2" {
			continue
		}
		conf := m.path("etc/openvpn/server/" + unit + ".conf")
		if !c.has(kind) {
			if last.has(kind) {
				sysRun("systemctl", "disable", "--now", "openvpn-server@"+unit)
				os.Remove(conf)
			}
			continue
		}
		for _, s := range c.Svcs {
			if s.Kind == kind && m.write(conf, m.openvpnServer(c, s), 0o600) {
				if out, err := sysRun("systemctl", "enable", "--now", "openvpn-server@"+unit); err != nil {
					m.log("OpenVPN did not start: " + lastLine(out))
				}
				sysRun("systemctl", "restart", "openvpn-server@"+unit)
			}
		}
	}
	m.strongswan(c, last)
	m.signOut(users)
	if c.has("ikev2") {
		m.watch()
	}
	if c.has("ikev2") {
		m.phoneNet()
		if len(c.Exits) > 0 {
			m.exitNet()
		}
		m.steer(m.sessions())
	}
}

// vpnDNS are the name servers that VPN clients are given, and where their questions really go. The addresses exist only
// inside the VPN. Android opens its encrypted DNS connection a moment before the tunnel carries traffic; with a public
// address that connection starts on the Wi-Fi, moves into the tunnel with the wrong sender and hangs, and the phone looks
// offline. An address that cannot be reached outside the VPN rules that out.
var vpnDNS = [][2]string{{"10.66.255.53", "1.1.1.1"}, {"10.66.255.54", "8.8.8.8"}}

// network lets VPN clients out to the internet, but not into the server's private networks.
func (m *vpnMgr) network() {
	m.write(m.path("etc/sysctl.d/90-traverse-vpn.conf"), "net.ipv4.ip_forward = 1\n", 0o644)
	sysRun("sysctl", "-q", "-w", "net.ipv4.ip_forward=1")
	rules := [][]string{
		{"-t", "nat", "POSTROUTING", "-s", vpnNet, "!", "-d", vpnNet, "-j", "MASQUERADE"},
		// The VPN's own wrapping leaves less room in each packet. Both ends of every connection are told so, because many
		// sites ignore the network's "packet too big" replies and would hang.
		{"-t", "mangle", "FORWARD", "-s", vpnNet, "-p", "tcp", "--tcp-flags", "SYN,RST", "SYN", "-j", "TCPMSS", "--set-mss", "1340"},
		{"-t", "mangle", "FORWARD", "-d", vpnNet, "-p", "tcp", "--tcp-flags", "SYN,RST", "SYN", "-j", "TCPMSS", "--set-mss", "1340"},
		{"FORWARD", "-d", vpnNet, "-m", "conntrack", "--ctstate", "RELATED,ESTABLISHED", "-j", "ACCEPT"},
		{"FORWARD", "-s", vpnNet, "-j", "ACCEPT"},
		{"FORWARD", "-s", vpnNet, "-d", "10.0.0.0/8,172.16.0.0/12,192.168.0.0/16,169.254.0.0/16,100.64.0.0/10", "-j", "DROP"},
		// Refused at once, so that phones trying encrypted DNS on these addresses go on to ordinary DNS without waiting.
		{"FORWARD", "-s", vpnNet, "-d", "10.66.255.0/24", "-j", "REJECT"},
	}
	for _, d := range vpnDNS {
		for _, p := range []string{"udp", "tcp"} {
			rules = append(rules, []string{"-t", "nat", "PREROUTING", "-s", vpnNet, "-d", d[0], "-p", p, "--dport", "53", "-j", "DNAT", "--to-destination", d[1]})
		}
	}
	m.six()
	for _, r := range rules {
		table, rule := []string{}, r
		if r[0] == "-t" {
			table, rule = r[:2], r[2:]
		}
		if _, err := sysRun("iptables", append(append(slices.Clone(table), "-C"), rule...)...); err != nil {
			sysRun("iptables", append(append(slices.Clone(table), "-I"), rule...)...)
		}
	}
}

// vpnNet6 is there so that a phone's IPv6 goes into the VPN as well. On mobile networks it would otherwise go around it, and
// sites would see the phone's own address. It ends here: apps go on with IPv4 at once.
const vpnNet6 = "fd66:7472:6176::/112"

var hasSix = func() bool { b, _ := os.ReadFile("/proc/net/if_inet6"); return len(b) > 0 }

func (m *vpnMgr) six() {
	if !hasSix() || !sysHas("ip6tables") {
		return
	}
	rule := []string{"-s", vpnNet6, "-j", "REJECT"}
	if _, err := sysRun("ip6tables", append([]string{"-C", "FORWARD"}, rule...)...); err != nil {
		sysRun("ip6tables", append([]string{"-I", "FORWARD"}, rule...)...)
	}
}

func (m *vpnMgr) openvpnServer(c *vpnConf, s vpnSvc) string {
	proto, extra := "udp", "fast-io\nexplicit-exit-notify 1\n"
	if s.Kind == "openvpn-tcp" {
		proto, extra = "tcp-server", ""
	}
	return fmt.Sprintf(`# Written by AcclineVPN. Changes here are replaced.
port %d
proto %s
dev tun
dev-type tun
topology subnet
server %s
push "redirect-gateway def1 bypass-dhcp"
push "dhcp-option DNS 10.66.255.53"
push "dhcp-option DNS 10.66.255.54"
push "block-outside-dns"
keepalive 10 60
data-ciphers AES-128-GCM:AES-256-GCM:CHACHA20-POLY1305
auth SHA256
dh none
tls-version-min 1.2
sndbuf 0
rcvbuf 0
%sverify-client-cert none
username-as-common-name
duplicate-cn
script-security 2
auth-user-pass-verify "%s vpn-auth %s" via-file
management 127.0.0.1 %d
persist-key
persist-tun
verb 1
<ca>
%s</ca>
<cert>
%s</cert>
<key>
%s</key>
<tls-crypt>
%s</tls-crypt>
`, s.Port, proto, vpnPool[s.Kind], extra, selfBin(), m.dir, vpnMgmt[s.Kind], c.CA, s.Cert, s.Key, s.TLSCrypt)
}

// The last two are for Android 11 and 12, which offer newer hashes for everything except deriving keys.
const ikeProposals = "aes256-sha256-ecp256,aes128-sha256-ecp256,aes256gcm16-prfsha256-ecp256,aes256-sha256-modp2048,aes128-sha256-modp2048,aes256-sha384-ecp384,aes256-sha256-prfsha1-modp4096,aes256-sha256-prfsha1-modp2048"
const espProposals = "aes256gcm16-ecp256,aes256gcm16,aes128gcm16,aes256-sha256-ecp256,aes256-sha256,aes128-sha256"

func (m *vpnMgr) strongswan(c, last *vpnConf) {
	conf := m.path("etc/swanctl/conf.d/traverse.conf")
	if !c.has("ikev2") {
		if last.has("ikev2") {
			os.Remove(conf)
			sysRun("swanctl", "--load-all", "--noprompt")
		}
		return
	}
	var s vpnSvc
	for _, x := range c.Svcs {
		if x.Kind == "ikev2" {
			s = x
		}
	}
	var sec strings.Builder
	for n, u := range c.Users {
		fmt.Fprintf(&sec, "  eap-%d {\n    id = %s\n    secret = \"%s\"\n  }\n", n, u.Login, u.Pass)
	}
	ts, pools, pool := "0.0.0.0/0", "traverse-pool", ""
	if hasSix() {
		ts, pools = ts+", ::/0", pools+", traverse-pool6"
		pool = "  traverse-pool6 {\n    addrs = " + vpnNet6 + "\n  }\n"
	}
	text := fmt.Sprintf(`# Written by AcclineVPN. Changes here are replaced.
connections {
  traverse {
    version = 2
    proposals = %s
    rekey_time = 0s
    pools = %s
    send_cert = always
    fragmentation = yes
    unique = never
    # A phone whose screen is off sleeps for minutes and answers nothing. Asking after it would end its VPN, so nobody asks;
    # what is really left behind is cleared away after half a day (see tidy).
    dpd_delay = 0s
    local {
      auth = pubkey
      certs = traverse.pem
      id = %s
    }
    remote {
      auth = eap-mschapv2
      eap_id = %%any
    }
    children {
      net {
        local_ts = %s
        esp_proposals = %s
        rekey_time = 0s
      }
    }
  }
}
pools {
  traverse-pool {
    addrs = %s
    dns = 10.66.255.53, 10.66.255.54
  }
%s}
secrets {
%s}
`, ikeProposals, pools, c.Addr, ts, espProposals, vpnPool["ikev2"], pool, sec.String())
	ch := m.write(m.path("etc/swanctl/x509/traverse.pem"), s.Cert, 0o644)
	ch = m.write(m.path("etc/swanctl/private/traverse.pem"), s.Key, 0o600) || ch
	ch = m.write(m.path("etc/swanctl/x509ca/traverse-ca.pem"), c.CA, 0o644) || ch
	ch = m.write(conf, text, 0o600) || ch
	if !last.has("ikev2") {
		// Windows names every authority it trusts in one message, which passes strongSwan's usual limit of 10,000 bytes on
		// some computers. The setting is read only when strongSwan starts.
		if m.write(m.path("etc/strongswan.d/traverse.conf"), "charon {\n    max_packet = 65000\n}\ncharon-systemd {\n    max_packet = 65000\n}\n", 0o644) {
			sysRun("systemctl", "try-restart", "strongswan")
		}
		if _, err := sysRun("systemctl", "enable", "--now", "strongswan"); err != nil {
			sysRun("systemctl", "enable", "--now", "strongswan-swanctl")
		}
		ch = true
	}
	if ch {
		if out, err := sysRun("swanctl", "--load-all", "--noprompt"); err != nil {
			m.log("strongSwan did not accept the configuration: " + lastLine(out))
		}
	}
}

// session is one signed-in VPN connection.
type session struct {
	key, login, kill string
	in, out          int64
	kind, ip, vip    string // the phone's address outside and inside the VPN
	secs             int64  // how long it has been up
	dev              string // the name an iPhone's profile gave it
	idle             int64  // seconds since the last packet from the phone
}

func (m *vpnMgr) sessions() (l []session) {
	c := m.last
	for kind := range vpnMgmt {
		if !c.has(kind) {
			continue
		}
		out, err := mgmt(vpnMgmt[kind], "status 3")
		if err != nil {
			continue
		}
		for _, line := range strings.Split(out, "\n") {
			f := strings.Split(strings.TrimRight(line, "\r"), "\t")
			if len(f) < 11 || f[0] != "CLIENT_LIST" {
				continue
			}
			in, _ := strconv.ParseInt(f[5], 10, 64)
			o, _ := strconv.ParseInt(f[6], 10, 64)
			l = append(l, session{key: kind + "/" + f[10], login: f[1], kill: "kill " + f[1], in: in, out: o, kind: kind})
		}
	}
	if c.has("ikev2") {
		if out, err := sysRun("swanctl", "--list-sas", "--raw"); err == nil {
			l = append(l, parseSAs(out)...)
		}
	}
	return
}

var (
	saRe    = regexp.MustCompile(`uniqueid=(\d+)`)
	eapRe   = regexp.MustCompile(`remote-eap-id=([^ }]+)`)
	vipRe   = regexp.MustCompile(`remote-vips=\[(?:[0-9a-f:]*:[0-9a-f:]* )?([0-9.]+)`)
	fromRe  = regexp.MustCompile(`remote-host=([^ }]+)`)
	upRe    = regexp.MustCompile(` established=(\d+)`)
	devRe   = regexp.MustCompile(` remote-id=(iphone-[0-9a-f]{10})\b`)
	idleRe  = regexp.MustCompile(` use-in=(\d+)`)
	bytesRe = regexp.MustCompile(`bytes-in=(\d+) .*?bytes-out=(\d+)`)
)

// connecting tells whether somebody at an address is halfway into the VPN.
func connecting(out, ip string) bool {
	for _, chunk := range strings.Split(out, " event {")[1:] {
		if h := fromRe.FindStringSubmatch(chunk); h != nil && h[1] == ip && strings.Contains(chunk, " state=CONNECTING") {
			return true
		}
	}
	return false
}

func parseSAs(out string) (l []session) {
	for _, chunk := range strings.Split(out, " event {")[1:] {
		id, eap := saRe.FindStringSubmatch(chunk), eapRe.FindStringSubmatch(chunk)
		if id == nil || eap == nil {
			continue
		}
		s := session{key: "ike/" + id[1], login: eap[1], kill: id[1], kind: "ikev2"}
		if h := fromRe.FindStringSubmatch(chunk); h != nil {
			s.ip = h[1]
		}
		if h := vipRe.FindStringSubmatch(chunk); h != nil {
			s.vip = h[1]
		}
		if h := upRe.FindStringSubmatch(chunk); h != nil {
			s.secs, _ = strconv.ParseInt(h[1], 10, 64)
		}
		if h := devRe.FindStringSubmatch(chunk); h != nil {
			s.dev = h[1]
		}
		s.idle = 1 << 30
		for _, h := range idleRe.FindAllStringSubmatch(chunk, -1) {
			n, _ := strconv.ParseInt(h[1], 10, 64)
			s.idle = min(s.idle, n)
		}
		for _, b := range bytesRe.FindAllStringSubmatch(chunk, -1) {
			in, _ := strconv.ParseInt(b[1], 10, 64)
			o, _ := strconv.ParseInt(b[2], 10, 64)
			s.in, s.out = s.in+in, s.out+o
		}
		l = append(l, s)
	}
	return
}

// asleep is how long a session may be silent before it counts as left behind: a phone overnight on a table is still connected.
const asleep = 12 * 3600

// stale picks the sessions that nobody will come back to: silent for half a day, or replaced by a newer one of the same phone.
func stale(l []session) (out []string) {
	newest := map[string]int64{}
	for _, s := range l {
		if n, ok := newest[s.dev]; s.dev != "" && (!ok || s.secs < n) {
			newest[s.dev] = s.secs
		}
	}
	for _, s := range l {
		quiet := min(s.idle, s.secs) // a session that never carried anything has been silent since it began
		if s.kind == "ikev2" && (quiet > asleep || s.dev != "" && s.secs > newest[s.dev] && quiet > 120) {
			out = append(out, s.kill)
		}
	}
	return
}

func mgmt(port int, cmd string) (string, error) {
	c, err := net.DialTimeout("tcp", net.JoinHostPort("127.0.0.1", strconv.Itoa(port)), 2*time.Second)
	if err != nil {
		return "", err
	}
	defer c.Close()
	c.SetDeadline(time.Now().Add(4 * time.Second))
	fmt.Fprintf(c, "%s\nquit\n", cmd)
	var b strings.Builder
	r := bufio.NewScanner(c)
	r.Buffer(make([]byte, 1<<16), 1<<22)
	for r.Scan() {
		t := r.Text()
		if t == "END" {
			break
		}
		b.WriteString(t + "\n")
	}
	return b.String(), nil
}

// signOut ends sessions of people who may no longer connect.
func (m *vpnMgr) signOut(users map[string]string) {
	if m.last == nil {
		return
	}
	for _, s := range m.sessions() {
		if _, ok := users[s.login]; ok {
			continue
		}
		if s.kind == "ikev2" {
			sysRun("swanctl", "--terminate", "--ike-id", s.kill, "--force")
		} else {
			mgmt(vpnMgmt[s.kind], s.kill)
		}
	}
}

// stats adds VPN traffic since the last call, in the same form Xray reports it.
func (m *vpnMgr) stats(users, inb map[string]*traffic) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.last == nil {
		return
	}
	if time.Since(m.tidied) > 5*time.Minute {
		m.tidied = time.Now()
		for _, id := range stale(m.sessions()) {
			go sysRun("swanctl", "--terminate", "--ike-id", id, "--force")
		}
	}
	email, tag := map[string]string{}, map[string]string{}
	for _, u := range m.last.Users {
		email[u.Login] = u.Email
	}
	for _, s := range m.last.Svcs {
		tag[s.Kind] = "in-" + strconv.FormatInt(s.ID, 10)
	}
	now := map[string][2]int64{}
	l := m.sessions()
	for k, s := range m.gone {
		if !slices.ContainsFunc(l, func(x session) bool { return x.key == k }) {
			l = append(l, s)
		}
	}
	m.gone = nil
	for _, s := range l {
		p := m.seen[s.key]
		up, down := max(0, s.in-p[0]), max(0, s.out-p[1])
		now[s.key] = [2]int64{s.in, s.out}
		who := email[s.login]
		if s.dev != "" {
			who = strings.TrimSuffix(who, "-vpn") + "-ios"
		}
		for _, x := range []struct {
			m map[string]*traffic
			k string
		}{{users, who}, {inb, tag[s.kind]}} {
			if x.k == "" || x.k == "-ios" || x.m == nil {
				continue
			}
			if x.m[x.k] == nil {
				x.m[x.k] = &traffic{}
			}
			x.m[x.k].Up += up
			x.m[x.k].Down += down
		}
	}
	m.seen = now
}

// vpnAuth is what OpenVPN runs for each sign-in: traverse vpn-auth DIR FILE, where FILE holds the login and password.
func vpnAuth(dir, file string) int {
	b, err := os.ReadFile(file)
	if err != nil {
		return 1
	}
	l := strings.SplitN(strings.ReplaceAll(string(b), "\r", ""), "\n", 3)
	if len(l) < 2 {
		return 1
	}
	var users map[string]string
	if b, err = os.ReadFile(filepath.Join(dir, "vpn-users.json")); err != nil || json.Unmarshal(b, &users) != nil {
		return 1
	}
	p, ok := users[l[0]]
	if !ok || subtle.ConstantTimeCompare([]byte(p), []byte(l[1])) != 1 {
		return 1
	}
	return 0
}

// The files people download for their own devices.

func (a *App) vpnFiles(u *User) (list []M) {
	s := a.st.Settings()
	if !u.CanConnect(time.Now().Unix()) {
		return nil
	}
	allow := allower(a.st.Groups())
	for _, v := range a.st.Servers() {
		if !v.Enabled || v.Bridge {
			continue
		}
		for _, i := range a.st.Inbounds() {
			if i.Server != v.ID || !i.Enabled || !allow(u, i.ID) || i.system() && s.VPNCA == "" || !i.system() && i.Kind != "wireguard" && i.Kind != "proxy" {
				continue
			}
			name := render(s.ConfigName, s, u, v, i.Name)
			base := fmt.Sprintf("%d-%d", v.ID, i.ID)
			switch i.Kind {
			case "wireguard":
				list = append(list, M{"name": name, "kind": "WireGuard", "server": v.ID, "cc": strings.ToUpper(v.Country), "city": v.City, "addr": v.Addr, "files": []M{
					{"label": "AmneziaWG", "file": base + "-1a.conf"}, {"label": "Device 1", "file": base + "-1.conf"}, {"label": "Device 2", "file": base + "-2.conf"}, {"label": "Device 3", "file": base + "-3.conf"}}})
			case "proxy":
				who, pass := userKey(u.ID, ""), proxyPass(u)
				list = append(list, M{"name": name, "kind": "SOCKS5 and HTTP", "server": v.ID, "cc": strings.ToUpper(v.Country), "city": v.City, "addr": v.Addr, "port": i.Port, "login": who, "pass": pass, "files": []M{},
					"link": "https://t.me/socks?" + url.Values{"server": {v.Addr}, "port": {strconv.Itoa(i.Port)}, "user": {who}, "pass": {pass}}.Encode()})
			case "ikev2":
				list = append(list, M{"name": name, "kind": "IKEv2", "server": v.ID, "cc": strings.ToUpper(v.Country), "city": v.City, "addr": v.Addr, "files": []M{
					{"label": "iPhone, iPad, Mac", "file": base + ".mobileconfig"}, {"label": "Android (strongSwan)", "file": base + ".sswan"}, {"label": "Windows", "file": base + ".ps1"}}})
			default:
				list = append(list, M{"name": name, "kind": map[string]string{"openvpn-udp": "OpenVPN UDP", "openvpn-tcp": "OpenVPN TCP"}[i.Kind], "server": v.ID, "cc": strings.ToUpper(v.Country), "city": v.City, "addr": v.Addr, "files": []M{{"label": "OpenVPN", "file": base + ".ovpn"}}})
			}
		}
	}
	return
}

func (a *App) vpnFile(u *User, file string) (name, ctype string, body []byte, ok bool) {
	if file == iphoneFile {
		body, ok = a.iphoneProfile(u)
		return file, profileType, body, ok
	}
	s := a.st.Settings()
	ext := filepath.Ext(file)
	var sid, iid int64
	if _, err := fmt.Sscanf(strings.TrimSuffix(file, ext), "%d-%d", &sid, &iid); err != nil {
		return
	}
	var in *Inbound
	for _, f := range a.vpnFiles(u) {
		for _, x := range f["files"].([]M) {
			if x["file"] == file {
				in, _ = a.st.Inbound(iid)
			}
		}
	}
	v, err := a.st.Server(sid)
	if in == nil || err != nil || in.Server != sid {
		return
	}
	login, pass := vpnLogins(a.st.Users())[u.ID], vpnPass(u)
	label := render(s.ConfigName, s, u, v, in.Name)
	slug := strings.Trim(loginRe.ReplaceAllString(strings.ToLower(s.ServerName+"-"+v.Name), "-"), "-")
	ca, _ := readCert(s.VPNCA)
	switch ext {
	case ".conf":
		slot, junk := 0, strings.HasSuffix(file, "a.conf")
		fmt.Sscanf(file, "%d-%d-%d", &sid, &iid, &slot)
		slot = []int{0, 5, 6}[(slot+2)%3]
		if junk { // a key of its own, so that it can be used beside the first file
			slot = 7
		}
		// WireGuard names a tunnel after its file, and takes at most 15 letters for it.
		n := strings.Trim(loginRe.ReplaceAllString(strings.ToLower(cmp.Or(v.City, v.Name, v.Country)), "-"), "-")
		return cmp.Or(n[:min(len(n), 12)], "vpn") + ".conf", "application/octet-stream", wgFile(in, u, slot, v.Addr, junk), true
	case ".ovpn":
		proto := "udp"
		if in.Kind == "openvpn-tcp" {
			proto = "tcp-client"
		}
		body = []byte(fmt.Sprintf(`# %s
client
dev tun
proto %s
remote %s %d
resolv-retry infinite
nobind
persist-key
persist-tun
remote-cert-tls server
verify-x509-name %s name
data-ciphers AES-128-GCM:AES-256-GCM:CHACHA20-POLY1305
auth SHA256
auth-user-pass
auth-nocache
setenv CLIENT_CERT 0
verb 3
<ca>
%s</ca>
<tls-crypt>
%s</tls-crypt>
`, label, proto, v.Addr, in.Port, v.Addr, s.VPNCA, in.ServerKey))
		return slug + "-" + strings.TrimPrefix(in.Kind, "openvpn-") + ".ovpn", "application/x-openvpn-profile", body, true
	case ".mobileconfig":
		id := func(k string) string {
			h := sha256.Sum256([]byte(k + u.UUID + file))
			x := strings.ToUpper(hex.EncodeToString(h[:16]))
			return x[:8] + "-" + x[8:12] + "-" + x[12:16] + "-" + x[16:20] + "-" + x[20:]
		}
		body = []byte(`<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>PayloadDisplayName</key><string>` + xmlEsc(label) + `</string><key>PayloadIdentifier</key><string>ac.accountor.traverse.` + id("p") + `</string>
<key>PayloadType</key><string>Configuration</string><key>PayloadUUID</key><string>` + id("p") + `</string><key>PayloadVersion</key><integer>1</integer>
<key>PayloadContent</key><array>
<dict><key>PayloadType</key><string>com.apple.security.root</string><key>PayloadIdentifier</key><string>ac.accountor.traverse.ca.` + id("c") + `</string><key>PayloadUUID</key><string>` + id("c") + `</string><key>PayloadVersion</key><integer>1</integer><key>PayloadDisplayName</key><string>` + xmlEsc(s.ServerName) + ` VPN</string><key>PayloadContent</key><data>` + base64.StdEncoding.EncodeToString(ca.Raw) + `</data></dict>
` + appleVPN(id("v"), label, v.Addr, login, login, pass, ca.Subject.CommonName, "") + `
</array></dict></plist>
`)
		return slug + ".mobileconfig", profileType, body, true
	case ".sswan":
		b, _ := json.Marshal(M{"uuid": strings.ToLower(id2(u.UUID + file)), "name": label, "type": "ikev2-eap", "remote": M{"addr": v.Addr, "id": v.Addr, "cert": base64.StdEncoding.EncodeToString(ca.Raw)},
			"local": M{"eap_id": login}, "ike-proposal": "aes256-sha256-ecp256", "esp-proposal": "aes256gcm16-ecp256"})
		return slug + ".sswan", "application/vnd.strongswan.profile", b, true
	case ".ps1":
		body = []byte(strings.ReplaceAll(fmt.Sprintf(`# Sets up %[1]s in Windows' own VPN settings. Right-click this file, choose "Run with PowerShell".
if (-not ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  Start-Process powershell -Verb RunAs -ArgumentList "-ExecutionPolicy Bypass -File \"$PSCommandPath\""; exit }
$ca = [IO.Path]::GetTempFileName()
[IO.File]::WriteAllBytes($ca, [Convert]::FromBase64String("%[2]s"))
Import-Certificate -FilePath $ca -CertStoreLocation Cert:\LocalMachine\Root | Out-Null
Remove-VpnConnection -Name "%[1]s" -Force -ErrorAction SilentlyContinue
Add-VpnConnection -Name "%[1]s" -ServerAddress "%[3]s" -TunnelType Ikev2 -AuthenticationMethod Eap -EncryptionLevel Required -RememberCredential
Set-VpnConnectionIPsecConfiguration -ConnectionName "%[1]s" -AuthenticationTransformConstants GCMAES256 -CipherTransformConstants GCMAES256 -EncryptionMethod AES256 -IntegrityCheckMethod SHA256 -DHGroup ECP256 -PfsGroup ECP256 -Force
Write-Host ""
Write-Host "Done. Open Settings, Network, VPN, choose %[1]s and connect."
Write-Host "User name: %[4]s"
Write-Host "Password:  %[5]s"
Read-Host "Press Enter to close"
`, psEsc(label), base64.StdEncoding.EncodeToString(ca.Raw), v.Addr, login, pass), "\n", "\r\n"))
		return slug + ".ps1", "text/plain; charset=utf-8", body, true
	}
	return
}

const appleSA = `<dict><key>EncryptionAlgorithm</key><string>AES-256</string><key>IntegrityAlgorithm</key><string>SHA2-256</string><key>DiffieHellmanGroup</key><integer>19</integer><key>LifeTimeInMinutes</key><integer>1440</integer></dict>`

// appleVPN is one IKEv2 connection inside an Apple configuration profile.
func appleVPN(id, label, addr, login, own, pass, issuer, extra string) string {
	return `<dict><key>PayloadType</key><string>com.apple.vpn.managed</string><key>PayloadIdentifier</key><string>ac.accountor.traverse.vpn.` + id + `</string><key>PayloadUUID</key><string>` + id + `</string><key>PayloadVersion</key><integer>1</integer><key>PayloadDisplayName</key><string>` + xmlEsc(label) + `</string>
<key>UserDefinedName</key><string>` + xmlEsc(label) + `</string><key>VPNType</key><string>IKEv2</string>
<key>IKEv2</key><dict><key>RemoteAddress</key><string>` + addr + `</string><key>RemoteIdentifier</key><string>` + addr + `</string><key>LocalIdentifier</key><string>` + xmlEsc(own) + `</string>
<key>AuthenticationMethod</key><string>None</string><key>ExtendedAuthEnabled</key><integer>1</integer><key>AuthName</key><string>` + xmlEsc(login) + `</string><key>AuthPassword</key><string>` + pass + `</string>
<key>ServerCertificateIssuerCommonName</key><string>` + xmlEsc(issuer) + `</string><key>EnablePFS</key><integer>1</integer><key>DeadPeerDetectionRate</key><string>Medium</string>
<key>IKESecurityAssociationParameters</key>` + appleSA + `<key>ChildSecurityAssociationParameters</key>` + appleSA + extra + `</dict></dict>`
}

// iphoneFile is one profile with every IKEv2 location a user has. The iPhone's own VPN settings read it, so no
// app is needed. Its identifiers stay the same for a user, so adding it again updates it instead of making a second one.
const iphoneFile = "iphone.mobileconfig"

func (a *App) iphoneProfile(u *User) ([]byte, bool) { return a.appleProfile(u, "", "", "", 0) }

// appleProfile adds extra to every IKEv2 connection and more payloads after them. With dev, the name of a phone, it holds only
// the connection to one server, only.
func (a *App) appleProfile(u *User, extra, more, dev string, only int64) ([]byte, bool) {
	s := a.st.Settings()
	ca, err := readCert(s.VPNCA)
	if err != nil {
		return nil, false
	}
	login, pass := vpnLogins(a.st.Users())[u.ID], vpnPass(u)
	id := func(k string) string { return strings.ToUpper(id2("iphone" + k + u.UUID)) }
	var list strings.Builder
	seen := map[string]int{}
	for _, f := range a.vpnFiles(u) {
		if f["kind"] != "IKEv2" {
			continue
		}
		v, err := a.st.Server(f["server"].(int64))
		if err != nil || dev != "" && v.ID != only {
			continue
		}
		own := login
		if dev != "" {
			own = dev
		}
		place := v.City // no data usage here: a profile keeps the name it was installed with
		if place == "" {
			place = v.Name
		}
		label := strings.Join(strings.Fields(s.ServerName+" "+flagEmoji(v.Country)+" "+place), " ")
		if dev != "" { // the location is chosen in the app
			label = strings.Join(strings.Fields(s.ServerName), " ")
		}
		if seen[label]++; seen[label] > 1 {
			label += " " + strconv.Itoa(seen[label])
		}
		list.WriteString("\n" + appleVPN(id("v"+strconv.FormatInt(v.ID, 10)), label, v.Addr, login, own, pass, ca.Subject.CommonName, extra))
	}
	if list.Len() == 0 {
		return nil, false
	}
	name := xmlEsc(s.ServerName)
	return []byte(`<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>PayloadDisplayName</key><string>` + name + ` VPN</string><key>PayloadOrganization</key><string>` + name + `</string><key>PayloadDescription</key><string>Adds the ` + name + ` VPN locations to this device. Remove the profile to remove them.</string>
<key>PayloadIdentifier</key><string>ac.accountor.traverse.iphone.` + id("p") + `</string><key>PayloadType</key><string>Configuration</string><key>PayloadUUID</key><string>` + id("p") + `</string><key>PayloadVersion</key><integer>1</integer>
<key>PayloadContent</key><array>
<dict><key>PayloadType</key><string>com.apple.security.root</string><key>PayloadIdentifier</key><string>ac.accountor.traverse.iphone.ca.` + id("c") + `</string><key>PayloadUUID</key><string>` + id("c") + `</string><key>PayloadVersion</key><integer>1</integer><key>PayloadDisplayName</key><string>` + name + ` VPN</string><key>PayloadContent</key><data>` + base64.StdEncoding.EncodeToString(ca.Raw) + `</data></dict>` + list.String() + more + `
</array></dict></plist>
`), true
}

func id2(s string) string {
	h := sha256.Sum256([]byte(s))
	x := hex.EncodeToString(h[:16])
	return x[:8] + "-" + x[8:12] + "-4" + x[13:16] + "-a" + x[17:20] + "-" + x[20:]
}
func xmlEsc(s string) string {
	return strings.NewReplacer("&", "&amp;", "<", "&lt;", ">", "&gt;", `"`, "&quot;").Replace(s)
}
func psEsc(s string) string { return strings.NewReplacer(`"`, "", "`", "", "$", "").Replace(s) }

// nativeLinks describe IKEv2 and OpenVPN for the AcclineVPN apps, which set them up in the device's own VPN
// settings. Other apps never receive them.
func (a *App) nativeLinks(u *User, kind string) (out []string, at []int64) {
	s, base := a.st.Settings(), a.subURL(u)
	ca, err := readCert(s.VPNCA)
	if err != nil {
		return nil, nil
	}
	login, pass := vpnLogins(a.st.Users())[u.ID], vpnPass(u)
	own := login
	if kind != "" {
		own += "+" + kind
	}
	for _, f := range a.vpnFiles(u) {
		for _, x := range f["files"].([]M) {
			file := x["file"].(string)
			var sid, iid int64
			fmt.Sscanf(strings.TrimSuffix(file, filepath.Ext(file)), "%d-%d", &sid, &iid)
			in, err := a.st.Inbound(iid)
			if err != nil {
				continue
			}
			name := url.PathEscape(f["name"].(string))
			who := url.UserPassword(login, pass).String()
			if u.Apps[kind] != nil && a.knows(sid, u.Apps[kind].Since) {
				who = url.UserPassword(own, pass).String()
			}
			switch {
			case in.Kind == "ikev2" && filepath.Ext(file) == ".mobileconfig":
				q := url.Values{"ca": {base64.RawURLEncoding.EncodeToString(ca.Raw)}, "cn": {ca.Subject.CommonName}}
				if base != "" {
					q.Set("file", base+"/"+file)
				}
				out = append(out, "ikev2://"+who+"@"+f["addr"].(string)+"?"+q.Encode()+"#"+name)
				at = append(at, sid)
			case filepath.Ext(file) == ".ovpn":
				q := url.Values{"proto": {strings.TrimPrefix(in.Kind, "openvpn-")}}
				if base != "" {
					q.Set("file", base+"/"+file)
				}
				out = append(out, "openvpn://"+who+"@"+net.JoinHostPort(f["addr"].(string), strconv.Itoa(in.Port))+"?"+q.Encode()+"#"+name)
				at = append(at, sid)
			}
		}
	}
	return
}
