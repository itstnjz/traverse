package main

import (
	"bufio"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"
)

// Xray and the program for TUIC, AnyTLS and Mieru run beside this program, not under it, as systemd units of their own. So the
// panel can be updated or restarted while everyone stays connected: the next one finds them running and takes over. And when Xray
// itself has to start anew, for a new version or a change it cannot make while running, the new one opens the same ports next to
// the old one, which then takes nobody new and ends only after the connections it still has.

// detached says whether programs can run on their own here. Tests set TRAVERSE_APART to do without systemd.
// "off" starts them under this program, as stand-ins for them need it.
func detached() bool {
	e := os.Getenv("TRAVERSE_APART")
	return e != "off" && (e != "" || hasSystemd())
}

// proc is a program that runs by itself.
type proc struct {
	Unit  string `json:"unit"`
	Pid   int    `json:"pid"`
	Start string `json:"start"` // when it started, by the kernel's clock, so that a reused number is not mistaken for it
	Boot  string `json:"boot"`
	Bin   string `json:"bin"`  // checksum of the program file
	Conf  string `json:"conf"` // checksum of the configuration it has
	Slot  int    `json:"slot"`
	API   int    `json:"api"`
	Since int64  `json:"since"`
	Held  int64  `json:"held,omitempty"` // seconds it was in charge

	log  *os.File
	up   chan struct{} // closed when Xray says that it has started
	over bool
}

func fileExists(p string) bool { _, err := os.Stat(p); return err == nil }
func bootID() string           { return strings.TrimSpace(read("/proc/sys/kernel/random/boot_id")) }
func startOf(pid int) string {
	_, s, ok := strings.Cut(read(fmt.Sprintf("/proc/%d/stat", pid)), ") ")
	if f := strings.Fields(s); ok && len(f) > 19 && f[0] != "Z" && f[0] != "X" {
		return f[19]
	}
	return ""
}
func (p *proc) alive() bool {
	return p != nil && p.Pid > 1 && p.Start != "" && p.Boot == bootID() && startOf(p.Pid) == p.Start
}

var sums sync.Map

// sumFile is the checksum of a file, remembered for as long as the file stays the same.
func sumFile(p string) string {
	i, err := os.Stat(p)
	if err != nil {
		return ""
	}
	k := fmt.Sprint(p, i.Size(), i.ModTime().UnixNano())
	if v, ok := sums.Load(k); ok {
		return v.(string)
	}
	f, err := os.Open(p)
	if err != nil {
		return ""
	}
	defer f.Close()
	h := sha256.New()
	if _, err = io.Copy(h, f); err != nil {
		return ""
	}
	v := hex.EncodeToString(h.Sum(nil))
	sums.Store(k, v)
	return v
}

// openLog opens the pipe a program writes to. Both sides hold it open for reading and writing, so it never breaks while nobody
// listens; Xray then drops messages rather than wait.
func openLog(p string) (*os.File, error) {
	if i, err := os.Stat(p); err != nil || i.Mode()&os.ModeNamedPipe == 0 {
		os.Remove(p)
		if err := syscall.Mkfifo(p, 0o600); err != nil {
			return nil, err
		}
	}
	return os.OpenFile(p, os.O_RDWR|syscall.O_NONBLOCK, 0)
}

// launch starts a program on its own. Its output goes to the pipe at log.
func launch(unit, title, log string, env []string, bin string, args ...string) (*proc, error) {
	sh := append([]string{"/bin/sh", "-c", `l=$1; shift; exec "$@" 1<>"$l" 2>&1`, "sh", log, bin}, args...)
	p := &proc{Unit: unit, Boot: bootID(), Bin: sumFile(bin), Since: time.Now().Unix()}
	if hasSystemd() && os.Getenv("TRAVERSE_APART") == "" {
		exec.Command("systemctl", "stop", unit).Run()
		exec.Command("systemctl", "reset-failed", unit).Run()
		a := []string{"--unit=" + unit, "--collect", "--description=" + title, "-p", "Restart=always", "-p", "RestartSec=1", "-p", "StartLimitIntervalSec=0",
			"-p", "LimitNOFILE=1048576", "-p", "UMask=0077", "-p", "ProtectHome=true", "-p", "OOMScoreAdjust=-500", "-p", "TimeoutStopSec=5"}
		for _, e := range env {
			a = append(a, "--setenv="+e)
		}
		if o, err := exec.Command("systemd-run", append(append(a, "--"), sh...)...).CombinedOutput(); err != nil {
			return nil, fmt.Errorf("could not start %s: %s", title, lastLine(string(o)))
		}
		p.Pid = unitPid(unit)
	} else {
		c := exec.Command(sh[0], sh[1:]...)
		c.Env, c.SysProcAttr = append(os.Environ(), env...), &syscall.SysProcAttr{Setsid: true}
		if err := c.Start(); err != nil {
			return nil, err
		}
		go c.Wait()
		p.Pid = c.Process.Pid
	}
	if p.Start = startOf(p.Pid); p.Start == "" {
		return p, fmt.Errorf("%s ended at once", title)
	}
	return p, nil
}

