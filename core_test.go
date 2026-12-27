package main

import (
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"syscall"
	"testing"
	"time"
)

// gone is what the end of a process does to its hold on the programs.
func gone(x *Xray) {
	x.Leave()
	p := x.core
	x.setCore(nil)
	p.log.Close()
	x.omu.Lock()
	for _, o := range x.leaving {
		o.log.Close()
		o.over = true
	}
	x.omu.Unlock()
}

// TestStay: connections live through a restart of this program and through a new Xray. With TRAVERSE_REAL and TRAVERSE_SITE.
func TestStay(t *testing.T) {
	bin, at := os.Getenv("TRAVERSE_REAL"), os.Getenv("TRAVERSE_SITE")
	if bin == "" || at == "" {
		t.Skip("TRAVERSE_REAL is not set")
	}
	t.Setenv("TRAVERSE_APART", "1")
	dir := t.TempDir()
	mk := func() *Xray { return &Xray{bin: filepath.Join(bin, "xray"), dir: dir, apiPort: 30985} }
	web := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/slow" { // a download that goes on and on
			for i := 0; ; i++ {
				if _, err := w.Write(make([]byte, 1000)); err != nil {
					return
				}
				w.(http.Flusher).Flush()
				time.Sleep(20 * time.Millisecond)
			}
		}
		io.WriteString(w, "hello")
	}))
	conf := func(more ...M) M {
		return M{"log": M{"loglevel": "warning", "access": "none"}, "api": M{"tag": "api", "listen": "127.0.0.1:30985", "services": []string{"HandlerService", "StatsService"}}, "stats": M{},
			"policy": M{"levels": M{"0": M{"statsUserUplink": true, "statsUserDownlink": true, "statsUserOnline": true}}},
			"inbounds": append([]M{{"tag": "in-1", "listen": "0.0.0.0", "port": 20111, "protocol": "vless", "settings": M{"decryption": "none", "clients": []M{{"id": "bbe44117-15ee-4d33-a6ff-31efc106ba0e", "email": "u7"}}}},
				{"tag": "in-2", "listen": "0.0.0.0", "port": "20112,20113", "protocol": "vless", "settings": M{"decryption": "none", "clients": []M{{"id": "bbe44117-15ee-4d33-a6ff-31efc106ba0e", "email": "u7"}}}}}, more...),
			"outbounds": []M{{"protocol": "freedom", "settings": M{"finalRules": []M{{"action": "allow"}}}}}}
	}
	x := mk()
	if err := x.Apply(conf()); err != nil {
		t.Fatal(err, x.log.all())
	}
	var last *Xray = x
	defer func() { last.Stop() }()
	first := x.core.Pid
	if !x.core.alive() {
		t.Fatal("not running", x.log.all())
	}
	// A client of its own, attached to this test.
	cf := filepath.Join(t.TempDir(), "c.json")
	writeJSON(cf, M{"log": M{"loglevel": "warning", "access": "none"}, "inbounds": []M{{"listen": "127.0.0.1", "port": 20190, "protocol": "socks", "settings": M{}}},
		"outbounds": []M{{"protocol": "vless", "settings": M{"vnext": []M{{"address": "127.0.0.1", "port": 20111, "users": []M{{"id": "bbe44117-15ee-4d33-a6ff-31efc106ba0e", "encryption": "none"}}}}}}}})
	c := exec.Command(x.bin, "run", "-c", cf)
	c.Stdout, c.Stderr = os.Stdout, os.Stdout
	if err := c.Start(); err != nil {
		t.Fatal(err)
	}
	defer c.Process.Kill()
	time.Sleep(1500 * time.Millisecond)
	h := func() *http.Client {
		return &http.Client{Timeout: 0, Transport: &http.Transport{DisableKeepAlives: true, Proxy: http.ProxyURL(&url.URL{Scheme: "socks5", Host: "127.0.0.1:20190"})}}
	}
	r, err := h().Get(web.URL + "/slow")
	if err != nil {
		t.Fatal(err, x.log.all())
	}
	var moved atomic.Int64
	var broke atomic.Bool
	go func() {
		b := make([]byte, 4096)
		for {
			n, err := r.Body.Read(b)
			moved.Add(int64(n))
			if err != nil {
				broke.Store(true)
				return
			}
		}
	}()
	// People who connect all the time.
	var fine, failed atomic.Int64
	stop := make(chan bool)
	halt := sync.OnceFunc(func() { close(stop) })
	defer halt()
	go func() {
		for {
			select {
			case <-stop:
				return
			default:
			}
			q := h()
			q.Timeout = 5 * time.Second
			if r, err := q.Get(web.URL + "/"); err != nil {
				failed.Add(1)
				t.Log("failed:", err)
			} else {
				b, _ := io.ReadAll(r.Body)
				r.Body.Close()
				if string(b) == "hello" {
					fine.Add(1)
				} else {
					failed.Add(1)
				}
			}
			time.Sleep(3 * time.Millisecond)
		}
	}()
	check := func(what string) {
		t.Helper()
		was, n := moved.Load(), fine.Load()
		time.Sleep(1200 * time.Millisecond)
		if broke.Load() || moved.Load() <= was {
			t.Fatal(what, ": the download broke")
		}
		if failed.Load() > 0 || fine.Load() <= n {
			t.Fatal(what, ": new connections failed: ", failed.Load())
		}
	}
	check("before")

	// The panel is updated: a new process with the same settings.
	gone(x)
	x = mk()
	last = x
	if err := x.Apply(conf()); err != nil {
		t.Fatal(err)
	}
	if x.core == nil || x.core.Pid != first {
		t.Fatal("it was not taken over", x.log.all())
	}
	check("a new panel")
	us, _, err := x.Stats()
	if err != nil || us["u7"] == nil || us["u7"].Up == 0 {
		t.Fatal("traffic", us, err)
	}

	// A change that needs a new Xray.
	if err := x.Apply(conf(M{"tag": "in-9", "listen": "0.0.0.0", "port": 20119, "protocol": "socks", "settings": M{}})); err != nil {
		t.Fatal(err)
	}
	if x.core.Pid == first || !x.core.alive() || !x.leaving[0].alive() || x.leaving[0].Pid != first {
		t.Fatal("no handover", x.log.all())
	}
	if k, err := net.Dial("tcp", "127.0.0.1:20119"); err != nil {
		t.Fatal(err)
	} else {
		k.Close()
	}
	b, _ := os.ReadFile(filepath.Join(dir, "xray.run1.json"))
	if !strings.Contains(string(b), `"20112,20113"`) {
		t.Fatal("a port was given up", string(b))
	}
	check("a new Xray")

	// Again, and the panel restarts while the old one still has connections.
	second := x.core.Pid
	gone(x)
	x = mk()
	last = x
	if err := x.Apply(conf(M{"tag": "in-9", "listen": "0.0.0.0", "port": 20119, "protocol": "socks", "settings": M{}})); err != nil || x.core.Pid != second || x.leaving[0] == nil || x.leaving[0].Pid != first {
		t.Fatal("taking over both", err, x.log.all())
	}
	check("a new panel with two")

	// Several changes one after the other: the one with the download on it stays, others make room.
	for i := range 5 {
		if err := x.Apply(conf(M{"tag": "in-9", "listen": "0.0.0.0", "port": 20120 + i, "protocol": "socks", "settings": M{}})); err != nil {
			t.Fatal(err)
		}
	}
	if x.leaving[0] == nil || x.leaving[0].Pid != first || !x.core.alive() {
		t.Fatal("the busy one was ended", x.log.all())
	}
	check("five new ones")
	second = x.core.Pid

	// It crashes.
	r.Body.Close()
	broke.Store(false)
	told := make(chan bool, 9)
	x.onCrash = func() { told <- true }
	halt()
	time.Sleep(300 * time.Millisecond)
	syscall.Kill(second, syscall.SIGKILL)
	for i := 0; ; i++ {
		time.Sleep(200 * time.Millisecond)
		if on, _ := x.Running(); on && i > 5 {
			break
		}
		if i > 60 {
			t.Fatal("it did not come back", x.log.all())
		}
	}
	if len(told) != 1 {
		t.Error("told", len(told))
	}
	q := h()
	q.Timeout = 5 * time.Second
	if _, err := q.Get(web.URL + "/"); err != nil {
		t.Fatal("after a crash:", err, x.log.all())
	}
	fmt.Println("connections made meanwhile:", fine.Load(), "failed:", failed.Load())
}
