package main

import (
	"encoding/binary"
	"fmt"
	"net"
	"os"
	"os/exec"
	"strconv"
	"strings"
	"syscall"
	"time"
)

func quiet(c *exec.Cmd) {
	c.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x08000000}
}
func terminate(p *os.Process) { p.Kill() } // the adapter, its routes and its filters go with the process
func onQuit(func())           {}
func ps(script string) (string, error) {
	c := exec.Command("powershell.exe", "-NoProfile", "-NonInteractive", "-Command", script)
	quiet(c)
	b, err := c.CombinedOutput()
	return strings.TrimSpace(string(b)), err
}

func blackhole(on bool) error {
	const each = `$e=0;foreach($p in '0.0.0.0/1','128.0.0.0/1','::/1','8000::/1'){$h=if($p -like '*:*'){'::'}else{'0.0.0.0'};`
	if !on {
		_, err := ps(each + `Remove-NetRoute -DestinationPrefix $p -InterfaceIndex 1 -NextHop $h -Confirm:$false -ErrorAction SilentlyContinue}`)
		return err
	}
	// Interface 1 is always Windows' own loopback, so these routes lead nowhere.
	out, err := ps(each + `if(-not(Get-NetRoute -DestinationPrefix $p -InterfaceIndex 1 -ErrorAction SilentlyContinue)){try{New-NetRoute -DestinationPrefix $p -InterfaceIndex 1 -NextHop $h -RouteMetric 9000 -PolicyStore ActiveStore -ErrorAction Stop|Out-Null}catch{if($h -eq '0.0.0.0'){$e=1;$_.Exception.Message}}}};exit $e`)
	if err != nil {
		return fmt.Errorf("%s", strings.TrimSpace(out+" "+err.Error()))
	}
	return nil
}

func setDNS(string, string) {} // Xray gives the adapter its name servers, and filters the others
func restoreDNS(string)     {}

func outside() *net.Dialer {
	d := &net.Dialer{Timeout: 3 * time.Second}
	out, _ := ps(`Get-NetRoute -DestinationPrefix '0.0.0.0/0' -ErrorAction SilentlyContinue|Where-Object{$_.InterfaceAlias -ne 'Traverse'}|Sort-Object{$_.RouteMetric+$_.InterfaceMetric}|Select-Object -First 1 -ExpandProperty ifIndex`)
	n, err := strconv.Atoi(strings.TrimSpace(out))
	if err != nil {
		return d
	}
	d.Control = func(_, _ string, c syscall.RawConn) error {
		var e error
		c.Control(func(fd uintptr) {
			var b [4]byte
			binary.BigEndian.PutUint32(b[:], uint32(n))
			e = syscall.SetsockoptInt(syscall.Handle(fd), syscall.IPPROTO_IP, 31, int(binary.NativeEndian.Uint32(b[:]))) // IP_UNICAST_IF
		})
		return e
	}
	return d
}

// adapt fits a configuration to this computer. Nothing to do here.
func adapt(raw []byte) []byte { return raw }

// upstream is "" here: Windows finds the servers' names outside the VPN by itself.
func upstream(string, string) string { return "" }