func unitPid(unit string) int {
	o, _ := exec.Command("systemctl", "show", "-p", "MainPID", "--value", unit).Output()
	n, _ := strconv.Atoi(strings.TrimSpace(string(o)))
	return n
}

// again looks whether systemd has started the program anew by itself.
func (p *proc) again() bool {
	if !hasSystemd() || os.Getenv("TRAVERSE_APART") != "" {
		return false
	}
	if n := unitPid(p.Unit); n > 1 && n != p.Pid {
		p.Pid, p.Start, p.Since = n, startOf(n), time.Now().Unix()
		return p.alive()
	}
	return false
}

func (p *proc) end() {
	if p == nil {
		return
	}
	if hasSystemd() && os.Getenv("TRAVERSE_APART") == "" {
		exec.Command("systemctl", "stop", p.Unit).Run()
		exec.Command("systemctl", "reset-failed", p.Unit).Run()
	} else if p.alive() {
		syscall.Kill(p.Pid, syscall.SIGTERM)
	}
	for i := 0; p.alive() && i < 60; i++ {
		time.Sleep(100 * time.Millisecond)
	}
	if p.alive() {
		syscall.Kill(p.Pid, syscall.SIGKILL)
	}
	if p.log != nil {
		p.log.Close()
	}
}

func loadProc(file string) *proc {
	b, err := os.ReadFile(file)
	p := &proc{}
	if err != nil || json.Unmarshal(b, p) != nil || !p.alive() {
		return nil
	}
	return p
}
func (p *proc) save(file string) { b, _ := json.Marshal(p); os.WriteFile(file, b, 0o600) }

// ---- Xray ----

func (x *Xray) coreFile() string { return filepath.Join(x.dir, "core.json") }
func (x *Xray) oldFile(slot int) string {
	return filepath.Join(x.dir, fmt.Sprintf("core.old%d.json", slot))
}
func (x *Xray) pipe(slot int) string { return filepath.Join(x.dir, fmt.Sprintf("core-%d.log", slot)) }

// port is where the Xray that is in charge answers questions.
func (x *Xray) port() int {
	x.pmu.Lock()
	defer x.pmu.Unlock()
	if x.core != nil {
		return x.core.API
	}
	return x.apiPort
}

func (x *Xray) listen(p *proc) error {
	f, err := openLog(x.pipe(p.Slot))
	if err != nil {
		return err
	}
	p.log, p.up = f, make(chan struct{})
	go func() {
		once := sync.OnceFunc(func() { close(p.up) })
		sc := bufio.NewScanner(f)
		sc.Buffer(nil, 1<<20)
		for sc.Scan() {
			l := sc.Text()
			if strings.Contains(l, "core: Xray ") && strings.HasSuffix(l, " started") {
				once()
			}
			if !x.sites.line(l) {
				x.log.add(l)
			}
		}
		if errors.Is(sc.Err(), bufio.ErrTooLong) {
			io.Copy(io.Discard, f)
		}
	}()
	return nil
}

// adopt takes over the Xray that an earlier process of this program left running. It returns the configuration that it has, or nil
// when it has to be replaced, because the program on disk is a newer one or its configuration is not known for sure.
func (x *Xray) adopt() M {
	for i := range coreSlots {
		if o := loadProc(x.oldFile(i)); o != nil && x.listen(o) == nil { // one that was already on its way out
			x.retire(o, false)
		}
	}
	p := loadProc(x.coreFile())
	if p == nil || x.listen(p) != nil {
		return nil
	}
	x.setCore(p)
	go x.guard(p)
	path := filepath.Join(x.dir, "xray.json")
	b, err := os.ReadFile(path)
	if err != nil || p.Conf != sha(string(b)) || p.Bin != sumFile(x.bin) || !x.answers(p, 3*time.Second) {
		return nil
	}
	c, err := fromJSON(b)
	if err != nil {
		return nil
	}
	x.log.add(time.Now().Format("2006/01/02 15:04:05") + " [AcclineVPN] took over the running Xray")
	return c
}

