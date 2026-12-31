package main

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"
)

func aiApp(t *testing.T) (*App, *User) {
	st, err := openStore(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	bin := t.TempDir() // a stand-in for Xray: it accepts every configuration and runs until it is stopped
	if err := os.WriteFile(filepath.Join(bin, "xray"), []byte("#!/bin/sh\ncase \"$*\" in *-test*) exit 0;; run*) exec sleep 60;; esac\n"), 0o700); err != nil {
		t.Fatal(err)
	}
	a := newApp(st, bin)
	t.Cleanup(a.xr.Stop)
	st.edit(func(d *Data) error {
		d.NextID++
		d.Users = append(d.Users, &User{ID: d.NextID, Name: "Sara Ahmadi", Note: "pays in cash", UUID: newUUID(), Token: randHex(16), Enabled: true})
		return nil
	})
	a.buildPanel()
	return a, st.Users()[0]
}

// fakeAI answers in turn with the given tool calls, then with a text, and keeps what it was sent.
type fakeAI struct {
	mu    sync.Mutex
	calls []M // {name, input}
	n     int
	sent  []string
}

func (f *fakeAI) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	b, _ := io.ReadAll(r.Body)
	f.mu.Lock()
	defer f.mu.Unlock()
	f.sent = append(f.sent, string(b))
	claude := r.URL.Path == "/v1/messages"
	if f.n < len(f.calls) {
		c := f.calls[f.n]
		f.n++
		if claude {
			reply(w, 200, M{"stop_reason": "tool_use", "content": []M{{"type": "tool_use", "id": "t1", "name": c["name"], "input": c["input"]}}})
			return
		}
		args, _ := json.Marshal(c["input"])
		reply(w, 200, M{"choices": []M{{"message": M{"role": "assistant", "content": nil, "tool_calls": []M{{"id": "t1", "type": "function", "function": M{"name": c["name"], "arguments": string(args)}}}}}}})
		return
	}
	if claude {
		reply(w, 200, M{"content": []M{{"type": "text", "text": "I looked at u1."}}})
		return
	}
	reply(w, 200, M{"choices": []M{{"message": M{"role": "assistant", "content": "I looked at u1."}}}})
}

func TestAssistantModesAndMasking(t *testing.T) {
	for _, provider := range []string{"claude", "openai"} {
		for _, mode := range []string{"ask", "safe", "auto"} {
			a, u := aiApp(t)
			f := &fakeAI{calls: []M{
				{"name": "read", "input": M{"path": "/users"}},
				{"name": "read", "input": M{"path": "/settings"}},
				{"name": "act", "input": M{"method": "PATCH", "path": "/users/1", "summary": "Turn u1 off", "reason": "asked", "body": M{"Action": "disable"}}},
				{"name": "act", "input": M{"method": "DELETE", "path": "/users/1", "summary": "Delete u1", "reason": "asked"}},
				{"name": "act", "input": M{"method": "POST", "path": "/password", "summary": "x", "reason": "x"}},
				{"name": "read", "input": M{"path": "/tokens"}},
			}}
			srv := httptest.NewServer(f)
			s := a.ai
			s.d.Conf = aiConf{Provider: provider, Key: "k", Model: "m", Base: srv.URL, Mode: mode}
			s.add(&aiEntry{From: "you", Text: "Turn off Sara Ahmadi"})
			s.run("Turn off Sara Ahmadi", false)
			srv.Close()

			all := strings.Join(f.sent, "\n")
			for _, secret := range []string{"Sara Ahmadi", "pays in cash", u.UUID, u.Token, a.st.Settings().BasePath} {
				if strings.Contains(all, secret) {
					t.Fatalf("%s %s: %q left the server:\n%s", provider, mode, secret, all)
				}
			}
			now, err := a.st.User(u.ID)
			if err != nil {
				t.Fatal(provider, mode, "the user was deleted without being asked")
			}
			if off := !now.Enabled; off != (mode == "auto") {
				t.Fatal(provider, mode, "enabled:", now.Enabled)
			}
			e := s.d.Entries[len(s.d.Entries)-1]
			if e.From != "ai" || e.Text != "I looked at Sara Ahmadi." {
				t.Fatal(provider, mode, e.From, e.Text)
			}
			if want := map[string]int{"ask": 2, "safe": 2, "auto": 1}[mode]; len(s.d.Pending) != want || len(e.Actions) != 2 {
				t.Fatal(provider, mode, "waiting:", len(s.d.Pending), "actions:", len(e.Actions))
			}
			if !strings.Contains(all, "not something the assistant may do") || !strings.Contains(all, "that cannot be read") {
				t.Fatal(provider, mode, "a forbidden request was not refused")
			}
			// The administrator presses Apply on the deletion, once.
			x := s.d.Pending[len(s.d.Pending)-1]
			press := func() (any, error) {
				r := httptest.NewRequest("POST", "/", strings.NewReader(`{"apply":true}`))
				r.SetPathValue("id", strconv.FormatInt(x.ID, 10))
				return s.answer(r)
			}
			if _, err := press(); err != nil {
				t.Fatal(err)
			}
			if _, err := a.st.User(u.ID); err == nil {
				t.Fatal("Apply did not delete")
			}
			if _, err := press(); err == nil {
				t.Fatal("it was done twice")
			}
		}
	}
}

