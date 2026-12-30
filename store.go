package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

// User is one person with access. One user can use many connections.
type User struct {
	ID         int64   `json:"id"`
	Name       string  `json:"name"`
	Note       string  `json:"note"`
	UUID       string  `json:"uuid"`
	Token      string  `json:"token"`
	Enabled    bool    `json:"enabled"`
	Quota      int64   `json:"quota"`      // bytes, 0 = unlimited
	Used       int64   `json:"used"`       // bytes in the current period
	Lifetime   int64   `json:"lifetime"`   // bytes ever
	ExpiresAt  int64   `json:"expiresAt"`  // unix, 0 = never
	StartDays  int64   `json:"startDays"`  // days that begin at first connection, 0 = off
	Reset      string  `json:"reset"`      // "", day, week, month
	ResetAt    int64   `json:"resetAt"`    // next reset
	IPLimit    int64   `json:"ipLimit"`    // devices at once, 0 = unlimited
	PauseUntil int64   `json:"pauseUntil"` // set when the device limit is exceeded
	Groups     []int64 `json:"groups"`     // subscription groups
	Inbounds   []int64 `json:"inbounds"`   // extra single connections; everything when both lists are empty
	CreatedAt  int64   `json:"createdAt"`
	LastSeen   int64   `json:"lastSeen"`
	Status     string  `json:"status"`
	Up         int64   `json:"up"` // current rate
	Down       int64   `json:"down"`

	Zone   int                `json:"zone,omitempty"` // minutes east of UTC, told by their app: their days begin at their own midnight
	Apps   map[string]*AppUse `json:"apps,omitempty"` // how they connect, see phone.go
	Phones []Phone            `json:"phones,omitempty"`
	app    string             // the kind of AcclineVPN app this copy stands for
	base   string             // and the identity it is made from
}

// StatusAt explains why a user can or cannot connect.
func (u *User) StatusAt(now int64) string {
	switch {
	case !u.Enabled:
		return "disabled"
	case u.ExpiresAt > 0 && now >= u.ExpiresAt:
		return "expired"
	case u.Quota > 0 && u.Used >= u.Quota:
		return "limited"
	case u.PauseUntil > now:
		return "paused"
	case u.StartDays > 0 && u.ExpiresAt == 0:
		return "waiting"
	}
	return "active"
}

func (u *User) CanConnect(now int64) bool {
	s := u.StatusAt(now)
	return s == "active" || s == "waiting"
}

// Group is a named set of connections, usually across several locations.
type Group struct {
	ID       int64   `json:"id"`
	Name     string  `json:"name"`
	Color    string  `json:"color"`
	Inbounds []int64 `json:"inbounds"`
}

// allowFunc reports whether a user may use a connection.
type allowFunc func(u *User, inbound int64) bool

func allower(groups []*Group) allowFunc {
	in := map[int64]map[int64]bool{}
	for _, g := range groups {
		in[g.ID] = map[int64]bool{}
		for _, i := range g.Inbounds {
			in[g.ID][i] = true
		}
	}
	return func(u *User, inbound int64) bool {
		if len(u.Groups) == 0 && len(u.Inbounds) == 0 {
			return true
		}
		for _, g := range u.Groups {
			if in[g][inbound] {
				return true
			}
		}
		return slices.Contains(u.Inbounds, inbound)
	}
}

// Server is a location. ID 0 is this server; the others run "traverse agent".
type Server struct {
	ID          int64  `json:"id"`
	Name        string `json:"name"`
	Country     string `json:"country"` // two letters
	City        string `json:"city,omitempty"`
	Addr        string `json:"addr"` // address users connect to
	Port        int    `json:"port"` // agent port
	Host        string `json:"host"` // agent address
	Fingerprint string `json:"fingerprint,omitempty"`
	Token       string `json:"token,omitempty"`
	Enabled     bool   `json:"enabled"`
	Bridge      bool   `json:"bridge"` // stands inside a filtered country and forwards everything to Exit
	Exit        int64  `json:"exit"`
	TunnelConf
	Seq      int64  `json:"seq"`
	LastHost string `json:"lastHost"`
	Onion    bool   `json:"onion,omitempty"` // runs Tor, for Onion over VPN
	App      string `json:"app,omitempty"`   // AcclineVPN version, as last heard
}