func (x *Xray) setCore(p *proc) {
	x.pmu.Lock()
	x.core, x.running, x.started = p, p != nil, time.Time{}
	if p != nil {
		x.started = time.Unix(p.Since, 0)
	}
	x.pmu.Unlock()
}

// keepConf notes that the running Xray now has what is in xray.json.
func (x *Xray) keepConf() {
	x.pmu.Lock()
	p := x.core
	x.pmu.Unlock()
	if p == nil {
		return
	}
	b, _ := os.ReadFile(filepath.Join(x.dir, "xray.json"))
	p.Conf = sha(string(b))
	p.save(x.coreFile())
}

func (x *Xray) answers(p *proc, d time.Duration) bool {
	for end := time.Now().Add(d); time.Now().Before(end) && p.alive(); time.Sleep(60 * time.Millisecond) {
		if c, err := net.DialTimeout("tcp", fmt.Sprintf("127.0.0.1:%d", p.API), time.Second); err == nil {
			c.Close()
			return true
		}
	}
	return false
}

// begin starts an Xray in a slot of its own: unit, pipe, configuration file and door for questions.
func (x *Xray) begin(path string, slot int, beside bool) (*proc, error) {
	run := filepath.Join(x.dir, fmt.Sprintf("xray.run%d.json", slot))
	b, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	c, err := fromJSON(b)
	if err != nil {
		return nil, err
	}
	c = fitPorts(c, beside)
	if beside { // one that fails halfway would take people who reach its first doors down with it, so look before
		for _, p := range publicPorts(c) {
			if !bindable("0.0.0.0", strconv.Itoa(p.Port), p.UDP, true) {
				return nil, fmt.Errorf("port %d is already used by another program", p.Port)
			}
		}
	}
	lean(c, memTotal())
	port := x.apiPort + slot*3 // 30085, 30088, 30091 and 30094
	if a, ok := c["api"].(M); ok {
		a["listen"] = fmt.Sprintf("127.0.0.1:%d", port)
	}
	if err := writeJSON(run, c); err != nil {
		return nil, err
	}
	l, err := openLog(x.pipe(slot))
	if err != nil {
		return nil, err
	}
	defer l.Close()
	p, err := launch(fmt.Sprintf("%s%d", coreUnit, slot), "AcclineVPN Xray", x.pipe(slot), append(memEnv(.65), "XRAY_LOCATION_ASSET="+filepath.Dir(x.bin)), x.bin, "run", "-c", run)
	if p != nil {
		p.Slot, p.API, p.Conf = slot, port, sha(string(b))
		if e := x.listen(p); err == nil {
			err = e
		}
	}
	if err != nil {
		return p, err
	}
	// Xray opens its ports one after the other, ends if one fails, and says so when all are open.
	for end := time.Now().Add(40 * time.Second); ; {
		select {
		case <-p.up:
			if x.answers(p, 5*time.Second) {
				return p, nil
			}
			return p, errors.New("Xray does not answer")
		case <-time.After(100 * time.Millisecond):
		}
		if !p.alive() {
			return p, errors.New("Xray ended right after its start")
		}
		if time.Now().After(end) {
			return p, errors.New("Xray did not start in time")
		}
	}
}

var coreUnit = "traverse-core"

// coreSlots is how many Xrays there can be at once: the one in charge and others that still have connections.
const coreSlots = 4

// slot finds a free one. When there is none, the Xray that was in charge for the shortest time has to go: it has the fewest
// connections, as after a few changes one right after the other.
func (x *Xray) slot(old *proc) int {
	x.omu.Lock()
	for i, p := range x.leaving {
		if p.over || !p.alive() {
			delete(x.leaving, i)
		}
	}
	x.omu.Unlock()
	for i := range coreSlots {
		if x.leaving[i] == nil && !(old.alive() && old.Slot == i) {
			return i
		}
	}
	best, few := -1, int64(1)<<62
	for i, p := range x.leaving {
		if p.Held < few {
			best, few = i, p.Held
		}
	}
	x.finish(x.leaving[best])
	delete(x.leaving, best)
	return best
}