func TestAssistantClassify(t *testing.T) {
	for _, c := range []struct {
		method, path string
		body         M
		level        int
	}{
		{"POST", "/servers/0/restart", nil, safeAct},
		{"POST", "/servers/2/renew", nil, changeAct},
		{"PATCH", "/settings", M{"blockAds": true}, changeAct},
		{"PATCH", "/settings", M{"BasePath": "abcdefgh"}, confirmAct},
		{"PATCH", "/settings", M{"TGChat": "1"}, confirmAct},
		{"PATCH", "/servers/0", M{"Enabled": false}, confirmAct},
		{"POST", "/users/bulk", M{"Action": "delete"}, confirmAct},
		{"DELETE", "/servers/3", nil, confirmAct},
		{"POST", "/servers", M{"code": "x"}, 0},
		{"PUT", "/ai", M{"mode": "auto"}, 0},
		{"POST", "/restore", nil, 0},
		{"POST", "/totp", nil, 0},
		{"POST", "/tokens", nil, 0},
		{"PUT", "/sites", nil, 0},
		{"POST", "/users/1/../../password", nil, 0},
		{"PATCH", "/settings", M{"ba\u017fepath": "x"}, 0},
	} {
		level, _, err := classify(c.method, c.path, c.body)
		if level != c.level || (err != nil) != (c.level == 0) {
			t.Error(c.method, c.path, c.body, level, err)
		}
	}
}

func TestMask(t *testing.T) {
	m := newMasker([]*User{{ID: 7, Name: "علی"}, {ID: 8, Name: "ali"}}, "s3cretpath")
	got := m.text("علی and ali (not alice) from 203.0.113.9 and 2001:db8::1 at 12:30:45, local 10.0.0.1 /s3cretpath/ vless://abc@host:443")
	want := "u7 and u8 (not alice) from ip1 and ip2 at 12:30:45, local 10.0.0.1 /(hidden)/ (link)"
	if got != want {
		t.Fatal(got)
	}
	if b := m.back("u7, u8, u9, ip1, ip2, ip9"); b != "علی, ali, u9, 203.0.113.9, 2001:db8::1, ip9" {
		t.Fatal(b)
	}
}

