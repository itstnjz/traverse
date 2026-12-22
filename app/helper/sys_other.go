//go:build !darwin && !windows

package main

import (
	"net"
	"os"
	"os/exec"
	"os/signal"
	"syscall"
	"time"
)

// Only for tests; there is no Linux app.
var blackholes []bool

func quiet(*exec.Cmd)         {}
func terminate(p *os.Process) { p.Signal(syscall.SIGTERM) }
func onQuit(f func()) {
	c := make(chan os.Signal, 1)
	signal.Notify(c, syscall.SIGTERM)
	go func() { <-c; f() }()
}
func blackhole(on bool) error { blackholes = append(blackholes, on); return nil }
func setDNS(string, string)   {}
func restoreDNS(string)       {}
func outside() *net.Dialer    { return &net.Dialer{Timeout: 3 * time.Second} }
