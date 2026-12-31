// The Traverse helper carries the whole computer's traffic, which Windows and macOS allow only to an administrator.
// It is installed once, with one permission prompt, and runs in the background with nothing to do until the app asks.
//
// It answers only on 127.0.0.1, only to requests signed with a secret that the app made during installation, and it
// refuses any configuration that could read, write or serve files. So other programs cannot use it to gain rights.
package main

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"time"
)

var version = "dev"

const address = "127.0.0.1:47811"

type helper struct {
	dir   string // holds the helper, Xray, the token and nothing a normal user can change
	token []byte

	mu      sync.Mutex
	cmd     *exec.Cmd
	side    *exec.Cmd // for TUIC, AnyTLS and Mieru
	done    chan struct{}
	since   time.Time
	lastErr string
	out     *tail
	kill    bool // block everything outside the VPN until told to stop
	blocked bool
	gen     int  // counts starts and stops
	mending bool // between two runs of the same connection
	seen    map[string]time.Time
}

func (h *helper) sign(parts ...string) string {
	m := hmac.New(sha256.New, h.token)
	m.Write([]byte(strings.Join(parts, "\n")))
	return hex.EncodeToString(m.Sum(nil))
}

func (h *helper) allowed(cmd string, r *http.Request, body []byte) bool {
	ts := r.Header.Get("X-Time")
	n, err := strconv.ParseInt(ts, 10, 64)
	if err != nil || r.Header.Get("Origin") != "" || r.Host != address {
		return false
	}
	at, now, mac := time.UnixMilli(n), time.Now(), r.Header.Get("X-Mac")
	if at.Before(now.Add(-time.Minute)) || at.After(now.Add(time.Minute)) || !hmac.Equal([]byte(h.sign(cmd, ts, string(body))), []byte(mac)) {
		return false
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	for k, t := range h.seen {
		if now.Sub(t) > 3*time.Minute {
			delete(h.seen, k)
		}
	}
	if _, again := h.seen[mac]; again {
		return false
	}
	h.seen[mac] = now
	return true
}

func (h *helper) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	cmd := strings.TrimPrefix(r.URL.Path, "/")
	w.Header().Set("Content-Type", "application/json")
	if cmd == "hello" && r.Method == "GET" { // proves to the app that this is its own helper, before the app sends it anything
		n := r.URL.Query().Get("n")
		if len(n) < 16 || len(n) > 128 || r.Host != address {
			w.WriteHeader(400)
			return
		}
		json.NewEncoder(w).Encode(map[string]string{"mac": h.sign("hello", n, version), "version": version})
		return
	}
	body, err := io.ReadAll(io.LimitReader(r.Body, 4<<20))
	if err != nil || r.Method != "POST" || !h.allowed(cmd, r, body) {
		fmt.Fprintln(os.Stderr, "refused", r.Method, cmd, "body", len(body), "read:", err, "time", r.Header.Get("X-Time"), "host", r.Host)
		w.WriteHeader(403)
		return
	}
	var out any = map[string]bool{"ok": true}
	switch cmd {
	case "start":
		var q struct {
			Config json.RawMessage `json:"config"`
			Side   []sideServer    `json:"side"`
			Kill   bool            `json:"kill"`
			DNS    string          `json:"dns"`
		}
		if err = json.Unmarshal(body, &q); err == nil {
			err = h.start(q.Config, q.Side, q.Kill, q.DNS)
		}
	case "stop":
		h.stop()
	case "status":
		h.mu.Lock()
		out = map[string]any{"running": h.cmd != nil || h.mending, "blocked": h.blocked, "error": h.lastErr, "log": h.out.all(), "since": h.since.UnixMilli()}
		h.mu.Unlock()
	case "ping":
		var l []target
		if err = json.Unmarshal(body, &l); err == nil {
			out = pingAll(l)
		}
	default:
		w.WriteHeader(404)
		return
	}
	if err != nil {
		w.WriteHeader(400)
		out = map[string]string{"error": err.Error()}
	}
	json.NewEncoder(w).Encode(out)
}

