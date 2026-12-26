#!/bin/bash
# In the iPhone simulator: what Safari does with a profile, sent as an attachment and sent plainly. Pictures as IMG lines.
cd "$(mktemp -d)"; cat > s.py <<'X'
import http.server, uuid
P = lambda n: ('<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd"><plist version="1.0"><dict><key>PayloadType</key><string>Configuration</string><key>PayloadVersion</key><integer>1</integer><key>PayloadIdentifier</key><string>test.%s</string><key>PayloadUUID</key><string>%s</string><key>PayloadDisplayName</key><string>Test %s</string><key>PayloadContent</key><array><dict><key>PayloadType</key><string>com.apple.webClip.managed</string><key>PayloadVersion</key><integer>1</integer><key>PayloadIdentifier</key><string>test.%s.c</string><key>PayloadUUID</key><string>%s</string><key>Label</key><string>Test</string><key>URL</key><string>https://example.com</string><key>IsRemovable</key><true/></dict></array></dict></plist>' % (n, uuid.uuid4(), n, n, uuid.uuid4())).encode()
class H(http.server.BaseHTTPRequestHandler):
    def do_GET(s):
        print(s.path, s.headers.get("user-agent"), flush=True); n = s.path.strip("/").split(".")[0]; s.send_response(200)
        if s.path.startswith("/go"): b = b'<meta name=viewport content="width=device-width"><h1>page</h1><script>document.body.append("standalone" in navigator, " ", navigator.userAgent); setTimeout(()=>location.href="/" + location.pathname.slice(4) + ".mobileconfig",1500)</script>'; s.send_header("Content-Type", "text/html")
        else:
            b = P(n); s.send_header("Content-Type", "application/x-apple-aspen-config")
            if n == "attach": s.send_header("Content-Disposition", 'attachment; filename="acclinevpn.mobileconfig"')
        s.send_header("Content-Length", str(len(b))); s.end_headers(); s.wfile.write(b)
http.server.ThreadingHTTPServer(("127.0.0.1", 8099), H).serve_forever()
X
python3 s.py > web.log 2>&1 & sw_vers | tail -2; xcrun simctl list devices available | grep iPhone | head -4; D=$(xcrun simctl list devices available | grep -m1 "iPhone" | grep -oE "[0-9A-F-]{36}"); xcrun simctl boot $D; xcrun simctl bootstatus $D > /dev/null; sleep 20
pic() { xcrun simctl io $D screenshot --type=jpeg s.jpg > /dev/null 2>&1; sips -Z 900 s.jpg > /dev/null; base64 -i s.jpg | fold -w 800 | sed "s/^/IMG $1 /"; }
xcrun simctl openurl $D http://127.0.0.1:8099/go-none; sleep 45
for n in attach plain; do xcrun simctl openurl $D http://127.0.0.1:8099/go-$n; sleep 30; pic $n; xcrun simctl terminate $D com.apple.mobilesafari; sleep 5; done; cat web.log
