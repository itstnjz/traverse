package main

// Changes to the program itself. The model reads the code on GitHub and writes a change, which the administrator approves here
// and then merges there. Nothing on a running server changes until a new version is published.

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"path"
	"strconv"
	"strings"
	"time"
)

var githubAPI = "https://api.github.com" // a variable for the tests

type codeEdit struct {
	Path string `json:"path"`
	Old  string `json:"old"`
	New  string `json:"new"`
}
type codeFile struct {
	Path    string `json:"path"`
	Content string `json:"content"`
}
type codeChange struct {
	Title       string     `json:"title"`
	Description string     `json:"description"`
	Edits       []codeEdit `json:"edits,omitempty"`
	Files       []codeFile `json:"files,omitempty"` // whole new files
}

type github struct{ repo, token string }

func (g github) do(ctx context.Context, method, p string, q, res any) error {
	var body io.Reader
	if q != nil {
		b, err := json.Marshal(q)
		if err != nil {
			return err
		}
		body = bytes.NewReader(b)
	}
	r, err := http.NewRequestWithContext(ctx, method, githubAPI+"/repos/"+g.repo+p, body)
	if err != nil {
		return err
	}
	r.Header.Set("Authorization", "Bearer "+g.token)
	r.Header.Set("Accept", "application/vnd.github+json")
	a, err := (&http.Client{Timeout: 30 * time.Second}).Do(r)
	if err != nil {
		return errors.New("GitHub could not be reached")
	}
	defer a.Body.Close()
	b, _ := io.ReadAll(io.LimitReader(a.Body, 16<<20))
	if a.StatusCode >= 300 {
		var e struct{ Message string }
		json.Unmarshal(b, &e)
		return fmt.Errorf("GitHub answered %d: %s", a.StatusCode, e.Message)
	}
	if res == nil {
		return nil
	}
	return json.Unmarshal(b, res)
}

func (g github) branch(ctx context.Context) (string, error) {
	var r struct {
		Default string `json:"default_branch"`
	}
	err := g.do(ctx, "GET", "", nil, &r)
	return r.Default, err
}

// safePath refuses anything but a plain file of the project. Workflows are left alone: they run with the repository's secrets.
func safePath(p string) error {
	if p == "" || path.Clean(p) != p || strings.HasPrefix(p, "/") || strings.HasPrefix(p, "..") || strings.ContainsAny(p, "?#%\\") {
		return fmt.Errorf("%q is not a file of the project", p)
	}
	if l := strings.ToLower(p); l == ".github" || strings.HasPrefix(l, ".github/") {
		return errors.New("the build workflows cannot be changed from here")
	}
	return nil
}

func (g github) list(ctx context.Context) (string, error) {
	ref, err := g.branch(ctx)
	if err != nil {
		return "", err
	}
	var r struct {
		Tree []struct {
			Path, Type string
			Size       int
		}
	}
	if err := g.do(ctx, "GET", "/git/trees/"+url.PathEscape(ref)+"?recursive=1", nil, &r); err != nil {
		return "", err
	}
	var b strings.Builder
	for _, f := range r.Tree {
		if f.Type == "blob" && !strings.Contains(f.Path, "/dist/") && !strings.Contains(f.Path, "node_modules/") && !strings.HasSuffix(f.Path, ".png") {
			fmt.Fprintf(&b, "%s %d\n", f.Path, f.Size)
		}
	}
	return clip(b.String(), 30000), nil
}

func (g github) file(ctx context.Context, p, ref string) (string, error) {
	if err := safePath(p); err != nil {
		return "", err
	}
	var r struct{ Content string }
	if err := g.do(ctx, "GET", "/contents/"+p+"?ref="+url.QueryEscape(ref), nil, &r); err != nil {
		return "", err
	}
	b, err := base64.StdEncoding.DecodeString(strings.ReplaceAll(r.Content, "\n", ""))
	return string(b), err
}

// read gives part of a file with line numbers.
func (g github) read(ctx context.Context, p string, from int) (string, error) {
	ref, err := g.branch(ctx)
	if err != nil {
		return "", err
	}
	s, err := g.file(ctx, p, ref)
	if err != nil {
		return "", err
	}
	l := strings.Split(s, "\n")
	from = min(max(from, 1), len(l))
	var b strings.Builder
	n := from
	for ; n <= len(l) && b.Len() < 24000; n++ {
		b.WriteString(strconv.Itoa(n) + "\t" + clip(l[n-1], 600) + "\n")
	}
	if n <= len(l) {
		fmt.Fprintf(&b, "(%d lines in all; read on from line %d)\n", len(l), n)
	}
	return b.String(), nil
}

// result is what the files become. Every edit must match exactly one place.
func (g github) result(ctx context.Context, c codeChange, ref string) (map[string]string, error) {
	out := map[string]string{}
	for _, f := range c.Files {
		if err := safePath(f.Path); err != nil {
			return nil, err
		}
		out[f.Path] = f.Content
	}
	for _, e := range c.Edits {
		s, ok := out[e.Path]
		if !ok {
			var err error
			if s, err = g.file(ctx, e.Path, ref); err != nil {
				return nil, fmt.Errorf("%s: %w", e.Path, err)
			}
		}
		if n := strings.Count(s, e.Old); e.Old == "" || n != 1 {
			return nil, fmt.Errorf("%s: the text to replace must appear exactly once, it appears %d times", e.Path, n)
		}
		out[e.Path] = strings.Replace(s, e.Old, e.New, 1)
	}
	if len(out) == 0 {
		return nil, errors.New("the change has no files")
	}
	return out, nil
}

// pull puts the change on a branch of its own and opens a pull request.
func (g github) pull(ctx context.Context, c codeChange) (string, error) {
	base, err := g.branch(ctx)
	if err != nil {
		return "", err
	}
	var head struct {
		SHA    string
		Commit struct{ Tree struct{ SHA string } }
	}
	if err := g.do(ctx, "GET", "/commits/"+url.PathEscape(base), nil, &head); err != nil {
		return "", err
	}
	files, err := g.result(ctx, c, head.SHA)
	if err != nil {
		return "", err
	}
	tree := []M{}
	for p, s := range files {
		tree = append(tree, M{"path": p, "mode": "100644", "type": "blob", "content": s})
	}
	var made struct{ SHA string }
	if err := g.do(ctx, "POST", "/git/trees", M{"base_tree": head.Commit.Tree.SHA, "tree": tree}, &made); err != nil {
		return "", err
	}
	if err := g.do(ctx, "POST", "/git/commits", M{"message": c.Title, "tree": made.SHA, "parents": []string{head.SHA}}, &made); err != nil {
		return "", err
	}
	name := "assistant-" + time.Now().UTC().Format("20060102-150405")
	if err := g.do(ctx, "POST", "/git/refs", M{"ref": "refs/heads/" + name, "sha": made.SHA}, nil); err != nil {
		return "", err
	}
	var pr struct {
		URL string `json:"html_url"`
	}
	err = g.do(ctx, "POST", "/pulls", M{"title": c.Title, "head": name, "base": base, "body": c.Description + "\n\nWritten by the panel's assistant and approved by the administrator. Not tested."}, &pr)
	return pr.URL, err
}

func clip(s string, n int) string {
	if len(s) <= n {
		return s
	}
	for n > 0 && s[n]&0xc0 == 0x80 {
		n--
	}
	return s[:n] + "…"
}