// roomForTwo says whether the memory is enough for a second Xray for a while.
func roomForTwo() bool {
	for _, l := range strings.Split(read("/proc/meminfo"), "\n") {
		if f := strings.Fields(l); len(f) > 1 && f[0] == "MemAvailable:" {
			return num(f[1])>>10 > 130
		}
	}
	return true
}

var errKept = errors.New("the new Xray could not start, so the one before goes on")

// handover brings a new Xray into service with as little interruption as possible. When it cannot start, the old one stays, and the
// answer is errKept. Only when that has happened several times for the same thing is the old one ended first.
func (x *Xray) handover(path string) error {
	x.pmu.Lock()
	old := x.core
	x.pmu.Unlock()
	if old.alive() && !roomForTwo() {
		for i, p := range x.leaving {
			x.finish(p)
			delete(x.leaving, i)
		}
	}
	if old.alive() && !roomForTwo() {
		x.setCore(nil)
		old.end()
	}
	if old.alive() {
		p, err := x.begin(path, x.slot(old), true)
		if err == nil {
			x.setCore(p)
			p.save(x.coreFile())
			go x.guard(p)
			x.retire(old, true)
			x.refused = 0
			return nil
		}
		x.log.add(time.Now().Format("2006/01/02 15:04:05") + " [AcclineVPN] the new Xray could not start beside the old one: " + err.Error())
		if p != nil {
			p.end()
		}
		if x.refused++; x.refused < 4 {
			return errKept
		}
		x.setCore(nil)
		old.end()
	}
	x.refused = 0
	if old != nil && old.log != nil {
		old.log.Close()
	}
	p, err := x.begin(path, x.slot(nil), len(x.leaving) > 0)
	if good := x.goodFile(); err != nil && old != nil && path != good && fileExists(good) { // rather what worked before
		x.log.add("[AcclineVPN] back to the last configuration that worked: " + err.Error())
		if p != nil {
			p.end()
		}
		if q, e := x.begin(good, x.slot(nil), len(x.leaving) > 0); e == nil {
			b, _ := os.ReadFile(good)
			os.WriteFile(path, b, 0o600)
			x.setCore(q)
			q.save(x.coreFile())
			go x.guard(q)
			return errKept
		} else if q != nil {
			q.end()
		}
		p, err = x.begin(path, x.slot(nil), len(x.leaving) > 0)
	}
	if p == nil {
		x.log.add("[AcclineVPN] " + err.Error())
		x.setCore(nil)
		time.AfterFunc(5*time.Second, func() { // the next look at things tries again
			x.mu.Lock()
			if x.core == nil && x.current != nil {
				x.handover(path)
			}
			x.mu.Unlock()
		})
		return nil
	}
	x.setCore(p)
	p.save(x.coreFile())
	go x.guard(p)
	return nil
}

func (x *Xray) goodFile() string { return filepath.Join(x.dir, "xray.good.json") }

// guard watches the Xray in charge and starts it again if it ends by itself.
func (x *Xray) guard(p *proc) {
	mine := func() bool { x.pmu.Lock(); defer x.pmu.Unlock(); return x.core == p }
	wait := time.Second
	for good := time.Now(); mine(); time.Sleep(time.Second) {
		if p.alive() {
			if time.Since(good) > time.Minute {
				wait = time.Second
			}
			continue
		}
		x.pmu.Lock()
		if x.core == p {
			x.running = false
		}
		x.pmu.Unlock()
		if !mine() {
			return
		}
		x.log.add(time.Now().Format("2006/01/02 15:04:05") + " [AcclineVPN] Xray stopped")
		x.pmu.Lock()
		tell := x.onCrash != nil && time.Since(x.told) > 5*time.Minute
		if tell {
			x.told = time.Now()
		}
		x.pmu.Unlock()
		if tell {
			go x.onCrash()
		}
		time.Sleep(wait + 500*time.Millisecond) // systemd starts it again by itself
		wait = min(2*wait, 30*time.Second)
		if good = time.Now(); p.alive() || p.again() {
			x.pmu.Lock()
			if x.core == p {
				x.running, x.started = true, time.Now()
			}
			x.pmu.Unlock()
			p.save(x.coreFile())
			continue
		}
		x.mu.Lock()
		if mine() {
			x.handover(filepath.Join(x.dir, "xray.json"))
		}
		x.mu.Unlock()
		return
	}
}