// start replaces whatever runs. With the kill switch on, the block is in place before the old connection ends, so
// nothing slips out in between.
func (h *helper) start(raw json.RawMessage, side []sideServer, kill bool, dns string) error {
	if err := check(raw); err != nil {
		return err
	}
	if err := checkSide(side); err != nil {
		return err
	}
	if ip := net.ParseIP(dns); ip == nil || ip.IsLoopback() || ip.IsPrivate() {
		dns = "1.1.1.1"
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	h.kill = kill
	if kill {
		if err := h.block(); err != nil {
			return fmt.Errorf("the kill switch could not start: %w", err)
		}
	}
	h.end()
	if !kill {
		h.unblock()
	}
	conf := filepath.Join(h.dir, "run.json")
	if err := os.WriteFile(conf, direct(adapt(raw), side, upstream(h.dir, dns)), 0o600); err != nil {
		return err
	}
	sideErr := h.startSide(side) // the other servers of the same try go on without it
	h.gen++
	if err := h.launch(conf, dns, 3); err != nil {
		return err
	}
	if sideErr != nil && h.cmd != nil {
		h.lastErr = sideErr.Error()
	}
	return nil
}

// launch runs Xray. It is called, and returns, with h.mu held.
func (h *helper) launch(conf, dns string, tries int) error {
	name := "xray"
	if runtime.GOOS == "windows" {
		name = "xray.exe"
	}
	out := &tail{}
	c := exec.Command(filepath.Join(h.dir, name), "run", "-c", conf)
	c.Dir, c.Stdout, c.Stderr = h.dir, out, out
	c.Env = append(os.Environ(), "XRAY_LOCATION_ASSET="+h.dir)
	quiet(c)
	if err := c.Start(); err != nil {
		return err
	}
	done := make(chan struct{})
	h.cmd, h.done, h.since, h.lastErr, h.out = c, done, time.Now(), "", out
	go func() {
		c.Wait()
		close(done)
		h.mu.Lock()
		defer h.mu.Unlock()
		if h.cmd == c { // it ended by itself
			h.cmd, h.lastErr = nil, out.last()
			if !h.kill {
				restoreDNS(h.dir)
			}
		}
	}()
	h.mu.Unlock()
	select {
	case <-done:
		h.mu.Lock()
		return fmt.Errorf("%s", out.last())
	case <-time.After(700 * time.Millisecond):
		h.mu.Lock()
	}
	if h.cmd == c {
		setDNS(h.dir, dns)
		go h.mend(c, out, done, conf, dns, tries, h.gen)
	}
	return nil
}

// lostCard is what Xray says when its network adapter went away. Windows takes a moment to remove the adapter of the
// connection before, and sometimes removes the new one with it, which has the same name. Xray then goes on without
// carrying anything.
const lostCard = "no more are read"

// mend starts Xray once more when that happens.
func (h *helper) mend(c *exec.Cmd, out *tail, done chan struct{}, conf, dns string, tries, gen int) {
	for !strings.Contains(out.all(), lostCard) {
		select {
		case <-done:
			return
		case <-time.After(200 * time.Millisecond):
		}
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.cmd != c || h.gen != gen {
		return
	}
	h.cmd, h.mending = nil, true
	terminate(c.Process)
	h.mu.Unlock()
	select {
	case <-done:
	case <-time.After(3 * time.Second):
		c.Process.Kill()
		<-done
	}
	time.Sleep(1200 * time.Millisecond)
	h.mu.Lock()
	h.mending = false
	if h.gen != gen { // stopped, or started anew, in the meantime
		return
	}
	if tries == 0 {
		h.lastErr = "The VPN's network adapter disappeared"
		return
	}
	if err := h.launch(conf, dns, tries-1); err != nil {
		h.lastErr = err.Error()
	}
}

func (h *helper) end() {
	c, done := h.cmd, h.done
	h.cmd = nil
	h.endSide()
	if c == nil {
		return
	}
	terminate(c.Process)
	h.mu.Unlock()
	select {
	case <-done:
	case <-time.After(4 * time.Second):
		c.Process.Kill()
		<-done
	}
	h.mu.Lock()
}

func (h *helper) stop() {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.kill = false
	h.gen++
	h.end()
	h.unblock()
	restoreDNS(h.dir)
	os.Remove(filepath.Join(h.dir, "run.json"))
}

// startSide runs the small program that speaks what Xray does not, and waits until its doors are open.
func (h *helper) startSide(l []sideServer) error {
	h.endSide()
	if len(l) == 0 {
		return nil
	}
	conf := filepath.Join(h.dir, "side.json")
	b, _ := json.Marshal(l)
	if err := os.WriteFile(conf, b, 0o600); err != nil {
		return err
	}
	name := "acclinevpn-side"
	if runtime.GOOS == "windows" {
		name += ".exe"
	}
	said := &tail{}
	c := exec.Command(filepath.Join(h.dir, name), conf)
	c.Dir, c.Stderr = h.dir, said
	quiet(c)
	in, err := c.StdinPipe() // it ends when this closes, so it never outlives the helper
	if err != nil {
		return err
	}
	out, err := c.StdoutPipe()
	if err != nil {
		return err
	}
	if err := c.Start(); err != nil {
		return err
	}
	up := make(chan bool, 1)
	go func() {
		n, _ := out.Read(make([]byte, 16))
		up <- n > 0
	}()
	select {
	case ok := <-up:
		if !ok {
			c.Wait()
			return fmt.Errorf("%s", said.last())
		}
	case <-time.After(6 * time.Second):
		c.Process.Kill()
		c.Wait()
		return fmt.Errorf("the program for this protocol did not start")
	}
	h.side = c
	go func() {
		c.Wait()
		in.Close()
		h.mu.Lock()
		defer h.mu.Unlock()
		if h.side == c { // it ended by itself: without it the connection is dead
			h.side = nil
			if h.cmd != nil {
				h.cmd.Process.Kill()
			}
		}
	}()
	return nil
}

func (h *helper) endSide() {
	c := h.side
	h.side = nil
	if c != nil {
		c.Process.Kill()
	}
	os.Remove(filepath.Join(h.dir, "side.json"))
}

// The kill switch is a pair of routes that lead nowhere. The VPN's own routes are more specific, so they win while it
// is up. When it goes, everything except the local network has nowhere to go. Xray itself is tied to the network card.
func (h *helper) block() error {
	if h.blocked {
		return nil
	}
	os.WriteFile(filepath.Join(h.dir, "blocked"), nil, 0o600)
	h.blocked = true
	if err := blackhole(true); err != nil {
		blackhole(false)
		h.blocked = false
		return err
	}
	return nil
}
func (h *helper) unblock() {
	if h.blocked {
		blackhole(false)
		h.blocked = false
	}
	os.Remove(filepath.Join(h.dir, "blocked"))
}

type tail struct {
	mu sync.Mutex
	b  []byte
}

func (t *tail) Write(p []byte) (int, error) {
	t.mu.Lock()
	defer t.mu.Unlock()
	t.b = append(t.b, p...)
	if len(t.b) > 6000 {
		t.b = append([]byte(nil), t.b[len(t.b)-4000:]...)
	}
	return len(p), nil
}
func (t *tail) all() string {
	if t == nil {
		return ""
	}
	t.mu.Lock()
	defer t.mu.Unlock()
	return string(t.b)
}
func (t *tail) last() string {
	t.mu.Lock()
	defer t.mu.Unlock()
	l := bytes.Split(bytes.TrimSpace(t.b), []byte("\n"))
	if s := strings.TrimSpace(string(l[len(l)-1])); s != "" {
		return s
	}
	return "Xray stopped"
}

type target struct {
	Host  string `json:"host"`
	Port  int    `json:"port"`
	UDP   bool   `json:"udp"`
	Quick bool   `json:"quick"`
}

// pingAll times TCP connections outside the VPN, on the real network card.
func pingAll(l []target) []int {
	if len(l) > 500 {
		l = l[:500]
	}
	out, d, wg, slot := make([]int, len(l)), outside(), sync.WaitGroup{}, make(chan struct{}, 64)
	for n, t := range l {
		if t.UDP {
			continue
		}
		out[n] = -1
		wg.Add(1)
		go func() {
			defer wg.Done()
			slot <- struct{}{}
			defer func() { <-slot }()
			max := 2500 * time.Millisecond
			if t.Quick {
				max = 1400 * time.Millisecond
			}
			ctx, stop := context.WithTimeout(context.Background(), max)
			defer stop()
			at := time.Now()
			if c, err := d.DialContext(ctx, "tcp4", net.JoinHostPort(t.Host, strconv.Itoa(t.Port))); err == nil {
				c.Close()
				out[n] = int(time.Since(at).Milliseconds()) + 1
			}
		}()
	}
	wg.Wait()
	return out
}

func main() {
	if len(os.Args) > 1 && os.Args[1] == "version" {
		fmt.Println(version)
		return
	}
	self, _ := os.Executable()
	dir := filepath.Dir(self)
	token, err := os.ReadFile(filepath.Join(dir, "token"))
	token = bytes.TrimSpace(token)
	if err != nil || len(token) < 32 {
		fmt.Fprintln(os.Stderr, "no token")
		os.Exit(1)
	}
	h := &helper{dir: dir, token: token, seen: map[string]time.Time{}}
	// After a crash or a power cut the computer must not stay blocked or on the wrong name servers.
	if _, err := os.Stat(filepath.Join(dir, "blocked")); err == nil {
		h.blocked = true
	}
	h.unblock()
	restoreDNS(dir)
	os.Remove(filepath.Join(dir, "run.json"))
	var l net.Listener
	for i := 0; i < 20; i++ {
		if l, err = net.Listen("tcp4", address); err == nil {
			break
		}
		time.Sleep(500 * time.Millisecond)
	}
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	onQuit(func() { h.stop(); os.Exit(0) })
	(&http.Server{Handler: h, ReadTimeout: 10 * time.Second}).Serve(l)
}
