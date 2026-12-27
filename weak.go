package main

import (
	"fmt"
	"strings"
	"sync"
)

// What Xray may use on this machine. Many servers that carry a lot of people are small, and there Xray's own defaults, made for
// large ones, fill the memory until the system ends the program and everyone is disconnected.

var memTotal = sync.OnceValue(func() int64 {
	for _, l := range strings.Split(read("/proc/meminfo"), "\n") {
		if f := strings.Fields(l); len(f) > 1 && f[0] == "MemTotal:" {
			return num(f[1]) << 10
		}
	}
	return 0
})

// bufferFor is how much Xray keeps for each connection, in KB; 0 leaves its default of 512. A download is as fast with less: what
// waits, waits in the kernel, which shares its memory between the connections by itself.
func bufferFor(mem int64) int {
	switch {
	case mem <= 0:
		return 0
	case mem < 1200<<20:
		return 32
	case mem < 2500<<20:
		return 64
	case mem < 5000<<20:
		return 128
	}
	return 0
}

// lean puts that into a configuration.
func lean(c M, mem int64) {
	kb := bufferFor(mem)
	p, _ := c["policy"].(M)
	l, _ := p["levels"].(M)
	for _, v := range l {
		if m, ok := v.(M); ok && kb > 0 && m["bufferSize"] == nil {
			m["bufferSize"] = kb
		}
	}
}

// memEnv tells a Go program to clean up harder when it nears this part of the machine's memory, instead of being ended by the system.
func memEnv(part float64) []string {
	if m := memTotal(); m > 0 {
		return []string{fmt.Sprintf("GOMEMLIMIT=%dMiB", int64(float64(m)*part)>>20)}
	}
	return nil
}