// TunnelConf is how one location reaches Cloudflare.
type TunnelConf struct {
	TunnelMode  string `json:"tunnelMode"` // off, quick, token
	TunnelToken string `json:"tunnelToken,omitempty"`
	TunnelHost  string `json:"tunnelHost"` // token mode
	TunnelProto string `json:"tunnelProto"`
	ArvanHost   string `json:"arvanHost,omitempty"` // a name at ArvanCloud that leads here as well
	ArvanKey    string `json:"arvanKey,omitempty"`
}

// Inbound is one way into the server ("connection" in the interface).
type Inbound struct {
	ID        int64  `json:"id"`
	Server    int64  `json:"server"`
	Name      string `json:"name"`
	Kind      string `json:"kind"`
	Enabled   bool   `json:"enabled"`
	Port      int    `json:"port"`   // public port, direct kinds only
	Path      string `json:"path"`   // tunnel kinds and reality-xhttp
	Target    string `json:"target"` // REALITY camouflage host
	Private   string `json:"privateKey,omitempty"`
	Public    string `json:"publicKey"`
	ShortID   string `json:"shortId"`
	ServerKey string `json:"serverKey,omitempty"` // Shadowsocks key, Hysteria2 obfuscation password or VLESS encryption private key
	Enc       string `json:"enc,omitempty"`       // VLESS encryption public key
	SNI       string `json:"sni,omitempty"`       // Hysteria2 certificate name
	Cert      string `json:"cert,omitempty"`
	CertKey   string `json:"certKey,omitempty"` // Shadowsocks 2022
	Up        int64  `json:"up"`
	Down      int64  `json:"down"`
	Online    int    `json:"online"`
	TCP       []int  `json:"tcp,omitempty"` // Flux: all public ports
	UDP       []int  `json:"udp,omitempty"`
	sub       string // which door of a Flux connection this copy stands for
}

type kindInfo struct {
	Proto, Net string
	Tunnel     bool
	Reality    bool
}

var kinds = map[string]kindInfo{
	"vless-ws":       {"vless", "ws", true, false},
	"vless-hu":       {"vless", "httpupgrade", true, false},
	"vless-xhttp":    {"vless", "xhttp", true, false},
	"vmess-ws":       {"vmess", "ws", true, false},
	"trojan-ws":      {"trojan", "ws", true, false},
	"reality":        {"vless", "raw", false, true},
	"reality-xhttp":  {"vless", "xhttp", false, true},
	"reality-enc":    {"vless", "xhttp", false, true},
	"hysteria2":      {"hysteria", "hysteria", false, false},
	"ss2022":         {"shadowsocks", "raw", false, false},
	"flux":           {"flux", "flux", false, true},
	"trojan-reality": {"trojan", "raw", false, true},
	"reality-grpc":   {"vless", "grpc", false, true},
	"openvpn-udp":    {"system", "raw", false, false},
	"openvpn-tcp":    {"system", "raw", false, false},
	"ikev2":          {"system", "raw", false, false},
	"ss":             {"shadowsocks", "raw", false, false},
	"ss-ws":          {"shadowsocks", "ws", true, false},
	"ss-reality":     {"shadowsocks", "raw", false, true},
	"vmess-tcp":      {"vmess", "raw", false, false},
	"wireguard":      {"wireguard", "raw", false, false},
	"proxy":          {"mixed", "raw", false, false},
	"tuic":           {"vless", "raw", false, false}, // these three as Xray sees them, behind the second program
	"anytls":         {"vless", "raw", false, false},
	"mieru":          {"vless", "raw", false, false},
}

