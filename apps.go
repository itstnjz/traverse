package main

import (
	"archive/zip"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"sync"
	"syscall"
	"time"
)

// The AcclineVPN apps update themselves from this panel, through each user's own subscription link. The panel copies every
// release from GitHub first, so users need no access to GitHub. The apps check the release's signature themselves: this
// server only passes the files on and cannot change them.

var appSource = "https://raw.githubusercontent.com/itstnjz/traverse/apps/"

type appFile struct {
	Version string   `json:"version"`
	Name    string   `json:"name"`
	Size    int64    `json:"size"`
	SHA256  string   `json:"sha256"`
	Parts   []string `json:"parts"` // names on GitHub, which refuses large files in one piece
}
type appRelease struct {
	Version string             `json:"version"`
	Files   map[string]appFile `json:"files"`
}

type appStore struct {
	dir   string
	mu    sync.RWMutex
	busy  sync.Mutex
	raw   []byte // the signed list, exactly as published
	rel   *appRelease
	at    int64
	err   string
	fresh func(version string) // called when a newer release is ready for users

	fontMu sync.Mutex
	fontOf string // the release that fontB came from
	fontB  []byte
}

var appNameRe = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._-]{0,60}$`)
var shaRe = regexp.MustCompile(`^[0-9a-f]{64}$`)

func parseRelease(b []byte) (*appRelease, error) {
	var o struct {
		Data string `json:"data"`
		Sig  string `json:"sig"`
	}
	r := &appRelease{}
	if err := json.Unmarshal(b, &o); err != nil || o.Sig == "" || json.Unmarshal([]byte(o.Data), r) != nil || len(r.Files) == 0 || len(r.Files) > 12 {
		return nil, errors.New("the list of app files is damaged")
	}
	for _, f := range r.Files {
		if !appNameRe.MatchString(f.Name) || !shaRe.MatchString(f.SHA256) || f.Size < 1 || f.Size > 1<<30 || len(f.Parts) == 0 || len(f.Parts) > 20 {
			return nil, errors.New("the list of app files is damaged")
		}
		for _, p := range f.Parts {
			if !appNameRe.MatchString(p) {
				return nil, errors.New("the list of app files is damaged")
			}
		}
	}
	return r, nil
}

// font reads the Persian typeface out of the Android app, once for each release.
func (s *appStore) font() []byte {
	s.mu.RLock()
	r := s.rel
	s.mu.RUnlock()
	if r == nil {
		return nil
	}
	f, ok := r.Files["android"]
	if !ok || !s.have(f) {
		return nil
	}
	s.fontMu.Lock()
	defer s.fontMu.Unlock()
	if s.fontOf == f.SHA256 {
		return s.fontB
	}
	z, err := zip.OpenReader(s.path(f))
	if err != nil {
		return nil
	}
	defer z.Close()
	s.fontOf, s.fontB = f.SHA256, nil
	if x, err := z.Open("assets/public/kalameh-400.ttf"); err == nil {
		if b, err := io.ReadAll(io.LimitReader(x, 4<<20)); err == nil && len(b) > 0 {
			s.fontB = b
		}
		x.Close()
	}
	return s.fontB
}

func (s *appStore) path(f appFile) string { return filepath.Join(s.dir, f.SHA256[:16]+"-"+f.Name) }
func (s *appStore) have(f appFile) bool {
	i, err := os.Stat(s.path(f))
	return err == nil && i.Size() == f.Size
}

// load brings back the release that was being offered before a restart.
func (s *appStore) load() {
	if b, err := os.ReadFile(filepath.Join(s.dir, "latest.json")); err == nil {
		if r, err := parseRelease(b); err == nil {
			s.mu.Lock()
			s.raw, s.rel = b, r
			s.mu.Unlock()
		}
	}
}

func appGet(ctx context.Context, name string) (*http.Response, error) {
	q, err := http.NewRequestWithContext(ctx, "GET", appSource+name, nil)
	if err != nil {
		return nil, err
	}
	r, err := http.DefaultClient.Do(q)
	if err != nil {
		return nil, errors.New("GitHub did not answer")
	}
	if r.StatusCode != 200 {
		r.Body.Close()
		if r.StatusCode == 404 && name == "latest.json" {
			return nil, errors.New("no signed app release has been published yet")
		}
		return nil, fmt.Errorf("GitHub answered %d", r.StatusCode)
	}
	return r, nil
}

// check looks for a newer release and offers it once every file is here and complete.
func (s *appStore) check(ctx context.Context) error {
	s.busy.Lock()
	defer s.busy.Unlock()
	err := s.fetch(ctx)
	s.mu.Lock()
	s.at, s.err = time.Now().Unix(), ""
	if err != nil {
		s.err = err.Error()
	}
	s.mu.Unlock()
	return err
}

func (s *appStore) fetch(ctx context.Context) error {
	c, stop := context.WithTimeout(ctx, 30*time.Second)
	defer stop()
	r, err := appGet(c, "latest.json")
	if err != nil {
		return err
	}
	b, err := io.ReadAll(io.LimitReader(r.Body, 1<<20))
	r.Body.Close()
	if err != nil {
		return errors.New("GitHub did not answer")
	}
	rel, err := parseRelease(b)
	if err != nil {
		return err
	}
	if err := os.MkdirAll(s.dir, 0o700); err != nil {
		return err
	}
	need := int64(0)
	for _, f := range rel.Files {
		if !s.have(f) {
			need += f.Size
		}
	}
	var d syscall.Statfs_t
	if need > 0 && syscall.Statfs(s.dir, &d) == nil && int64(d.Bavail)*int64(d.Bsize) < need+500<<20 {
		return fmt.Errorf("the disk has too little free space for the app files (%d MB needed)", (need+500<<20)>>20)
	}
	keep := map[string]bool{"latest.json": true}
	for _, f := range rel.Files {
		if !s.have(f) {
			if err := s.download(ctx, f); err != nil {
				return err
			}
		}
		keep[filepath.Base(s.path(f))] = true
	}
	tmp := filepath.Join(s.dir, "latest.tmp")
	if err := os.WriteFile(tmp, b, 0o600); err != nil {
		return err
	}
	if err := os.Rename(tmp, filepath.Join(s.dir, "latest.json")); err != nil {
		return err
	}
	s.mu.Lock()
	news := s.rel == nil || s.rel.Version != rel.Version
	s.raw, s.rel = b, rel
	s.mu.Unlock()
	if news && s.fresh != nil {
		s.fresh(rel.Version)
	}
	l, _ := os.ReadDir(s.dir)
	for _, e := range l {
		if !keep[e.Name()] {
			os.Remove(filepath.Join(s.dir, e.Name()))
		}
	}
	return nil
}

func (s *appStore) download(ctx context.Context, f appFile) error {
	ctx, stop := context.WithTimeout(ctx, 30*time.Minute)
	defer stop()
	o, err := os.CreateTemp(s.dir, "get-*")
	if err != nil {
		return err
	}
	defer os.Remove(o.Name())
	defer o.Close()
	h, n := sha256.New(), int64(0)
	for _, p := range f.Parts {
		r, err := appGet(ctx, p)
		if err != nil {
			return err
		}
		k, err := io.Copy(io.MultiWriter(o, h), io.LimitReader(r.Body, f.Size-n+1))
		r.Body.Close()
		if n += k; err != nil {
			return errors.New("the download from GitHub was cut off")
		}
	}
	// GitHub may serve the old file for a few minutes after a release. The next check gets the new one.
	if n != f.Size || hex.EncodeToString(h.Sum(nil)) != f.SHA256 {
		return errors.New("a file from GitHub is not complete yet; this is tried again")
	}
	if err := o.Close(); err != nil {
		return err
	}
	return os.Rename(o.Name(), s.path(f))
}

func (s *appStore) serve(w http.ResponseWriter, r *http.Request, name string) {
	s.mu.RLock()
	raw, rel := s.raw, s.rel
	s.mu.RUnlock()
	if rel == nil {
		notFound(w)
		return
	}
	if name == "latest.json" {
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Cache-Control", "no-store")
		w.Write(raw)
		return
	}
	for _, f := range rel.Files {
		if f.Name != name {
			continue
		}
		o, err := os.Open(s.path(f))
		if err != nil {
			break
		}
		defer o.Close()
		w.Header().Set("Content-Type", "application/octet-stream")
		if filepath.Ext(name) == ".apk" {
			w.Header().Set("Content-Type", "application/vnd.android.package-archive")
		}
		w.Header().Set("Content-Disposition", `attachment; filename="`+name+`"`)
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Etag", `"`+f.SHA256[:32]+`"`)
		http.ServeContent(w, r, "", time.Time{}, o)
		return
	}
	notFound(w)
}

func (s *appStore) view() M {
	s.mu.RLock()
	defer s.mu.RUnlock()
	files := M{}
	if s.rel != nil {
		for k, f := range s.rel.Files {
			files[k] = M{"version": f.Version, "name": f.Name, "size": f.Size, "ready": s.have(f)}
		}
	}
	return M{"files": files, "at": s.at, "error": s.err}
}
