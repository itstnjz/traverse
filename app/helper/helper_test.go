//go:build linux

package main

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"
)

// good is made by the app's own engine: "node test/config.mjs".
func good(t *testing.T) string {
	b, err := exec.Command("node", "../test/config.mjs").Output()
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

func TestCheck(t *testing.T) {
	g := good(t)
	if err := check(json.RawMessage(g)); err != nil {
		t.Fatal(err)
	}
	for what, bad := range map[string][2]string{
		"log file":    {`"access":"none"`, `"access":"/etc/x"`},
		"error log":   {`"access":"none"`, `"access":"none","error":"/etc/x"`},
		"section":     {`"stats":{}`, `"stats":{},"api":{}`},
		"environment": {`"stats":{}`, `"stats":{},"env":{"a":"b"}`},
		"rule":        {`"type":"field"`, `"type":"field","webhook":{"url":"x"}`},
		"key file":    {`"protocol":"vless"`, `"protocol":"vless","x":{"certificateFile":"/etc/shadow"}`},
		"list file":   {`regexp:\\.ir$`, `ext:/etc/shadow:x`},
		"public":      {`"listen":"127.0.0.1:`, `"listen":"0.0.0.0:`},
		"adapter":     {`"noKernelTun":true`, `"noKernelTun":false`},
		"kind":        {`"protocol":"mixed"`, `"protocol":"dokodemo-door"`},
	} {
		b := strings.Replace(g, bad[0], bad[1], 1)
		if b == g {
			t.Fatal("nothing changed: ", what)
		}
		if check(json.RawMessage(b)) == nil {
			t.Error("accepted: ", what)
		}
	}
}

func TestHelper(t *testing.T) {
	d := t.TempDir()
	os.WriteFile(filepath.Join(d, "xray"), []byte("#!/bin/sh\n[ -f \"$(dirname $0)/bad\" ] && { echo no such adapter; exit 1; }\nexec sleep 60\n"), 0o755)
	h := &helper{dir: d, token: []byte(strings.Repeat("k", 40)), seen: map[string]time.Time{}}
	s := httptest.NewServer(h)
	defer s.Close()
	call := func(cmd, body, key, origin string) (int, string) {
		r, _ := http.NewRequest("POST", s.URL+"/"+cmd, strings.NewReader(body))
		ts := fmt.Sprint(time.Now().UnixMilli())
		r.Host = address
		r.Header.Set("X-Time", ts)
		r.Header.Set("X-Mac", (&helper{token: []byte(key)}).sign(cmd, ts, body))
		if origin != "" {
			r.Header.Set("Origin", origin)
		}
		a, err := http.DefaultClient.Do(r)
		if err != nil {
			t.Fatal(err)
		}
		b, _ := io.ReadAll(a.Body)
		time.Sleep(2 * time.Millisecond)
		return a.StatusCode, string(b)
	}
	k := string(h.token)
	start := func(kill bool) string { return fmt.Sprintf(`{"config":%s,"kill":%v}`, good(t), kill) }
	if c, _ := call("stop", "", "wrong", ""); c != 403 {
		t.Fatal("wrong key", c)
	}
	if c, _ := call("stop", "", k, "https://evil.example"); c != 403 {
		t.Fatal("a web page", c)
	}
	if c, b := call("start", start(true), k, ""); c != 200 {
		t.Fatal(c, b)
	}
	if _, b := call("status", "", k, ""); !strings.Contains(b, `"running":true`) || !strings.Contains(b, `"blocked":true`) {
		t.Fatal(b)
	}
	call("start", start(true), k, "") // a new configuration never lifts the block
	if !slices.Equal(blackholes, []bool{true}) {
		t.Fatal(blackholes)
	}
	h.mu.Lock()
	h.cmd.Process.Kill()
	h.mu.Unlock()
	time.Sleep(200 * time.Millisecond)
	if _, b := call("status", "", k, ""); !strings.Contains(b, `"running":false`) || !strings.Contains(b, `"blocked":true`) {
		t.Fatal("after a crash", b)
	}
	call("stop", "", k, "")
	if !slices.Equal(blackholes, []bool{true, false}) {
		t.Fatal(blackholes)
	}
	os.WriteFile(filepath.Join(d, "bad"), nil, 0o600)
	if c, b := call("start", start(false), k, ""); c != 400 || !strings.Contains(b, "no such adapter") {
		t.Fatal(c, b)
	}
}
