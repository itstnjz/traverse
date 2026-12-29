package main

import (
	"bytes"
	_ "embed"
	"image"
	"image/jpeg"
	"os"
	"runtime"
	"strings"
	"syscall"
	"time"
	"unsafe"
)

//go:embed update-en.jpg
var english []byte

//go:embed update-fa.jpg
var persian []byte

var (
	user32, gdi32, adv, dwm = syscall.NewLazyDLL("user32.dll"), syscall.NewLazyDLL("gdi32.dll"), syscall.NewLazyDLL("advapi32.dll"), syscall.NewLazyDLL("dwmapi.dll")
	def                     = user32.NewProc("DefWindowProcW")
)

func u(p *syscall.LazyDLL, n string, a ...uintptr) uintptr {
	r, _, _ := p.NewProc(n).Call(a...)
	return r
}
func text(s string) *uint16 { p, _ := syscall.UTF16PtrFromString(s); return p }

// closed waits until the app has gone. If it does not go by itself, it is ended.
func closed(pid int, d time.Duration) {
	h, err := syscall.OpenProcess(syscall.SYNCHRONIZE|syscall.PROCESS_TERMINATE, false, uint32(pid))
	if err != nil {
		return // gone already
	}
	defer syscall.CloseHandle(h)
	if r, _ := syscall.WaitForSingleObject(h, uint32(d.Milliseconds())); r != syscall.WAIT_OBJECT_0 {
		syscall.TerminateProcess(h, 0)
		syscall.WaitForSingleObject(h, 5000)
	}
}

