# Traverse apps

One interface, four apps. A person pastes their subscription link once and every location appears.

| | Connection | How it covers the device |
| --- | --- | --- |
| Android 7+ | Yes | Whole phone, through Android's VPN service |
| Windows 10+ | Yes | Browsers and apps that follow the system proxy, or the whole computer |
| Mac | Yes | Browsers and apps that follow the system proxy, or the whole computer |
| iPhone, iOS 15+ | Yes | Whole phone, through iOS's VPN service |
| Web | No VPN | Speed, upload, ping and jitter test only |

**Finding a route.** `src/flux.js` tries sets of up to 16 doors (8 on iPhone, where a VPN gets about 50 MB of memory). The first set needs no testing: doors that worked lately, then the usual ports. While Xray sends a real request through each, the app searches for other open doors for the next set. The first door to answer wins, and Xray keeps measuring all 16 every 15 seconds and moves new connections to the quickest. "Connected" appears only after a real request has gone through.

**Turbo.** An equal ping can hide very different speeds. After the first set answers, a short download runs through up to four kinds of route, one after the other, and the fastest carries the traffic over several connections at once (up to four ports of the same server, so websites always see one address). The result is kept for six hours. Turn it off to save about 30 MB each time.

## Settings

**Protection** (Windows and Mac): *Protect the whole computer* carries every program, with name lookups, through Xray's tunnel. *Kill switch* keeps the internet blocked when the VPN drops, until it is back or you disconnect. Both need the small background helper in `helper`, which asks for administrator permission once. It listens only on this computer, accepts only signed requests from the app, and refuses any configuration that names a file, script or public port. On Android, use Android's own Always-on VPN and Block connections without VPN.

**Split tunneling**: websites that always or never use the VPN (all platforms), and apps that skip it or are the only ones to use it (Android, and computers with the whole-computer mode).

**Start**: connect when the app opens, and open the app when the computer starts.

**Connection**: preferred route (fastest, direct REALITY, UDP or Cloudflare), opening Iranian sites directly, blocking ads, TCP instead of QUIC, splitting the TLS greeting and sharing connections (Mux) on Cloudflare routes. On computers: system proxy on or off, sharing with other devices on the network, and a fixed proxy port. On Android: a shortcut to Always-on VPN.

**DNS**: Cloudflare, Google, Quad9, AdGuard, CleanBrowsing or your own, over DoH, UDP or TCP; a separate server for Iranian sites (your provider, Shecan, Electro, Radar, Begzar or your own); IPv4, IPv4 first, or IPv4 and IPv6.

**Apps** (Android): every app, every app except chosen ones, or only chosen ones.

**Your own configs**: paste vless, vmess, trojan, ss, hysteria2 or flux links, with or without a subscription. They join the locations by their flag.

Changes made while connected reconnect at once.

## IKEv2 and OpenVPN

When the panel has IKEv2 or OpenVPN, they appear in each country's list. IKEv2 connects through the device's own VPN: Android 11 or newer asks to allow it once, Windows asks for administrator permission once, and macOS asks you to install a VPN profile once. macOS gives apps like this one no way to switch IKEv2 on, so Traverse opens the VPN page of System Settings and notices when you switch it on there. OpenVPN opens in the OpenVPN Connect app, with the user name and password shown to copy. On iPhone, the IKEv2 profile from the subscription page adds the VPN to Settings.

## Get the installers

GitHub builds them on every change and puts them on the [`apps` branch](https://github.com/itstnjz/traverse/tree/apps): [Traverse.apk](https://raw.githubusercontent.com/itstnjz/traverse/apps/Traverse.apk) and [Traverse-mac-arm64.dmg](https://raw.githubusercontent.com/itstnjz/traverse/apps/Traverse-mac-arm64.dmg). The Windows and Intel Mac installers are over GitHub's 100 MB file limit, so they are there in parts (`cat NAME.part-* > NAME`), and whole under **Actions**, newest run, **Artifacts** (sign in first).

The apps are not signed with paid certificates. Windows shows a SmartScreen notice (**More info**, **Run anyway**). On a Mac, drag Traverse to Applications, open it once, then choose **Open Anyway** under **System Settings, Privacy & Security** (or run `xattr -dr com.apple.quarantine /Applications/Traverse.app`).

**To remove the Mac warning for everyone**, join the Apple Developer Program, create a *Developer ID Application* certificate, export it as a .p12 file and add these repository secrets: `MAC_CERTIFICATE` (the .p12 as base64), `MAC_CERTIFICATE_PASSWORD`, `APPLE_ID`, `APPLE_APP_PASSWORD` (an app-specific password from account.apple.com) and `APPLE_TEAM_ID`. The next build is then signed and notarised.

**Android updates need a fixed key.** Without one, every build is signed differently and people must uninstall before updating. Before giving the app to customers, run this once, keep the file safe, and add two repository secrets:

```
keytool -genkeypair -keystore traverse.jks -alias traverse -keyalg RSA -keysize 4096 -validity 10000
base64 -w0 traverse.jks     # paste as ANDROID_KEYSTORE; the password goes in ANDROID_KEYSTORE_PASSWORD
```

## iPhone

`ios` is the iPhone app, with the VPN in `ios/App/Tunnel`. GitHub compiles it when its workflow is run by hand. Apple must sign it before anyone can install it: [TESTFLIGHT.md](TESTFLIGHT.md) has the steps. For the same memory reason it leaves out the large site lists: ad blocking works through AdGuard DNS, and "Open Iranian sites directly" covers addresses that end in .ir.

[FREE-IPHONE.md](FREE-IPHONE.md) is the free way: a version that people sign with their own Apple ID. Xray runs inside it (`ios/App/Free`) and carries its built-in browser, not the whole phone.

`www-test` is a speed test without a VPN. Host it anywhere with HTTPS, open it in Safari, then Share, Add to Home Screen.

## Tests with real traffic

`.github/workflows/real.yml` installs the real helper on Windows and Mac machines and sends their own traffic through a real Xray server (`test/whole.mjs`), and connects a real IKEv2 and OpenVPN client to the real panel on Linux (`../testdata/real/vpn.sh`).

## Work on it

```
npm ci && npm test
npm run build            # then open www/index.html through any web server for a preview with invented servers
TRAVERSE_BIN=/folder/with/xray npm run desktop
```

`src/engine.js` reads subscriptions and writes the Xray configuration. `src/flux.js` finds an open route. `src/sky.js` and `src/dial.js` draw the sky and the speed gauge. Colours for both themes are at the top of `src/app.css`. `test/desktop.mjs` drives the real desktop app through a simulated blackout. `electron` is Windows and Mac; `android/.../TunnelService.java` is the Android VPN, and `ios/App/Tunnel/PacketTunnelProvider.swift` the iPhone one.

The typefaces are Onest and Vazirmatn (SIL Open Font License), flags are from country-flag-icons (MIT), and country outlines are from Natural Earth (public domain).
