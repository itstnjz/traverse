// AcclineVPN is a control panel for Xray with built-in Cloudflare Tunnel support.
package main

import (
	"context"
	"crypto/sha256"
	"crypto/tls"
	"encoding/hex"
	"flag"
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"os/exec"
	"os/signal"
	"strconv"
	"syscall"
	"time"
)

func outboundIP() string {
	c, err := net.Dial("udp", "1.1.1.1:53")
	if err != nil {
		return "127.0.0.1"
	}
	defer c.Close()
	return c.LocalAddr().(*net.UDPAddr).IP.String()
}

func die(err error) {
	if err != nil {
		fmt.Fprintln(os.Stderr, "acclinevpn:", err)
		os.Exit(1)
	}
}

func panelURL(s Settings) string {
	return "https://" + net.JoinHostPort(s.ServerAddr, strconv.Itoa(s.PanelPort)) + "/" + s.BasePath + "/"
}

func printInfo(st *Store) {
	s := st.Settings()
	fmt.Println("  Panel     " + panelURL(s))
	if h := st.lastHost(); s.PanelViaTunnel && h != "" {
		fmt.Println("            https://" + h + "/" + s.BasePath + "/")
	}
	fmt.Println("  Username  " + st.Admin().Name)
}

const help = `AcclineVPN ` + "%s" + `

  acclinevpn info            show the panel address and username, or the join code on a location
  acclinevpn status          show whether the panel and tunnel are running
  acclinevpn logs            follow the panel log
  acclinevpn restart         restart the panel and Xray
  acclinevpn reset-admin     set a new password and turn off two-step sign-in
  acclinevpn update          upgrade AcclineVPN, Xray and cloudflared; users and settings stay
  acclinevpn uninstall       remove AcclineVPN
`

func main() {
	log.SetFlags(0)
	cmd, args := "", []string{}
	if len(os.Args) > 1 {
		cmd, args = os.Args[1], os.Args[2:]
	}
	if cmd == "vpn-auth" && len(args) == 2 { // OpenVPN asks this for every sign-in
		os.Exit(vpnAuth(args[0], args[1]))
	}
	f := flag.NewFlagSet(cmd, flag.ExitOnError)
	dir := f.String("data", "/var/lib/traverse", "data folder")
	bin := f.String("bin", "/opt/traverse/bin", "folder with xray and cloudflared")
	port := f.Int("port", 0, "panel port")
	addr := f.String("addr", "", "public address of this server")
	f.Parse(args)
	sh := func(n string, a ...string) {
		c := exec.Command(n, a...)
		c.Stdin, c.Stdout, c.Stderr = os.Stdin, os.Stdout, os.Stderr
		if err := c.Run(); err != nil {
			os.Exit(1)
		}
	}
	switch cmd {
	case "serve":
		die(serve(*dir, *bin))
	case "agent":
		die(serveAgent(*dir, *bin))
	case "init-location":
		j, err := initAgent(*dir, *addr, *port)
		die(err)
		fmt.Printf("  Port      %d\n  Join code\n\n%s\n", j.Port, j)
	case "init", "reset-admin":
		reset := cmd == "reset-admin"
		if reset && hasSystemd() {
			exec.Command("systemctl", "stop", "traverse").Run()
		}
		st, err := openStore(*dir)
		die(err)
		if !reset && st.Admin().Hash != "" {
			printInfo(st)
			return
		}
		pw := randHex(8)
		die(st.edit(func(d *Data) error {
			if d.Admin.Name == "" {
				d.Admin.Name = "admin"
			}
			d.Admin.Hash, d.Admin.TOTP, d.Sessions = hashPassword(pw), "", map[string]int64{}
			if !reset {
				d.Settings.PanelPort = *port
				if *port == 0 {
					d.Settings.PanelPort = pickPort(false, 8443, 2087, 2096)
				}
				ip, cc := whereAmI()
				if d.Settings.ServerAddr = *addr; *addr == "" {
					d.Settings.ServerAddr = ip
				}
				d.Settings.Country = cc
			}
			return nil
		}))
		if reset && hasSystemd() {
			die(exec.Command("systemctl", "start", "traverse").Run())
		}
		printInfo(st)
		fmt.Println("  Password  " + pw)
	case "info":
		if _, err := os.Stat(*dir + "/agent.json"); err == nil {
			j, err := initAgent(*dir, "", 0)
			die(err)
			fmt.Printf("  This server is a location. Join code:\n\n%s\n", j)
			return
		}
		st, err := openStore(*dir)
		die(err)
		printInfo(st)
	case "status":
		sh("systemctl", "--no-pager", "-n0", "status", "traverse", "traverse-tunnel")
	case "logs":
		sh("journalctl", "-u", "traverse", "-f", "-n", "100")
	case "restart":
		sh("systemctl", "restart", "traverse")
	case "update", "uninstall":
		sh("bash", "/opt/traverse/install.sh", cmd)
	case "version":
		fmt.Println(version)
	default:
		fmt.Printf(help, version)
	}
}