// register tells the version to the list of programs in Windows' settings.
func register(root, version string) {
	const list = `Software\Microsoft\Windows\CurrentVersion\Uninstall`
	var k syscall.Handle
	if syscall.RegOpenKeyEx(syscall.HKEY_CURRENT_USER, text(list), 0, syscall.KEY_READ, &k) != nil {
		return
	}
	defer syscall.RegCloseKey(k)
	for i := uint32(0); ; i++ {
		name := make([]uint16, 256)
		n := uint32(len(name))
		if syscall.RegEnumKeyEx(k, i, &name[0], &n, nil, nil, nil, nil) != nil {
			return
		}
		var s syscall.Handle
		if syscall.RegOpenKeyEx(k, &name[0], 0, syscall.KEY_READ|syscall.KEY_WRITE, &s) != nil {
			continue
		}
		v := make([]uint16, 1024)
		size, typ := uint32(len(v)*2), uint32(0)
		if syscall.RegQueryValueEx(s, text("UninstallString"), nil, &typ, (*byte)(unsafe.Pointer(&v[0])), &size) == nil && strings.Contains(strings.ToLower(syscall.UTF16ToString(v)), strings.ToLower(root)+`\`) {
			for a, b := range map[string]string{"DisplayVersion": version, "DisplayName": "AcclineVPN " + version} {
				w, _ := syscall.UTF16FromString(b)
				u(adv, "RegSetValueExW", uintptr(s), uintptr(unsafe.Pointer(text(a))), 0, syscall.REG_SZ, uintptr(unsafe.Pointer(&w[0])), uintptr(len(w)*2))
			}
		}
		syscall.RegCloseKey(s)
	}
}

type rect struct{ l, t, r, b int32 }
type class struct {
	size, style                    uint32
	proc                           uintptr
	a, b                           int32
	inst, icon, cursor, back, menu uintptr
	name                           *uint16
	small                          uintptr
}
type message struct {
	h    uintptr
	m    uint32
	w, l uintptr
	t    uint32
	x, y int32
	p    uint32
}
type paint struct {
	dc           uintptr
	erase        int32
	r            rect
	restore, inc int32
	reserved     [32]byte
}
type header struct {
	size          uint32
	w, h          int32
	planes, bits  uint16
	comp, img     uint32
	x, y          int32
	used, import_ uint32
}

const W, H = 440, 168 // in points, and the bar in them

// scaled brings the picture to the size it has on this screen: every point is the mean of those it covers.
func scaled(src image.Image, w, h int) []byte {
	b, out := src.Bounds(), make([]byte, w*h*4)
	for y := 0; y < h; y++ {
		y0, y1 := y*b.Dy()/h, max((y+1)*b.Dy()/h, y*b.Dy()/h+1)
		for x := 0; x < w; x++ {
			x0, x1 := x*b.Dx()/w, max((x+1)*b.Dx()/w, x*b.Dx()/w+1)
			var r, g, bl, n uint32
			for j := y0; j < y1; j++ {
				for i := x0; i < x1; i++ {
					p, q, s, _ := src.At(b.Min.X+i, b.Min.Y+j).RGBA()
					r, g, bl, n = r+p>>8, g+q>>8, bl+s>>8, n+1
				}
			}
			o := (y*w + x) * 4
			out[o], out[o+1], out[o+2] = byte(bl/n), byte(g/n), byte(r/n)
		}
	}
	return out
}

// window shows that something is going on, from the moment that someone waits for it until the work is over.
func window(j job, shown func() bool, over chan struct{}) {
	runtime.LockOSThread()
	u(user32, "SetProcessDPIAware")
	for !shown() {
		select {
		case <-over:
			return
		case <-time.After(150 * time.Millisecond):
		}
	}
	pic := english
	if j.Persian {
		pic = persian
	}
	img, err := jpeg.Decode(bytes.NewReader(pic))
	if err != nil {
		return
	}
	dc := u(user32, "GetDC", 0)
	dpi := int(u(gdi32, "GetDeviceCaps", dc, 88))
	u(user32, "ReleaseDC", 0, dc)
	at := func(n int) int { return n * dpi / 96 }
	w, h := at(W), at(H)
	pix, t0 := scaled(img, w, h), time.Now()
	info := header{size: 40, w: int32(w), h: -int32(h), planes: 1, bits: 32}
	bar := rect{int32(at(110)), int32(at(112)), int32(at(110) + at(290)), int32(at(112) + max(at(6), 4))}
	if j.Persian {
		bar.l, bar.r = int32(at(40)), int32(at(40)+at(290))
	}
	blue := u(gdi32, "CreateSolidBrush", 0xF66F1D)
	pale := u(gdi32, "CreateSolidBrush", 0xF3E0CF)
	proc := syscall.NewCallback(func(hw, m, wp, lp uintptr) uintptr {
		switch m {
		case 0x0F: // paint
			var p paint
			c := u(user32, "BeginPaint", hw, uintptr(unsafe.Pointer(&p)))
			if p.r.t < bar.t || p.r.b > bar.b {
				u(gdi32, "SetDIBitsToDevice", c, 0, 0, uintptr(w), uintptr(h), 0, 0, 0, uintptr(h), uintptr(unsafe.Pointer(&pix[0])), uintptr(unsafe.Pointer(&info)), 0)
			}
			long, part := bar.r-bar.l, (bar.r-bar.l)*3/10
			k := float64(time.Since(t0).Milliseconds()%1500) / 1500
			x := bar.l - part + int32(float64(long+part)*k)
			a, z := max(bar.l, x), min(bar.r, x+part)
			for _, q := range []struct {
				l, r int32
				b    uintptr
			}{{bar.l, a, pale}, {a, z, blue}, {z, bar.r, pale}} {
				if q.r > q.l {
					f := rect{q.l, bar.t, q.r, bar.b}
					u(user32, "FillRect", c, uintptr(unsafe.Pointer(&f)), q.b)
				}
			}
			u(user32, "EndPaint", hw, uintptr(unsafe.Pointer(&p)))
			return 0
		case 0x113: // timer
			select {
			case <-over:
				u(user32, "DestroyWindow", hw)
			default:
				u(user32, "InvalidateRect", hw, uintptr(unsafe.Pointer(&bar)), 0)
			}
			return 0
		case 0x14:
			return 1
		case 0x10: // it cannot be closed: the work goes on anyway
			return 0
		case 0x02:
			u(user32, "PostQuitMessage", 0)
			return 0
		}
		r, _, _ := def.Call(hw, m, wp, lp)
		return r
	})
	name := text("AcclineVPNUpdate")
	c := class{style: 0x20000, proc: proc, cursor: u(user32, "LoadCursorW", 0, 32514), name: name}
	c.size = uint32(unsafe.Sizeof(c))
	u(user32, "RegisterClassExW", uintptr(unsafe.Pointer(&c)))
	x, y := (int(u(user32, "GetSystemMetrics", 0))-w)/2, (int(u(user32, "GetSystemMetrics", 1))-h)/2
	hw := u(user32, "CreateWindowExW", 0x88, uintptr(unsafe.Pointer(name)), uintptr(unsafe.Pointer(text("AcclineVPN"))), 0x80000000, uintptr(x), uintptr(y), uintptr(w), uintptr(h), 0, 0, 0, 0)
	if hw == 0 {
		return
	}
	round := int32(2)
	if dwm.NewProc("DwmSetWindowAttribute").Find() == nil {
		u(dwm, "DwmSetWindowAttribute", hw, 33, uintptr(unsafe.Pointer(&round)), 4)
	}
	u(user32, "ShowWindow", hw, 8) // without taking the keyboard away
	u(user32, "SetTimer", hw, 1, 25, 0)
	var m message
	for int32(u(user32, "GetMessageW", uintptr(unsafe.Pointer(&m)), 0, 0, 0)) > 0 {
		u(user32, "DispatchMessageW", uintptr(unsafe.Pointer(&m)))
	}
	_ = os.Stderr
}

// refresh tells running programs to read the internet settings again.
func refresh() {
	d := syscall.NewLazyDLL("wininet.dll")
	u(d, "InternetSetOptionW", 0, 39, 0, 0)
	u(d, "InternetSetOptionW", 0, 37, 0, 0)
}
