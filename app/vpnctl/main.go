//go:build darwin

// acclinevpn-ctl lists the VPNs that macOS itself runs, and switches one on or off.
//
// Apple's command-line tools leave IKEv2 out. The VPN menu of macOS uses two system interfaces instead, and so does this:
// NEConfigurationManager knows the installed VPNs, and an ne_session starts and stops one of them. Neither needs special
// rights for a VPN that the person has installed. How they fit together was described by Alexandre Colucci (VPNStatus, MIT).
//
//	acclinevpn-ctl list            [{"id":"…","name":"Traverse VPN 1.2.3.4","server":"1.2.3.4","state":0}]
//	acclinevpn-ctl start|stop ID   prints the state afterwards
//
// States: -1 unknown, 0 off, 1 connecting, 2 on, 3 disconnecting.
package main

import (
	"encoding/hex"
	"encoding/json"
	"fmt"
	"os"
	"strings"
	"time"
	"unsafe"

	"github.com/ebitengine/purego"
	"github.com/ebitengine/purego/objc"
)

type vpn struct {
	ID     string `json:"id"`
	Name   string `json:"name"`
	Server string `json:"server"`
	State  int32  `json:"state"`
}

var (
	create      func(id *byte, kind int32) uintptr
	startIt     func(s uintptr)
	stopIt      func(s uintptr)
	getStatus   func(s, queue uintptr, block objc.Block)
	fromNE      func(status int32) int32
	globalQueue func(priority int, flags uintptr) uintptr
	queue       uintptr
)

func fail(why any) {
	fmt.Fprintln(os.Stderr, why)
	os.Exit(1)
}

func bind(fn any, lib uintptr, name string) {
	p, err := purego.Dlsym(lib, name)
	if err != nil {
		fail(name + " is missing in this macOS")
	}
	purego.RegisterFunc(fn, p)
}

func load(path string) uintptr {
	h, err := purego.Dlopen(path, purego.RTLD_NOW|purego.RTLD_GLOBAL)
	if err != nil {
		fail(err)
	}
	return h
}

func text(o objc.ID) string {
	if o == 0 {
		return ""
	}
	p := objc.Send[*byte](o, objc.RegisterName("UTF8String"))
	if p == nil {
		return ""
	}
	var b []byte
	for i := uintptr(0); i < 4096; i++ {
		c := *(*byte)(unsafe.Add(unsafe.Pointer(p), i))
		if c == 0 {
			break
		}
		b = append(b, c)
	}
	return string(b)
}

func can(o objc.ID, sel string) bool {
	return o != 0 && objc.Send[bool](o, objc.RegisterName("respondsToSelector:"), objc.RegisterName(sel))
}

// get follows properties, and gives nothing if one of them does not exist in this macOS.
func get(o objc.ID, path ...string) objc.ID {
	for _, p := range path {
		if !can(o, p) {
			return 0
		}
		o = o.Send(objc.RegisterName(p))
	}
	return o
}

func session(id []byte) uintptr {
	b := append([]byte(nil), id...)
	return create(&b[0], 1) // 1: a VPN
}

func state(s uintptr) int32 {
	got := make(chan int32, 1)
	b := objc.NewBlock(func(_ objc.Block, st int32) {
		select {
		case got <- fromNE(st):
		default:
		}
	})
	getStatus(s, queue, b)
	select {
	case v := <-got:
		return v
	case <-time.After(3 * time.Second):
		return -1
	}
}

func list() []vpn {
	class := objc.GetClass("NEConfigurationManager")
	if class == 0 {
		fail("NEConfigurationManager is missing in this macOS")
	}
	m := objc.ID(class).Send(objc.RegisterName("sharedManager"))
	if !can(m, "loadConfigurationsWithCompletionQueue:handler:") {
		fail("the list of VPNs cannot be read in this macOS")
	}
	type answer struct {
		l   []vpn
		err string
	}
	got := make(chan answer, 1)
	b := objc.NewBlock(func(_ objc.Block, a, e objc.ID) {
		var r answer
		if e != 0 {
			r.err = text(get(e, "localizedDescription"))
		} else if a != 0 {
			for i, n := 0, int(objc.Send[uint](a, objc.RegisterName("count"))); i < n; i++ {
				c := a.Send(objc.RegisterName("objectAtIndex:"), uint(i))
				if get(c, "VPN") == 0 {
					continue
				}
				r.l = append(r.l, vpn{ID: text(get(c, "identifier", "UUIDString")), Name: text(get(c, "name")), Server: text(get(c, "VPN", "protocol", "serverAddress"))})
			}
		}
		got <- r
	})
	m.Send(objc.RegisterName("loadConfigurationsWithCompletionQueue:handler:"), queue, b)
	select {
	case r := <-got:
		if r.err != "" {
			fail(r.err)
		}
		return r.l
	case <-time.After(8 * time.Second):
		fail("macOS did not answer")
	}
	return nil
}

func uuid(s string) []byte {
	b, err := hex.DecodeString(strings.ReplaceAll(s, "-", ""))
	if err != nil || len(b) != 16 {
		fail("not an identifier")
	}
	return b
}

func main() {
	if len(os.Args) < 2 || (os.Args[1] != "list" && len(os.Args) != 3) {
		fail("list | start ID | stop ID")
	}
	load("/System/Library/Frameworks/Foundation.framework/Foundation")
	sys := load("/usr/lib/libSystem.B.dylib")
	load("/System/Library/Frameworks/NetworkExtension.framework/NetworkExtension")
	conf := load("/System/Library/Frameworks/SystemConfiguration.framework/SystemConfiguration")
	bind(&create, sys, "ne_session_create")
	bind(&startIt, sys, "ne_session_start")
	bind(&stopIt, sys, "ne_session_stop")
	bind(&getStatus, sys, "ne_session_get_status")
	bind(&fromNE, conf, "SCNetworkConnectionGetStatusFromNEStatus")
	bind(&globalQueue, sys, "dispatch_get_global_queue")
	queue = globalQueue(0, 0)
	pool := objc.ID(objc.GetClass("NSAutoreleasePool")).Send(objc.RegisterName("new"))
	_ = pool
	switch os.Args[1] {
	case "list":
		l := list()
		for i := range l {
			if s := session(uuid(l[i].ID)); s != 0 {
				l[i].State = state(s)
			} else {
				l[i].State = -1
			}
		}
		if l == nil {
			l = []vpn{}
		}
		json.NewEncoder(os.Stdout).Encode(l)
	case "start", "stop":
		s := session(uuid(os.Args[2]))
		if s == 0 {
			fail("no session")
		}
		if os.Args[1] == "start" {
			startIt(s)
		} else {
			stopIt(s)
		}
		// The request travels on its own; an answer to the next one shows that it has arrived.
		time.Sleep(200 * time.Millisecond)
		fmt.Println(state(s))
	default:
		fail("list | start ID | stop ID")
	}
}