// uses reports which transports the public port occupies, so TCP and UDP can share a number.
func (i *Inbound) uses() (tcp, udp bool) {
	udpOnly := i.Kind == "hysteria2" || i.Kind == "openvpn-udp" || i.Kind == "ikev2" || i.Kind == "wireguard" || i.Kind == "tuic"
	return !udpOnly, udpOnly || i.Kind == "ss2022" || i.Kind == "ss" || i.Kind == "ss-reality" || i.Kind == "flux"
}
func (i *Inbound) clash(o *Inbound) bool {
	t, u := i.ports()
	ot, ou := o.ports()
	has := func(l []int) func(int) bool { return func(p int) bool { return slices.Contains(l, p) } }
	return slices.ContainsFunc(t, has(ot)) || slices.ContainsFunc(u, has(ou))
}
func (i *Inbound) Info() kindInfo { return kinds[i.Kind] }
func (i *Inbound) Tag() string    { return "in-" + strconv.FormatInt(i.ID, 10) + i.sub }

// LocalPort is the loopback port used by connections behind the tunnel.
func (i *Inbound) LocalPort() int { return 31000 + int(i.ID%2000) }

// Settings is everything the admin can configure, stored in traverse.json.
type Settings struct {
	ServerName   string `json:"serverName"` // the service users see
	ConfigName   string `json:"configName"` // name of each entry in a user's app
	SubName      string `json:"subName"`    // name of the subscription
	LocationName string `json:"locationName"`
	Onion        bool   `json:"onion,omitempty"` // the main server runs Tor
	Country      string `json:"country"`
	City         string `json:"city"`
	ServerAddr   string `json:"serverAddr"`
	PanelPort    int    `json:"panelPort"`
	EdgePort     int    `json:"edgePort"`
	BasePath     string `json:"basePath"`
	TunnelConf
	CDNAddrs       []string        `json:"cdnAddrs"`
	VPNCA          string          `json:"vpnCA,omitempty"` // signs the IKEv2 and OpenVPN server certificates
	VPNCAKey       string          `json:"vpnCAKey,omitempty"`
	PushKey        string          `json:"pushKey,omitempty"` // signs notifications for iPhones
	PanelViaTunnel bool            `json:"panelViaTunnel"`
	DirectSub      bool            `json:"directSub"`
	SubHost        string          `json:"subHost"`   // fixed name for direct subscription links; "" = the tunnel, then ServerAddr
	FixedLink      bool            `json:"fixedLink"` // everyone gets the permanent link instead of the tunnel's address
	SubHours       int             `json:"subHours"`
	Fingerprint    string          `json:"fingerprint"` // browser the apps imitate
	BlockTorrent   bool            `json:"blockTorrent"`
	BlockAds       bool            `json:"blockAds"`
	BlockCountries []string        `json:"blockCountries"`
	DNS            []string        `json:"dns"`
	ExtraOutbounds json.RawMessage `json:"extraOutbounds"`
	ExtraRules     json.RawMessage `json:"extraRules"`
	TGToken        string          `json:"tgToken,omitempty"`
	TGChat         string          `json:"tgChat"`
	TGBackup       bool            `json:"tgBackup"`
	SetupDone      bool            `json:"setupDone"`
	SupportID      string          `json:"supportId,omitempty"` // signs in people whose link does not open, see support.go
	NoSupport      bool            `json:"noSupport"`
	Sites          string          `json:"sites"` // which sites take the traffic: "" for everyone together, users, off
	ExtOff         bool            `json:"extOff"`
	ExtChrome      string          `json:"extChrome"`  // the extension's page in the Chrome Web Store
	ExtEdge        string          `json:"extEdge"`    // in Microsoft's
	ExtFirefox     string          `json:"extFirefox"` // and in Mozilla's, from where the browser installs it at once
	ExtPort        int             `json:"extPort"`    // of the browser extensions' proxy, chosen by itself
}