func serve(dir, bin string) error {
	st, err := openStore(dir)
	if err != nil {
		return err
	}
	if st.Admin().Hash == "" {
		return fmt.Errorf("run `acclinevpn init` first")
	}
	a := newApp(st, bin)
	a.buildPanel()
	s := st.Settings()
	cert, err := loadCert(dir, s.ServerAddr)
	if err != nil {
		return err
	}
	sum := sha256.Sum256(cert.Certificate[0])
	a.pin = hex.EncodeToString(sum[:])
	a.web = newWebProxy(a, &cert)
	pub, err := net.Listen("tcp", fmt.Sprintf(":%d", s.PanelPort))
	if err != nil {
		return err
	}
	edge, err := net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", s.EdgePort))
	if err != nil {
		return err
	}
	fail := make(chan error, 2)
	ps, es := newServer(a.public()), newServer(a.edge())
	go func() {
		fail <- ps.Serve(newMux(pub, &tls.Config{GetCertificate: a.fixed.certFor(&cert), MinVersion: tls.VersionTLS12, NextProtos: []string{"http/1.1"}}))
	}()
	go func() { fail <- es.Serve(edge) }()
	log.Printf("AcclineVPN %s listening on port %d, certificate SHA-256 %s", version, s.PanelPort, fingerprint(cert))

	if s.SupportID == "" {
		st.edit(func(d *Data) error { d.Settings.SupportID = newUUID(); return nil })
	}
	a.hideWG()
	if err := a.Sync(); err != nil {
		log.Print(err)
		a.st.Event("core", err.Error())
	}
	if err := a.tun.Apply(s, false); err != nil {
		log.Print(err)
		a.st.Event("tunnel", err.Error())
	}
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGTERM, os.Interrupt)
	defer stop()
	if s.Country == "" { // upgraded from 1.0, which did not store it
		go func() {
			if _, cc := whereAmI(); cc != "" {
				a.st.edit(func(d *Data) error {
					if d.Settings.Country == "" {
						d.Settings.Country = cc
					}
					return nil
				})
			}
		}()
	}
	a.restartRemotes()
	a.web.keep()
	go a.loop(ctx)
	go every(ctx, 30*time.Minute, func() { a.apps.check(ctx) })
	go every(ctx, 10*time.Minute, func() { a.keepFixed(ctx, false) })
	go every(ctx, 2*time.Second, a.sys.sample)
	go every(ctx, 30*time.Minute, a.place.look)
	go every(ctx, 5*time.Second, func() { a.watchPhones(ctx) })
	go every(ctx, 5*time.Second, func() { a.tun.Poll(a.st.Settings()) })
	go func() { // not at once: a location needs a moment to answer after a start
		select {
		case <-time.After(2 * time.Minute):
			every(ctx, 4*time.Minute, a.ai.watch)
		case <-ctx.Done():
		}
	}()
	select {
	case err = <-fail:
	case <-ctx.Done():
		err = nil
	}
	if us, is, e := a.xr.Stats(); e == nil { // count the last seconds of traffic
		a.account(0, time.Now(), 10, us, is, nil, 0)
	}
	a.xr.Leave()
	a.sites.book(a.xr.sites.take(), time.Now(), a.st.Settings().Sites == "users")
	a.sites.flush()
	if e := a.st.save(); err == nil {
		err = e
	}
	return err
}

func newServer(h http.Handler) *http.Server {
	return &http.Server{Handler: h, ReadHeaderTimeout: 10 * time.Second, IdleTimeout: 2 * time.Minute, ErrorLog: log.New(discard{}, "", 0)}
}

type discard struct{}

func (discard) Write(b []byte) (int, error) { return len(b), nil }

func every(ctx context.Context, d time.Duration, f func()) {
	t := time.NewTicker(d)
	defer t.Stop()
	f()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			f()
		}
	}
}
