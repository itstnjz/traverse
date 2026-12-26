package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func tree(t *testing.T, m map[string]string) string {
	d := t.TempDir()
	for k, v := range m {
		p := filepath.Join(d, k)
		os.MkdirAll(filepath.Dir(p), 0o755)
		if err := os.WriteFile(p, []byte(v), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	return d
}
func all(d string) string {
	var l []string
	filepath.Walk(d, func(p string, i os.FileInfo, _ error) error {
		if !i.IsDir() {
			b, _ := os.ReadFile(p)
			r, _ := filepath.Rel(d, p)
			l = append(l, filepath.ToSlash(r)+"="+string(b))
		}
		return nil
	})
	return strings.Join(l, " ")
}
func TestSwap(t *testing.T) {
	root := tree(t, map[string]string{"a.exe": "1", "r/app": "1", "keep": "k"})
	if err := swap(tree(t, map[string]string{"a.exe": "2", "r/app": "2", "r/new": "n"}), root); err != nil {
		t.Fatal(err)
	}
	if s := all(root); s != "a.exe=2 keep=k r/app=2 r/new=n" {
		t.Fatal(s)
	}
}
func TestNothing(t *testing.T) {
	if swap(t.TempDir(), t.TempDir()) == nil {
		t.Fatal("an empty update counted as one")
	}
}

// One file cannot be put in place: everything goes back.
func TestBack(t *testing.T) {
	patience = 300 * time.Millisecond
	root := tree(t, map[string]string{"a": "1", "b": "1", "z/x": "1"})
	from := tree(t, map[string]string{"a": "2", "b": "2", "c": "new", "z/x": "2"})
	os.Mkdir(filepath.Join(root, "z/x.old"), 0o755)
	os.WriteFile(filepath.Join(root, "z/x.old/held"), nil, 0o644) // a file cannot be moved onto a folder that is not empty
	if swap(from, root) == nil {
		t.Fatal("no error")
	}
	os.RemoveAll(filepath.Join(root, "z/x.old"))
	if s := all(root); s != "a=1 b=1 z/x=1" {
		t.Fatal(s)
	}
}