func defaultSettings() Settings {
	return Settings{ServerName: "Accountor.ac", ConfigName: "{service} | {country} {flag} ({traffic})", SubName: "{service} ({traffic})", LocationName: "Main server", PanelPort: 8443, EdgePort: 30080, BasePath: randHex(6),
		TunnelConf: TunnelConf{TunnelMode: "off", TunnelProto: "auto"}, CDNAddrs: []string{}, SubHours: 6, Fingerprint: "firefox", BlockTorrent: true, BlockCountries: []string{},
		DNS: []string{"1.1.1.1", "8.8.8.8"}, ExtraOutbounds: json.RawMessage("[]"), ExtraRules: json.RawMessage("[]")}
}

type Event struct {
	At   int64  `json:"at"`
	Kind string `json:"kind"`
	Text string `json:"text"`
}
type APIToken struct {
	ID       int64  `json:"id"`
	Name     string `json:"name"`
	Hash     string `json:"hash,omitempty"`
	Created  int64  `json:"createdAt"`
	LastUsed int64  `json:"lastUsed"`
}

// Data is the complete state. It lives in memory and is written atomically to traverse.json.
type Data struct {
	Version  int                `json:"version"`
	NextID   int64              `json:"nextId"`
	Settings Settings           `json:"settings"`
	Admin    Admin              `json:"admin"`
	Users    []*User            `json:"users"`
	Inbounds []*Inbound         `json:"inbounds"`
	Groups   []*Group           `json:"groups"`
	Servers  []*Server          `json:"servers"`
	Retired  []*Retired         `json:"retired,omitempty"` // links that no longer work, see dead.go
	Sessions map[string]int64   `json:"sessions"`
	Tokens   []*APIToken        `json:"tokens"`
	Events   []Event            `json:"events"`
	Hours    map[int64]*traffic `json:"hours"` // all traffic per hour, 35 days
	Days     map[int64]*traffic `json:"days"`  // all traffic per day, 400 days
	// Bytes per user and per location for each of the last 35 days.
	UserDays   map[int64]map[int64]int64 `json:"userDays"`
	ServerDays map[int64]map[int64]int64 `json:"serverDays"`
}
type Admin struct {
	Name string `json:"name"`
	Hash string `json:"hash"`
	TOTP string `json:"totp"`
}

// Store guards Data. Readers get copies, so callers never share memory with it.
type Store struct {
	dir   string
	mu    sync.RWMutex
	d     Data
	dirty bool
	gen   uint64 // grows with every change that is not a counter
}

var errNotFound = errors.New("not found")

func (s *Store) file() string { return filepath.Join(s.dir, "traverse.json") }

func parseData(b []byte) (Data, error) {
	d := Data{Settings: defaultSettings()}
	if err := json.Unmarshal(b, &d); err != nil {
		return d, err
	}
	if d.Version != 1 {
		return d, fmt.Errorf("unsupported data version %d", d.Version)
	}
	d.init()
	return d, nil
}
func (d *Data) init() {
	if d.UserDays == nil {
		d.UserDays = map[int64]map[int64]int64{}
	}
	if d.ServerDays == nil {
		d.ServerDays = map[int64]map[int64]int64{}
	}
	if d.Settings.ServerName == "Kariz" { // the default name before 2.0
		d.Settings.ServerName = "Accountor.ac"
	}
	if d.Sessions == nil {
		d.Sessions = map[string]int64{}
	}
	if d.Hours == nil {
		d.Hours = map[int64]*traffic{}
	}
	if d.Days == nil {
		d.Days = map[int64]*traffic{}
	}
}

func openStore(dir string) (*Store, error) {
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return nil, err
	}
	s := &Store{dir: dir}
	b, err := os.ReadFile(s.file())
	if errors.Is(err, os.ErrNotExist) {
		s.d = Data{Version: 1, Settings: defaultSettings()}
		s.d.init()
		return s, s.save()
	}
	if err != nil {
		return nil, err
	}
	s.d, err = parseData(b)
	if err != nil {
		return nil, fmt.Errorf("%s is damaged (restore a file from the backups folder): %w", s.file(), err)
	}
	return s, nil
}