func TestAssistantCode(t *testing.T) {
	var made []string
	gh := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		p := strings.TrimPrefix(r.URL.Path, "/repos/o/n")
		if r.Method == "POST" {
			b, _ := io.ReadAll(r.Body)
			made = append(made, p+" "+string(b))
		}
		switch {
		case p == "":
			reply(w, 200, M{"default_branch": "main"})
		case p == "/commits/main":
			reply(w, 200, M{"sha": "c1", "commit": M{"tree": M{"sha": "t1"}}})
		case p == "/contents/a.go":
			reply(w, 200, M{"content": base64.StdEncoding.EncodeToString([]byte("one\ntwo\n"))})
		case p == "/pulls":
			reply(w, 201, M{"html_url": "https://github.com/o/n/pull/1"})
		default:
			reply(w, 201, M{"sha": "x"})
		}
	}))
	defer gh.Close()
	defer func(u string) { githubAPI = u }(githubAPI)
	githubAPI = gh.URL

	a, _ := aiApp(t)
	f := &fakeAI{calls: []M{
		{"name": "code_change", "input": M{"title": "t", "description": "d", "edits": []M{{"path": ".github/workflows/x.yml", "old": "a", "new": "b"}}}},
		{"name": "code_change", "input": M{"title": "t", "description": "d", "edits": []M{{"path": "a.go", "old": "two", "new": "three"}}}},
	}}
	srv := httptest.NewServer(f)
	defer srv.Close()
	a.ai.d.Conf = aiConf{Provider: "claude", Key: "k", Base: srv.URL, Mode: "auto", GHToken: "gt", GHRepo: "o/n"}
	a.ai.run("change it", false)
	if len(made) != 0 || len(a.ai.d.Pending) != 1 {
		t.Fatal("code must always wait", made, len(a.ai.d.Pending))
	}
	x := a.ai.d.Pending[0]
	a.ai.do(x)
	if x.Failed || x.Result != "https://github.com/o/n/pull/1" || !strings.Contains(strings.Join(made, "\n"), `"content":"one\nthree\n"`) {
		t.Fatal(x.Result, made)
	}
}

func TestAssistantSettings(t *testing.T) {
	a, _ := aiApp(t)
	put := func(b string) error {
		_, err := a.ai.configure(httptest.NewRequest("PUT", "/", strings.NewReader(b)))
		return err
	}
	if err := put(`{"provider":"claude","mode":"safe","key":"secret-key","watch":true}`); err != nil {
		t.Fatal(err)
	}
	b, _ := json.Marshal(a.ai.view())
	if strings.Contains(string(b), "secret-key") || !strings.Contains(string(b), `"hasKey":true`) {
		t.Fatal(string(b))
	}
	if strings.Contains(string(a.st.Snapshot()), "secret-key") {
		t.Fatal("the key is in the backup")
	}
	put(`{"provider":"openai","mode":"safe","model":"m"}`)
	if a.ai.conf().Key != "" {
		t.Fatal("a key must not follow to another service")
	}
	if put(`{"provider":"openai","mode":"safe","base":"http://example.com"}`) == nil {
		t.Fatal("an unencrypted address was accepted")
	}
}

func TestNewer(t *testing.T) {
	if !newer("2.36.0", "2.35.0") || !newer("2.100.0", "2.99.9") || newer("2.35.0", "2.35.0") || newer("2.9.0", "2.10.0") {
		t.Fatal("versions are compared wrongly")
	}
}

func TestAssistantCreditsHeld(t *testing.T) {
	defer func(d time.Duration) { aiWait = d }(aiWait)
	aiWait = time.Millisecond
	n := 0
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if n++; n == 1 {
			reply(w, 402, M{"error": M{"message": "This request would exceed your available credits given your current in-flight requests."}})
			return
		}
		reply(w, 200, M{"ok": true})
	}))
	defer srv.Close()
	var res M
	if err := postJSON(context.Background(), srv.URL, nil, M{}, &res); err != nil || n != 2 {
		t.Fatal(err, n)
	}
}

func TestAssistantReplyLimit(t *testing.T) {
	var got M
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		got = M{}
		json.NewDecoder(r.Body).Decode(&got)
		reply(w, 200, M{"choices": []M{{"message": M{"content": "ok"}}}})
	}))
	defer srv.Close()
	for base, limited := range map[string]bool{srv.URL + "/openrouter.ai/api/v1": true, srv.URL + "/v1": false} {
		newConvo(aiConf{Provider: "openai", Key: "k", Base: base}, "s", nil, nil, "hi").next(context.Background())
		if _, ok := got["max_tokens"]; ok != limited {
			t.Fatal(base, got)
		}
	}
}
