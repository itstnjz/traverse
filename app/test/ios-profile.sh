#!/bin/bash
# In the iPhone simulator: what happens to a profile in Safari, and in the browser inside another app (as Telegram and Mail
# have), when a page links to it directly and through x-safari-https. Pictures as IMG lines.
cd "$(mktemp -d)"; cat > s.py <<'X'
import http.server, ssl, uuid
P = lambda n: ('<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd"><plist version="1.0"><dict><key>PayloadType</key><string>Configuration</string><key>PayloadVersion</key><integer>1</integer><key>PayloadIdentifier</key><string>test.%s</string><key>PayloadUUID</key><string>%s</string><key>PayloadDisplayName</key><string>Test %s</string><key>PayloadContent</key><array><dict><key>PayloadType</key><string>com.apple.webClip.managed</string><key>PayloadVersion</key><integer>1</integer><key>PayloadIdentifier</key><string>test.%s.c</string><key>PayloadUUID</key><string>%s</string><key>Label</key><string>Test</string><key>URL</key><string>https://example.com</string><key>IsRemovable</key><true/></dict></array></dict></plist>' % (n, uuid.uuid4(), n, n, uuid.uuid4())).encode()
class H(http.server.BaseHTTPRequestHandler):
    def do_GET(s):
        n = s.path.strip("/").split(".")[0]; print("GET", s.path, s.headers.get("user-agent"), flush=True); s.send_response(200)
        if s.path.startswith("/go") and "." not in s.path:
            to = "location.href=" + ('"x-safari-https://" + location.host + ' if "x" in n[3:] else "") + '"/%s.mobileconfig"' % n
            b = ('<meta name=viewport content="width=device-width"><h1>%s</h1><script>document.body.append("standalone" in navigator, " ", navigator.userAgent); setTimeout(()=>{%s},2500)</script>' % (n, to)).encode(); s.send_header("Content-Type", "text/html")
        else:
            b = P(n); s.send_header("Content-Type", "application/x-apple-aspen-config")
            if "a" in n[3:]: s.send_header("Content-Disposition", 'attachment; filename="acclinevpn.mobileconfig"')
        s.send_header("Content-Length", str(len(b))); s.end_headers(); s.wfile.write(b)
    def log_message(*a): pass
v = http.server.ThreadingHTTPServer(("127.0.0.1", 8443), H); c = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER); c.load_cert_chain("pem"); v.socket = c.wrap_socket(v.socket, server_side=True, do_handshake_on_connect=False); v.serve_forever()
X
printf '[req]\ndistinguished_name=d\nx509_extensions=e\nprompt=no\n[d]\nCN=localhost\n[e]\nsubjectAltName=DNS:localhost\nbasicConstraints=critical,CA:TRUE\nextendedKeyUsage=serverAuth\n' > c.cnf
openssl req -x509 -newkey rsa:2048 -nodes -days 90 -config c.cnf -keyout k -out crt 2>/dev/null; cat k crt > pem; python3 s.py > web.log 2>&1 &
sleep 1; cat > a.swift <<'X'
import UIKit; import SafariServices
class V: UIViewController { override func viewDidAppear(_ a: Bool) { if presentedViewController == nil { present(SFSafariViewController(url: URL(string: ProcessInfo.processInfo.arguments[1])!), animated: false) } } }
class D: UIResponder, UIApplicationDelegate { var window: UIWindow?; func application(_ a: UIApplication, didFinishLaunchingWithOptions o: [UIApplication.LaunchOptionsKey: Any]?) -> Bool { window = UIWindow(frame: UIScreen.main.bounds); window!.rootViewController = V(); window!.makeKeyAndVisible(); return true } }
UIApplicationMain(CommandLine.argc, CommandLine.unsafeArgv, nil, NSStringFromClass(D.self))
X
mkdir T.app; mv a.swift main.swift; xcrun -sdk iphonesimulator swiftc -target "$(uname -m)-apple-ios17.0-simulator" main.swift -o T.app/T 2>&1 | grep error
cat > T.app/Info.plist <<'X'
<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd"><plist version="1.0"><dict><key>CFBundleIdentifier</key><string>test.browser</string><key>CFBundleExecutable</key><string>T</string><key>CFBundleName</key><string>T</string><key>CFBundleVersion</key><string>1</string><key>CFBundleShortVersionString</key><string>1</string><key>CFBundlePackageType</key><string>APPL</string><key>UILaunchScreen</key><dict/><key>UIDeviceFamily</key><array><integer>1</integer></array><key>MinimumOSVersion</key><string>17.0</string></dict></plist>
X
D=$(xcrun simctl list devices available | grep -m1 "iPhone" | grep -oE "[0-9A-F-]{36}"); xcrun simctl boot $D; xcrun simctl bootstatus $D > /dev/null; sleep 15
xcrun simctl keychain $D add-root-cert crt; codesign -s - T.app; xcrun simctl install $D T.app || echo "not installed"
pic() { xcrun simctl io $D screenshot --type=jpeg s.jpg > /dev/null 2>&1; sips -Z 900 s.jpg > /dev/null; base64 -i s.jpg | fold -w 800 | sed "s/^/IMG $1 /"; }
U=https://localhost:8443; xcrun simctl openurl $D $U/go-0; sleep 45
for n in go-p; do xcrun simctl openurl $D $U/$n; sleep 30; pic safari-$n; xcrun simctl terminate $D com.apple.mobilesafari; sleep 4; done
for n in go-p go-a; do xcrun simctl launch $D test.browser $U/$n; sleep 25; pic inapp-$n; xcrun simctl terminate $D test.browser; xcrun simctl terminate $D com.apple.mobilesafari; sleep 4; done; cat web.log