// save writes a new file, syncs it and renames it over the old one. Call with mu held (or before sharing).
func (s *Store) save() error {
	b, err := json.Marshal(&s.d)
	if err != nil {
		return err
	}
	tmp := s.file() + ".tmp"
	f, err := os.OpenFile(tmp, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o600)
	if err != nil {
		return err
	}
	if _, err = f.Write(b); err == nil {
		err = f.Sync()
	}
	if e := f.Close(); err == nil {
		err = e
	}
	if err != nil {
		return err
	}
	s.dirty = false
	return os.Rename(tmp, s.file())
}
func (s *Store) edit(f func(d *Data) error) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := f(&s.d); err != nil {
		return err
	}
	s.gen++
	return s.save()
}

// Flush saves counters that changed since the last write.
func (s *Store) Flush() error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if !s.dirty {
		return nil
	}
	return s.save()
}
func (s *Store) Snapshot() []byte {
	s.mu.RLock()
	defer s.mu.RUnlock()
	b, _ := json.Marshal(&s.d)
	return b
}

func (s *Store) Settings() Settings { s.mu.RLock(); defer s.mu.RUnlock(); return s.d.Settings }
func (s *Store) Admin() Admin       { s.mu.RLock(); defer s.mu.RUnlock(); return s.d.Admin }
func (s *Store) SaveSettings(n Settings) error {
	return s.edit(func(d *Data) error { d.Settings = n; return nil })
}
func (s *Store) Event(kind, text string) {
	s.edit(func(d *Data) error {
		d.Events = append(d.Events, Event{time.Now().Unix(), kind, text})
		if len(d.Events) > 1000 {
			d.Events = append([]Event(nil), d.Events[len(d.Events)-800:]...)
		}
		return nil
	})
}

func (u *User) copy() *User {
	c := *u
	c.Inbounds = append([]int64{}, u.Inbounds...)
	c.Groups = append([]int64{}, u.Groups...)
	c.Apps, c.Phones = u.copyUse()
	c.Status = c.StatusAt(time.Now().Unix())
	return &c
}
func (s *Store) Users() []*User {
	s.mu.RLock()
	defer s.mu.RUnlock()
	out := make([]*User, 0, len(s.d.Users))
	for _, u := range s.d.Users {
		out = append(out, u.copy())
	}
	sort.Slice(out, func(i, j int) bool { return out[i].ID > out[j].ID })
	return out
}
func (s *Store) User(id int64) (*User, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	for _, u := range s.d.Users {
		if u.ID == id {
			return u.copy(), nil
		}
	}
	return nil, errNotFound
}
func (s *Store) UserByToken(t string) (*User, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	for _, u := range s.d.Users {
		if t != "" && u.Token == t {
			return u.copy(), nil
		}
	}
	return nil, errNotFound
}

// AddUsers adds all users or none.
func (s *Store) AddUsers(l []*User) error {
	return s.edit(func(d *Data) error {
		names := map[string]bool{}
		for _, u := range d.Users {
			names[strings.ToLower(u.Name)] = true
		}
		for _, u := range l {
			k := strings.ToLower(u.Name)
			if names[k] {
				return fmt.Errorf("a user named %q already exists", u.Name)
			}
			names[k] = true
		}
		for _, u := range l {
			d.NextID++
			u.ID = d.NextID
			d.Users = append(d.Users, u.copy())
		}
		return nil
	})
}

// EditUser runs f on the live record, so counters updated meanwhile are not lost.
func (s *Store) EditUser(id int64, f func(u *User) error) error {
	return s.edit(func(d *Data) error {
		for _, u := range d.Users {
			if u.ID != id {
				continue
			}
			n := u.copy()
			if err := f(n); err != nil {
				return err
			}
			for _, o := range d.Users {
				if o.ID != id && strings.EqualFold(o.Name, n.Name) {
					return fmt.Errorf("a user named %q already exists", n.Name)
				}
			}
			if n.Token != u.Token {
				d.retire(u, "new")
			}
			*u = *n
			return nil
		}
		return errNotFound
	})
}
func (s *Store) DeleteUser(id int64) error {
	return s.edit(func(d *Data) error {
		for i, u := range d.Users {
			if u.ID == id {
				d.retire(u, "gone")
				d.Users = append(d.Users[:i:i], d.Users[i+1:]...)
				return nil
			}
		}
		return errNotFound
	})
}

