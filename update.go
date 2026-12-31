package main

// Updating and repairing servers from the panel, so that nobody needs SSH for it.
//
// The work is done by the same installer that "acclinevpn update" runs. It runs in a unit of its own, because a program that
// restarts its own service would otherwise end the script along with itself. The old program is kept, and put back if the new
// one does not stay up.

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"
)

const (
	installDir = "/opt/traverse"
	updateUnit = "acclinevpn-update"
)

var errNoInstaller = errors.New("this server was not set up with the installer, so it cannot update itself")

const updateScript = `#!/usr/bin/env bash
exec >"$(dirname "$0")/update.log" 2>&1
APP=` + installDir + `
cp -p "$APP/traverse" "$APP/traverse.prev"
echo "Update started $(date -u '+%F %T') UTC"
bash "$APP/install.sh" update </dev/null
code=$?
sleep 10
if ! systemctl is-active -q traverse; then
  cp -p "$APP/traverse.prev" "$APP/traverse.back" && mv -f "$APP/traverse.back" "$APP/traverse"; systemctl restart traverse
  echo "UPDATE FAILED: the new version did not start, so the old one is running again"
elif [ $code != 0 ]; then
  echo "UPDATE FAILED: the installer stopped with an error"
else
  echo "Update finished"
fi
`

func installed() bool {
	_, err := os.Stat(installDir + "/install.sh")
	return err == nil && hasSystemd()
}

func updateRunning() bool {
	return hasSystemd() && exec.Command("systemctl", "is-active", "-q", updateUnit).Run() == nil
}

var updateMu sync.Mutex

func startUpdate(dir string) error {
	updateMu.Lock()
	defer updateMu.Unlock()
	if !installed() {
		return errNoInstaller
	}
	if updateRunning() {
		return errors.New("an update is already running")
	}
	script := filepath.Join(dir, "update.sh")
	if err := os.WriteFile(script, []byte(updateScript), 0o700); err != nil {
		return err
	}
	out, err := exec.Command("systemd-run", "--collect", "--unit="+updateUnit, "/bin/bash", script).CombinedOutput()
	if err != nil {
		return fmt.Errorf("the update could not be started: %s", lastLine(string(out)))
	}
	return nil
}

var ansiRe = regexp.MustCompile("\x1b\\[[0-9;]*m")

// updateLog is the end of what the last update printed, without the progress bars.
func updateLog(dir string) []string {
	b, _ := os.ReadFile(filepath.Join(dir, "update.log"))
	out := []string{}
	for _, l := range strings.Split(ansiRe.ReplaceAllString(string(b), ""), "\n") {
		if i := strings.LastIndexByte(strings.TrimRight(l, "\r"), '\r'); i >= 0 {
			l = l[i+1:]
		}
		if l = strings.TrimSpace(l); l != "" && !strings.HasPrefix(l, "#") {
			out = append(out, l)
		}
	}
	return out[max(0, len(out)-30):]
}

/* ---------- repairs ---------- */

// repair does one of a few fixed jobs on this server. Nothing else can be asked of it.
func repair(what string) (string, error) {
	if !hasSystemd() {
		return "", errNoInstaller
	}
	switch what {
	case "restart-service": // a moment later, so that the answer still gets out
		out, err := exec.Command("systemd-run", "--collect", "--on-active=2", "--timer-property=AccuracySec=200ms", "systemctl", "restart", "traverse").CombinedOutput()
		if err != nil {
			return "", fmt.Errorf("it could not be restarted: %s", lastLine(string(out)))
		}
		return "The service restarts in two seconds", nil
	case "free-disk":
		exec.Command("journalctl", "--vacuum-size=100M").Run()
		exec.Command("apt-get", "clean").Run()
		return "Old system logs and downloaded packages were removed", nil
	}
	return "", errors.New("unknown repair")
}

// serviceLog is what the system says about AcclineVPN on this server.
func serviceLog() []string {
	if !hasSystemd() {
		return []string{}
	}
	b, _ := exec.Command("journalctl", "-u", "traverse", "-u", "traverse-tunnel", "-n", "80", "--no-pager", "-o", "short-iso").Output()
	return strings.Split(strings.TrimSpace(string(b)), "\n")
}

/* ---------- the panel ---------- */

type releaseInfo struct {
	mu      sync.Mutex
	version string
	at      time.Time
	err     string
}

var latest releaseInfo
var releaseRe = regexp.MustCompile(`^AcclineVPN (\d+\.\d+\.\d+)`)

// check asks GitHub which version is published. Its answer is kept for an hour.
func (i *releaseInfo) check(force bool) (string, string) {
	i.mu.Lock()
	defer i.mu.Unlock()
	if !force && time.Since(i.at) < time.Hour {
		return i.version, i.err
	}
	i.at = time.Now()
	v, err := publishedVersion()
	if err != nil {
		i.err = err.Error()
	} else {
		i.version, i.err = v, ""
	}
	return i.version, i.err
}

