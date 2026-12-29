// acclinevpn-apply puts a downloaded update of the Windows app in place. The app starts it, closes, and is opened again by it.
// It is a program with a window and not a script, because every tool that a script calls opens a terminal of its own. It runs
// from a copy outside the app's folder, so that it can be replaced too. When anything goes wrong, the old app comes back.
package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"time"
)

type job struct {
	Pid       int    `json:"pid"`       // the app that has to close first
	From      string `json:"from"`      // a folder with the changed files, or
	Installer string `json:"installer"` // the complete installer
	Root      string `json:"root"`
	Exe       string `json:"exe"`
	Version   string `json:"version"`
	Open      bool   `json:"open"` // open the app afterwards
	Persian   bool   `json:"persian"`
	Box       string `json:"box"` // where "busy", "open", "result.json" and the log are
}

type result struct {
	Version string `json:"version"`
	Whole   bool   `json:"whole"`
	OK      bool   `json:"ok"`
	Error   string `json:"error"`
}

var patience = 40 * time.Second // a virus scanner may hold a new file for a while

func again(f func() error) (err error) {
	for end := time.Now().Add(patience); ; time.Sleep(200 * time.Millisecond) {
		if err = f(); err == nil || errors.Is(err, fs.ErrNotExist) || time.Now().After(end) {
			return
		}
	}
}

func copyFile(from, to string) error {
	r, err := os.Open(from)
	if err != nil {
		return err
	}
	defer r.Close()
	w, err := os.Create(to)
	if err != nil {
		return err
	}
	if _, err = io.Copy(w, r); err == nil {
		err = w.Sync()
	}
	return errors.Join(err, w.Close())
}

// swap puts the files of one folder over those of another. First all of them are laid next to the old ones, then each takes
// its place. Until the last one is there, everything can go back.
func swap(from, root string) (err error) {
	var l []string
	if err = filepath.WalkDir(from, func(p string, d fs.DirEntry, e error) error {
		if e == nil && !d.IsDir() {
			r, _ := filepath.Rel(from, p)
			l = append(l, r)
		}
		return e
	}); err != nil {
		return
	}
	if len(l) == 0 {
		return errors.New("nothing to put in place")
	}
	moved, placed := make([]bool, len(l)), make([]bool, len(l)) // the old file away, the new one there
	defer func() {
		if err != nil {
			for i, r := range l {
				p := filepath.Join(root, r)
				if moved[i] {
					again(func() error { return os.Rename(p+".old", p) })
				} else if placed[i] {
					os.Remove(p)
				}
			}
		}
		for _, r := range l {
			os.Remove(filepath.Join(root, r) + ".new")
		}
		if err == nil {
			for _, r := range l { // a file that is still in use goes with the next update
				os.Remove(filepath.Join(root, r) + ".old")
			}
		}
	}()
	for _, r := range l {
		p := filepath.Join(root, r)
		if err = os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
			return
		}
		if err = again(func() error { return copyFile(filepath.Join(from, r), p+".new") }); err != nil {
			return
		}
		os.Remove(p + ".old")
	}
	for i, r := range l {
		p := filepath.Join(root, r)
		if _, e := os.Stat(p); e == nil {
			if err = again(func() error { return os.Rename(p, p+".old") }); err != nil {
				return
			}
			moved[i] = true
		}
		if err = again(func() error { return os.Rename(p+".new", p) }); err != nil {
			return
		}
		placed[i] = true
	}
	return
}

func (j job) path(n string) string { return filepath.Join(j.Box, n) }
func exists(p string) bool         { _, err := os.Stat(p); return err == nil }

func (j job) run(log io.Writer) (r result) {
	r = result{Version: j.Version, Whole: j.Installer != ""}
	var err error
	if j.Installer != "" {
		c := exec.Command(j.Installer, "/S", "--updated")
		c.Dir = filepath.Dir(j.Installer)
		err = c.Run()
		if err == nil && !exists(j.Exe) {
			err = errors.New("the installer left no app")
		}
	} else if err = swap(j.From, j.Root); err == nil {
		register(j.Root, j.Version)
	}
	r.OK = err == nil
	if err != nil {
		r.Error = err.Error()
	}
	fmt.Fprintln(log, "finished", r.OK, r.Error)
	return
}

func main() {
	if len(os.Args) == 2 && os.Args[1] == "-refresh" { // the app has changed the system's proxy setting
		refresh()
		return
	}
	if len(os.Args) < 2 {
		return
	}
	b, err := os.ReadFile(os.Args[1])
	var j job
	if err != nil || json.Unmarshal(b, &j) != nil || j.Box == "" || j.Root == "" || j.Exe == "" {
		return
	}
	log, _ := os.Create(j.path("log.txt"))
	defer log.Close()
	say := func(a ...any) { fmt.Fprintln(log, append([]any{time.Now().Format("15:04:05.0")}, a...)...) }
	os.Remove(j.path("open"))
	os.WriteFile(j.path("busy"), []byte(fmt.Sprint(os.Getpid())), 0o644) // an app that is opened now sees this and leaves its wish in "open"
	say("version", j.Version, "waiting for", j.Pid)
	over := make(chan struct{})
	go func() {
		defer close(over)
		closed(j.Pid, 60*time.Second)
		say("closed")
		r := j.run(log)
		b, _ := json.Marshal(r)
		os.WriteFile(j.path("result.json"), b, 0o644)
		if j.From != "" {
			os.RemoveAll(j.From)
		}
		want := j.Open || exists(j.path("open"))
		os.Remove(j.path("busy"))
		os.Remove(j.path("open"))
		if !exists(j.Exe) && j.Installer != "" { // the way out: the installer with its window
			say("no app, so the installer opens")
			start(j.Installer)
		} else if want {
			say("opening the app", start(j.Exe))
		}
		say("done")
		if want {
			time.Sleep(1500 * time.Millisecond) // the window stays until the app's own appears
		}
	}()
	window(j, func() bool { return j.Open || exists(j.path("open")) }, over)
	<-over
}

func start(exe string) error {
	c := exec.Command(exe)
	c.Dir = filepath.Dir(exe)
	if err := c.Start(); err != nil {
		return err
	}
	return c.Process.Release()
}
