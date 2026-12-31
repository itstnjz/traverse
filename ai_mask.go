package main

// What leaves this server for an AI service carries no user names, no IP addresses and no keys. A user is "u12", as in Xray's
// own log, and an address is "ip3". The answer is turned back before the administrator reads it.

import (
	"cmp"
	"encoding/json"
	"net"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"
	"unicode"
	"unicode/utf8"
)

type masker struct {
	mu    sync.Mutex
	users []maskName // longest first
	names map[string]string
	ips   []string
	ipNum map[string]int
	hide  []string // fixed secrets, such as the panel's path
}

type maskName struct{ name, as string }

func newMasker(users []*User, secrets ...string) *masker {
	m := &masker{names: map[string]string{}, ipNum: map[string]int{}}
	for _, u := range users {
		as := userKey(u.ID, "")
		m.names[as] = u.Name
		if utf8.RuneCountInString(u.Name) >= 2 {
			m.users = append(m.users, maskName{u.Name, as})
		}
		if utf8.RuneCountInString(u.Note) >= 4 {
			m.users = append(m.users, maskName{u.Note, "(note)"})
		}
	}
	slices.SortStableFunc(m.users, func(a, b maskName) int { return cmp.Compare(len(b.name), len(a.name)) })
	for _, s := range secrets {
		if len(s) >= 6 {
			m.hide = append(m.hide, s)
		}
	}
	return m
}

var (
	shareRe  = regexp.MustCompile(`(?i)\b(?:vless|vmess|trojan|ss|hysteria2|hy2|tuic|anytls|mierus?|wireguard|https?)://[^\s"']+|\b(?:acclinevpn|traverse)1-[A-Za-z0-9_\-]+|\btv_[0-9a-f]{20,}`)
	uuidRe   = regexp.MustCompile(`(?i)\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b`)
	botRe    = regexp.MustCompile(`\b\d{6,12}:[A-Za-z0-9_\-]{30,}`)
	longRe   = regexp.MustCompile(`[A-Za-z0-9+/_\-]{32,}={0,2}`)
	ipv4Re   = regexp.MustCompile(`\b(?:\d{1,3}\.){3}\d{1,3}\b`)
	ipv6Re   = regexp.MustCompile(`[0-9A-Fa-f]{0,4}(?::[0-9A-Fa-f]{0,4}){2,7}`)
	emailRe  = regexp.MustCompile(`[\p{L}\p{N}._+\-]+@[\p{L}\p{N}\-]+(?:\.[\p{L}\p{N}\-]+)+`)
	keptIPs  = []string{"0.0.0.0", "1.1.1.1", "1.0.0.1", "8.8.8.8", "8.8.4.4"}
	aliasRe  = regexp.MustCompile(`\bu(\d+)\b|\bip(\d+)\b`)
	secretKs = []string{"uuid", "token", "tunneltoken", "tgtoken", "arvankey", "basepath", "privatekey", "publickey", "shortid", "serverkey", "enc",
		"cert", "certkey", "password", "path", "extraoutbounds", "note", "phones", "key", "hash", "totp", "code", "fingerprint_secret", "supportid"}
)

func wordRune(r rune) bool { return unicode.IsLetter(r) || unicode.IsDigit(r) }

// replaceWord swaps a name only where it stands on its own, in any alphabet.
func replaceWord(s, old, repl string) string {
	var b strings.Builder
	for {
		i := strings.Index(s, old)
		if i < 0 {
			b.WriteString(s)
			return b.String()
		}
		before, _ := utf8.DecodeLastRuneInString(b.String() + s[:i])
		after, _ := utf8.DecodeRuneInString(s[i+len(old):])
		b.WriteString(s[:i])
		if wordRune(before) || wordRune(after) {
			b.WriteString(old)
		} else {
			b.WriteString(repl)
		}
		s = s[i+len(old):]
	}
}

func (m *masker) ip(s string) string {
	p := net.ParseIP(s)
	if p == nil || p.IsLoopback() || p.IsPrivate() || p.IsUnspecified() || p.IsLinkLocalUnicast() || slices.Contains(keptIPs, s) {
		return s
	}
	n := m.ipNum[s]
	if n == 0 {
		m.ips = append(m.ips, s)
		n = len(m.ips)
		m.ipNum[s] = n
	}
	return "ip" + strconv.Itoa(n)
}

func (m *masker) text(s string) string {
	m.mu.Lock()
	defer m.mu.Unlock()
	for _, h := range m.hide {
		s = strings.ReplaceAll(s, h, "(hidden)")
	}
	s = shareRe.ReplaceAllString(s, "(link)")
	s = botRe.ReplaceAllString(s, "(secret)")
	s = uuidRe.ReplaceAllString(s, "(id)")
	for _, n := range m.users {
		s = replaceWord(s, n.name, n.as)
	}
	s = emailRe.ReplaceAllString(s, "(email)")
	s = longRe.ReplaceAllStringFunc(s, func(x string) string {
		if strings.ContainsAny(x, "0123456789") && strings.IndexFunc(x, unicode.IsUpper) >= 0 || len(x) >= 40 {
			return "(secret)"
		}
		return x
	})
	s = ipv4Re.ReplaceAllStringFunc(s, m.ip)
	s = ipv6Re.ReplaceAllStringFunc(s, m.ip)
	return s
}

// json masks every string in a JSON answer of the panel, drops what is secret, and gives users their short names.
func (m *masker) json(b []byte) string {
	var v any
	if json.Unmarshal(b, &v) != nil {
		return m.text(string(b))
	}
	var walk func(any) any
	walk = func(v any) any {
		switch x := v.(type) {
		case map[string]any:
			_, isUser := x["ipLimit"]
			for k, c := range x {
				if slices.Contains(secretKs, strings.ToLower(k)) {
					delete(x, k)
				} else {
					x[k] = walk(c)
				}
			}
			if id, ok := x["id"].(float64); ok && isUser {
				x["name"] = userKey(int64(id), "")
			}
			return x
		case []any:
			for i := range x {
				x[i] = walk(x[i])
			}
			return x
		case string:
			return m.text(x)
		}
		return v
	}
	out, _ := json.Marshal(walk(v))
	return string(out)
}

// back puts names and addresses into what the model wrote.
func (m *masker) back(s string) string {
	m.mu.Lock()
	defer m.mu.Unlock()
	return aliasRe.ReplaceAllStringFunc(s, func(x string) string {
		if n, ok := strings.CutPrefix(x, "ip"); ok {
			if i, _ := strconv.Atoi(n); i >= 1 && i <= len(m.ips) {
				return m.ips[i-1]
			}
			return x
		}
		if name, ok := m.names[x]; ok {
			return name
		}
		return x
	})
}

// backValue is back for every string of a decoded request.
func (m *masker) backValue(v any) any {
	switch x := v.(type) {
	case map[string]any:
		for k, c := range x {
			x[k] = m.backValue(c)
		}
	case []any:
		for i := range x {
			x[i] = m.backValue(x[i])
		}
	case string:
		return m.back(x)
	}
	return v
}