// stay is how long an Xray that is on its way out may keep its last connections.
func stay() time.Duration {
	if m := memTotal(); m > 0 && m < 1200<<20 {
		return 90 * time.Second
	}
	return 10 * time.Minute
}

// moveWaiting lets Linux (5.14 and later) hand connections that wait at a closing door to the other program on the same port,
// instead of refusing them.
func moveWaiting() {
	os.WriteFile("/proc/sys/net/ipv4/tcp_migrate_req", []byte("1\n"), 0o644)
}

// retire closes the doors of an Xray that was replaced, and ends it once its connections are over or its time is up.
func (x *Xray) retire(p *proc, first bool) {
	if x.leaving == nil {
		x.leaving = map[int]*proc{}
	}
	x.leaving[p.Slot] = p
	if first {
		moveWaiting()
		p.Held, p.Since = time.Now().Unix()-p.Since, time.Now().Unix()
		p.save(x.oldFile(p.Slot))
		b, _ := os.ReadFile(filepath.Join(x.dir, fmt.Sprintf("xray.run%d.json", p.Slot)))
		c, _ := fromJSON(b)
		l, _ := c["inbounds"].([]any)
		for _, v := range l {
			if m, ok := v.(M); ok {
				tag, _ := m["tag"].(string)
				if _, err := x.askAt(p.API, "xray.app.proxyman.command.HandlerService/RemoveInbound", pb(1, []byte(tag))); err != nil {
					x.log.add("[AcclineVPN] closing a door of the old Xray: " + err.Error())
				}
			}
		}
	}
	go func() {
		quiet := 0
		for end := time.Unix(p.Since, 0).Add(stay()); time.Now().Before(end) && p.alive() && quiet < 3; time.Sleep(5 * time.Second) {
			x.omu.Lock()
			if x.collect(p) {
				quiet = 0
			} else {
				quiet++
			}
			x.omu.Unlock()
		}
		x.finish(p)
	}()
}

// collect takes the counters of an Xray on its way out, and says whether anyone still uses it. The caller holds omu.
func (x *Xray) collect(p *proc) bool {
	us, is, err := x.countersAt(p.API)
	if err != nil {
		return false
	}
	busy := false
	for _, m := range []struct{ to, from map[string]*traffic }{{x.lateUsers(), us}, {x.lateIn(), is}} {
		for k, t := range m.from {
			if t.Up+t.Down == 0 {
				continue
			}
			busy = true
			if m.to[k] == nil {
				m.to[k] = &traffic{}
			}
			m.to[k].Up += t.Up
			m.to[k].Down += t.Down
		}
	}
	if !busy {
		if o, err := x.onlineAt(p.API); err == nil && len(o) > 0 {
			busy = true // open, though silent
		}
	}
	return busy
}
func (x *Xray) lateUsers() map[string]*traffic {
	if x.late[0] == nil {
		x.late[0] = map[string]*traffic{}
	}
	return x.late[0]
}
func (x *Xray) lateIn() map[string]*traffic {
	if x.late[1] == nil {
		x.late[1] = map[string]*traffic{}
	}
	return x.late[1]
}

// addLate adds what replaced programs still moved.
func (x *Xray) addLate(users, inb map[string]*traffic) {
	x.omu.Lock()
	defer x.omu.Unlock()
	for i, to := range []map[string]*traffic{users, inb} {
		for k, t := range x.late[i] {
			if to[k] == nil {
				to[k] = &traffic{}
			}
			to[k].Up += t.Up
			to[k].Down += t.Down
		}
		x.late[i] = nil
	}
}

func (x *Xray) finish(p *proc) {
	x.omu.Lock()
	defer x.omu.Unlock()
	if p.over {
		return
	}
	p.over = true
	if p.alive() {
		x.collect(p)
	}
	p.end()
	b, _ := os.ReadFile(x.oldFile(p.Slot))
	var o proc
	if json.Unmarshal(b, &o) == nil && o.Pid == p.Pid {
		os.Remove(x.oldFile(p.Slot))
	}
}