func publishedVersion() (string, error) {
	q, _ := http.NewRequest("GET", "https://api.github.com/repos/itstnjz/traverse/commits/release", nil)
	if t, _ := os.ReadFile(installDir + "/token"); len(t) > 0 {
		q.Header.Set("Authorization", "Bearer "+strings.TrimSpace(string(t)))
	}
	p, err := (&http.Client{Timeout: 15 * time.Second}).Do(q)
	if err != nil {
		return "", errors.New("GitHub could not be reached")
	}
	defer p.Body.Close()
	var r struct{ Commit struct{ Message string } }
	if p.StatusCode != 200 || json.NewDecoder(io.LimitReader(p.Body, 1<<20)).Decode(&r) != nil {
		return "", fmt.Errorf("GitHub answered with status %d", p.StatusCode)
	}
	m := releaseRe.FindStringSubmatch(r.Commit.Message)
	if m == nil {
		return "", errors.New("the published version could not be read")
	}
	return m[1], nil
}

func newer(a, b string) bool { // whether a is a later version than b
	x, y := strings.Split(a, "."), strings.Split(b, ".")
	for i := 0; i < len(x) && i < len(y); i++ {
		if num(x[i]) != num(y[i]) {
			return num(x[i]) > num(y[i])
		}
	}
	return len(x) > len(y)
}

func (a *App) updateView(force bool) M {
	l, e := latest.check(force)
	servers := []M{}
	for _, v := range a.st.Servers() {
		m := M{"id": v.ID, "name": v.Name, "country": strings.ToUpper(v.Country), "version": v.App, "online": true}
		if v.ID == 0 {
			m["version"] = version
		} else if r := a.remote(v.ID); r != nil {
			m["online"] = r.online()
		}
		s, _ := m["version"].(string)
		m["old"] = l != "" && s != "" && newer(l, s)
		servers = append(servers, m)
	}
	return M{"current": version, "latest": l, "error": e, "running": updateRunning(), "installed": installed(), "log": updateLog(a.st.dir), "servers": servers}
}

// askServer sends one request to a location.
func (a *App) askServer(id int64, path string, q, res any) error {
	v, err := a.st.Server(id)
	r := a.remote(id)
	if err != nil || r == nil {
		return errNotFound
	}
	err = r.post(v, path, q, res)
	if err != nil && strings.Contains(err.Error(), "status 404") {
		return bad("%s runs an older version. Update it once by hand with: acclinevpn update. After that it works from here.", v.Name)
	}
	if err != nil {
		return bad("%s: %v", v.Name, err)
	}
	return nil
}

func (a *App) updateServer(id int64) error {
	if id == 0 {
		if err := startUpdate(a.st.dir); err != nil {
			return bad("%v", err)
		}
		a.st.Event("update", "The panel server is being updated")
		return nil
	}
	v, err := a.st.Server(id)
	if err != nil {
		return err
	}
	var res M
	if err := a.askServer(id, "/agent/update", M{}, &res); err != nil {
		return err
	}
	a.st.Event("update", v.Name+" is being updated")
	return nil
}

func (a *App) repairServer(id int64, what string) (M, error) {
	if what != "restart-service" && what != "free-disk" {
		return nil, bad("unknown repair")
	}
	if id == 0 {
		s, err := repair(what)
		if err != nil {
			return nil, bad("%v", err)
		}
		return M{"done": s}, nil
	}
	var res M
	err := a.askServer(id, "/agent/repair", M{"what": what}, &res)
	return res, err
}

func (a *App) serverLogs(id int64) (M, error) {
	if id == 0 {
		return M{"xray": a.xr.log.all(), "service": serviceLog()}, nil
	}
	var res M
	err := a.askServer(id, "/agent/logs", M{}, &res)
	return res, err
}

// serveMaintenance answers the panel's requests for updates, repairs and logs on a location.
func (g *Agent) serveMaintenance(w http.ResponseWriter, r *http.Request) {
	switch r.URL.Path {
	case "/agent/update":
		if err := startUpdate(g.dir); err != nil {
			http.Error(w, err.Error(), 500)
			return
		}
		reply(w, 200, M{"ok": true})
	case "/agent/repair":
		var q struct{ What string }
		json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<10)).Decode(&q)
		s, err := repair(q.What)
		if err != nil {
			http.Error(w, err.Error(), 500)
			return
		}
		reply(w, 200, M{"done": s})
	case "/agent/logs":
		reply(w, 200, M{"xray": g.xr.log.all(), "service": serviceLog(), "update": updateLog(g.dir)})
	}
}
