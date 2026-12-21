package main

import (
	"os"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"
)

type sample struct {
	At  int64 `json:"at"`
	In  int64 `json:"in"`
	Out int64 `json:"out"`
}

// Sys samples the server's own load from /proc.
type Sys struct {
	mu       sync.RWMutex
	CPU      float64  `json:"cpu"`
	MemUsed  int64    `json:"memUsed"`
	MemTotal int64    `json:"memTotal"`
	DiskUsed int64    `json:"diskUsed"`
	DiskAll  int64    `json:"diskTotal"`
	Uptime   int64    `json:"uptime"`
	Load     string   `json:"load"`
	Net      []sample `json:"net"`

	idle, total, rx, tx int64
	last                time.Time
}

func num(s string) int64   { n, _ := strconv.ParseInt(s, 10, 64); return n }
func read(p string) string { b, _ := os.ReadFile(p); return string(b) }

func (s *Sys) sample() {
	now := time.Now()
	var idle, total, rx, tx, mt, ma int64
	for i, f := range strings.Fields(strings.SplitN(read("/proc/stat"), "\n", 2)[0]) {
		if i == 0 || i > 8 {
			continue
		}
		total += num(f)
		if i == 4 || i == 5 {
			idle += num(f)
		}
	}
	for _, l := range strings.Split(read("/proc/net/dev"), "\n") {
		n, v, ok := strings.Cut(strings.TrimSpace(l), ":")
		if f := strings.Fields(v); ok && len(f) > 8 && (strings.HasPrefix(n, "e") || strings.HasPrefix(n, "wl")) && !strings.Contains(n, "@") {
			rx += num(f[0])
			tx += num(f[8])
		}
	}
	for _, l := range strings.Split(read("/proc/meminfo"), "\n") {
		if f := strings.Fields(l); len(f) > 1 && f[0] == "MemTotal:" {
			mt = num(f[1]) << 10
		} else if len(f) > 1 && f[0] == "MemAvailable:" {
			ma = num(f[1]) << 10
		}
	}
	var fs syscall.Statfs_t
	syscall.Statfs("/", &fs)
	up, _, _ := strings.Cut(read("/proc/uptime"), ".")
	s.mu.Lock()
	defer s.mu.Unlock()
	if d := total - s.total; s.total > 0 && d > 0 {
		s.CPU = 100 * float64(d-(idle-s.idle)) / float64(d)
	}
	if e := now.Sub(s.last).Seconds(); !s.last.IsZero() && e > 0 && rx >= s.rx && tx >= s.tx {
		s.Net = append(s.Net, sample{now.Unix(), int64(float64(rx-s.rx) / e), int64(float64(tx-s.tx) / e)})
		if len(s.Net) > 90 {
			s.Net = append([]sample(nil), s.Net[len(s.Net)-90:]...)
		}
	}
	s.idle, s.total, s.rx, s.tx, s.last = idle, total, rx, tx, now
	s.MemTotal, s.MemUsed = mt, mt-ma
	s.DiskAll, s.DiskUsed = int64(fs.Blocks)*int64(fs.Bsize), int64(fs.Blocks-fs.Bfree)*int64(fs.Bsize)
	s.Uptime = num(up)
	if f := strings.Fields(read("/proc/loadavg")); len(f) > 2 {
		s.Load = strings.Join(f[:3], " ")
	}
}

func (s *Sys) view() M {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return M{"cpu": s.CPU, "memUsed": s.MemUsed, "memTotal": s.MemTotal, "diskUsed": s.DiskUsed, "diskTotal": s.DiskAll,
		"uptime": s.Uptime, "bbr": strings.TrimSpace(read("/proc/sys/net/ipv4/tcp_congestion_control")) == "bbr", "load": s.Load, "net": append([]sample{}, s.Net...)}
}
