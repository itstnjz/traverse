package main

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"syscall"
	"time"
)

// Tunnel runs cloudflared. Under systemd it gets its own unit, so restarting or updating the
// panel does not restart it (a quick tunnel gets a new address every time it starts).
type Tunnel struct {
	bin, dir, unit string
	metrics        int
	onHost         func(old, new string)

	mu     sync.Mutex
	key    string
	child  *exec.Cmd
	smu    sync.RWMutex
	host   string
	ready  int
	errMsg string
}

type TunnelStatus struct {
	Mode  string `json:"mode"`
	Host  string `json:"host"`
	Ready int    `json:"ready"`
	Error string `json:"error"`
}

func hasSystemd() bool {
	_, err := os.Stat("/run/systemd/system")
	return err == nil && os.Geteuid() == 0
}

func (t *Tunnel) logPath() string { return filepath.Join(t.dir, "tunnel.log") }

func (t *Tunnel) args(s Settings) []string {
	a := []string{"tunnel", "--config", filepath.Join(t.dir, "cloudflared.yml"), "--no-autoupdate",
		"--metrics", fmt.Sprintf("127.0.0.1:%d", t.metrics), "--logfile", t.logPath()}
	if s.TunnelProto == "quic" || s.TunnelProto == "http2" {
		a = append(a, "--protocol", s.TunnelProto)
	}
	if s.TunnelMode == "token" {
		return append(a, "run", "--token-file", filepath.Join(t.dir, "tunnel.token"))
	}
	return append(a, "--url", fmt.Sprintf("http://127.0.0.1:%d", s.EdgePort))
}

// Apply starts, stops or replaces cloudflared to match the settings. force makes a quick tunnel take a new address.
func (t *Tunnel) Apply(s Settings, force bool) error {
	t.mu.Lock()
	defer t.mu.Unlock()
	key := sha(strings.Join(append(t.args(s), s.TunnelMode, s.TunnelToken), "\x00"))
	keyFile := filepath.Join(t.dir, "tunnel.key")
	if t.key == "" && hasSystemd() && exec.Command("systemctl", "is-active", "-q", t.unit).Run() == nil {
		b, _ := os.ReadFile(keyFile)
		t.key = string(b) // adopt the tunnel left running by the previous panel process
	}
	if t.key == key && !force {
		return nil
	}
	t.stop()
	t.set("", 0, "")
	if s.TunnelMode == "off" {
		t.key = key
		return nil
	}
	if s.TunnelMode == "token" {
		if err := os.WriteFile(filepath.Join(t.dir, "tunnel.token"), []byte(s.TunnelToken), 0o600); err != nil {
			return err
		}
	}
	// An own config file keeps any cloudflared setup elsewhere on the server out of the way.
	os.WriteFile(filepath.Join(t.dir, "cloudflared.yml"), []byte("no-autoupdate: true\n"), 0o600)
	os.Remove(t.logPath())
	if hasSystemd() {
		a := append([]string{"--unit=" + t.unit, "--collect", "--description=AcclineVPN Cloudflare tunnel",
			"-p", "Restart=always", "-p", "RestartSec=5", "-p", "StartLimitIntervalSec=0", t.bin}, t.args(s)...)
		if out, err := exec.Command("systemd-run", a...).CombinedOutput(); err != nil {
			return fmt.Errorf("could not start cloudflared: %s", strings.TrimSpace(string(out)))
		}
	} else {
		c := exec.Command(t.bin, t.args(s)...)
		c.SysProcAttr = &syscall.SysProcAttr{Pdeathsig: syscall.SIGTERM}
		if err := c.Start(); err != nil {
			return fmt.Errorf("could not start cloudflared: %w", err)
		}
		t.child = c
		go func() {
			err := c.Wait()
			time.Sleep(5 * time.Second)
			t.mu.Lock()
			same := t.child == c
			t.mu.Unlock()
			if same { // it stopped by itself
				t.mu.Lock()
				t.child = nil
				t.mu.Unlock()
				t.set("", 0, fmt.Sprint(err))
				t.Apply(s, true)
			}
		}()
	}
	t.key = key
	return os.WriteFile(keyFile, []byte(key), 0o600)
}

func (t *Tunnel) stop() {
	if hasSystemd() {
		exec.Command("systemctl", "stop", t.unit).Run()
		exec.Command("systemctl", "reset-failed", t.unit).Run()
	}
	if c := t.child; c != nil {
		t.child = nil
		c.Process.Signal(syscall.SIGTERM)
	}
}

func (t *Tunnel) set(host string, ready int, e string) {
	t.smu.Lock()
	old := t.host
	t.host, t.ready, t.errMsg = host, ready, e
	t.smu.Unlock()
	if host != "" && host != old && t.onHost != nil {
		t.onHost(old, host)
	}
}

func (t *Tunnel) Status(s Settings) TunnelStatus {
	t.smu.RLock()
	defer t.smu.RUnlock()
	st := TunnelStatus{s.TunnelMode, t.host, t.ready, t.errMsg}
	if s.TunnelMode == "token" {
		st.Host = s.TunnelHost
	}
	if s.TunnelMode == "off" {
		st = TunnelStatus{Mode: "off"}
	}
	return st
}

var hostRe = regexp.MustCompile(`https://([a-z0-9-]+\.trycloudflare\.com)`)

func (t *Tunnel) get(path string, v any) error {
	ctx, c := context.WithTimeout(context.Background(), 3*time.Second)
	defer c()
	r, _ := http.NewRequestWithContext(ctx, "GET", fmt.Sprintf("http://127.0.0.1:%d%s", t.metrics, path), nil)
	res, err := http.DefaultClient.Do(r)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	return json.NewDecoder(io.LimitReader(res.Body, 1<<16)).Decode(v)
}

// Poll reads the live address and connection count from cloudflared.
func (t *Tunnel) Poll(s Settings) {
	if s.TunnelMode == "off" {
		return
	}
	var q struct {
		Hostname string `json:"hostname"`
	}
	var rd struct {
		Ready int `json:"readyConnections"`
	}
	b, _ := os.ReadFile(t.logPath())
	if len(b) > 256<<10 {
		b = b[len(b)-256<<10:]
	}
	if err := t.get("/ready", &rd); err != nil {
		t.smu.RLock()
		h := t.host
		t.smu.RUnlock()
		msg := ""
		for _, l := range strings.Split(string(b), "\n") {
			if strings.Contains(l, `"error"`) || strings.Contains(l, " ERR ") {
				msg = l
			}
		}
		t.set(h, 0, msg)
		return
	}
	if s.TunnelMode == "quick" {
		t.get("/quicktunnel", &q)
		if q.Hostname == "" {
			for _, m := range hostRe.FindAllStringSubmatch(string(b), -1) {
				if m[1] != "api.trycloudflare.com" {
					q.Hostname = m[1]
				}
			}
		}
	}
	t.set(q.Hostname, rd.Ready, "")
}