func (s *Store) Inbounds() []*Inbound {
	s.mu.RLock()
	defer s.mu.RUnlock()
	out := make([]*Inbound, 0, len(s.d.Inbounds))
	for _, i := range s.d.Inbounds {
		c := *i
		out = append(out, &c)
	}
	return out
}
func (s *Store) Inbound(id int64) (*Inbound, error) {
	for _, i := range s.Inbounds() {
		if i.ID == id {
			return i, nil
		}
	}
	return nil, errNotFound
}
func (s *Store) PutInbound(i *Inbound) error {
	return s.edit(func(d *Data) error {
		c := *i
		c.Up, c.Down, c.Online = 0, 0, 0
		if c.ID != 0 {
			for n, o := range d.Inbounds {
				if o.ID == c.ID {
					d.Inbounds[n] = &c
					return nil
				}
			}
		} else {
			d.NextID++
			c.ID = d.NextID
			i.ID = c.ID
		}
		d.Inbounds = append(d.Inbounds, &c)
		sort.Slice(d.Inbounds, func(a, b int) bool { return d.Inbounds[a].ID < d.Inbounds[b].ID })
		return nil
	})
}

// prune drops references to connections and groups that no longer exist. A user whose whole selection
// disappeared is turned off, because two empty lists mean "everything".
func (d *Data) prune() {
	in, gr := map[int64]bool{}, map[int64]bool{}
	for _, i := range d.Inbounds {
		in[i.ID] = true
	}
	for _, g := range d.Groups {
		gr[g.ID] = true
		g.Inbounds = slices.DeleteFunc(slices.Clone(g.Inbounds), func(i int64) bool { return !in[i] })
	}
	for _, u := range d.Users {
		had := len(u.Inbounds)+len(u.Groups) > 0
		u.Inbounds = slices.DeleteFunc(slices.Clone(u.Inbounds), func(i int64) bool { return !in[i] })
		u.Groups = slices.DeleteFunc(slices.Clone(u.Groups), func(g int64) bool { return !gr[g] })
		if had && len(u.Inbounds)+len(u.Groups) == 0 {
			u.Enabled = false
		}
	}
}

func (s *Store) DeleteInbound(id int64) error {
	return s.edit(func(d *Data) error {
		d.Inbounds = slices.DeleteFunc(d.Inbounds, func(i *Inbound) bool { return i.ID == id })
		d.prune()
		return nil
	})
}

func (s *Store) Groups() []*Group {
	s.mu.RLock()
	defer s.mu.RUnlock()
	out := []*Group{}
	for _, g := range s.d.Groups {
		c := *g
		c.Inbounds = append([]int64{}, g.Inbounds...)
		out = append(out, &c)
	}
	return out
}

// Servers lists every location, starting with this server.
func (s *Store) Servers() []*Server {
	s.mu.RLock()
	defer s.mu.RUnlock()
	c := s.d.Settings
	out := []*Server{{Name: c.LocationName, Country: c.Country, City: c.City, Addr: c.ServerAddr, Host: c.ServerAddr, Port: c.PanelPort, Enabled: true, Onion: c.Onion, TunnelConf: c.TunnelConf}}
	for _, v := range s.d.Servers {
		n := *v
		out = append(out, &n)
	}
	return out
}
func (s *Store) Server(id int64) (*Server, error) {
	for _, v := range s.Servers() {
		if v.ID == id {
			return v, nil
		}
	}
	return nil, errNotFound
}
func (s *Store) EditServer(id int64, f func(v *Server) error) error {
	return s.edit(func(d *Data) error {
		for _, v := range d.Servers {
			if v.ID == id {
				n := *v
				if err := f(&n); err != nil {
					return err
				}
				*v = n
				return nil
			}
		}
		return errNotFound
	})
}
