# Traverse apps

One interface, four apps. A person pastes their subscription link once and every location appears.

| | Connection | How it covers the device |
| --- | --- | --- |
| Android 7+ | Yes | Whole phone, through Android's VPN service |
| Windows 10+ | Yes | Browsers and apps that follow the system proxy |
| Mac | Yes | Browsers and apps that follow the system proxy |
| iPhone, web | No VPN | Speed, upload, ping and jitter test only |

**Fastest** loads every server at once. Xray measures them every 20 seconds and sends new connections to the quickest, so a slow or dead server is left without reconnecting. "Connected" appears only after a real request has gone through.

## Get the installers

GitHub builds them on every change: open **Actions**, the newest **Build the apps** run, and download from **Artifacts** at the bottom (sign in first).

The apps are not signed with paid certificates. Windows shows a SmartScreen notice (**More info**, **Run anyway**). On a Mac, open it once, then allow it under **System Settings, Privacy & Security**.

**Android updates need a fixed key.** Without one, every build is signed differently and people must uninstall before updating. Before giving the app to customers, run this once, keep the file safe, and add two repository secrets:

```
keytool -genkeypair -keystore traverse.jks -alias traverse -keyalg RSA -keysize 4096 -validity 10000
base64 -w0 traverse.jks     # paste as ANDROID_KEYSTORE; the password goes in ANDROID_KEYSTORE_PASSWORD
```

## iPhone speed test

`www-test` is a web app: host it anywhere with HTTPS, open it in Safari, then Share, Add to Home Screen. `ios` is the same thing as an Xcode project; installing that needs an Apple Developer account.

## Work on it

```
npm ci && npm test
npm run build            # then open www/index.html through any web server for a preview with invented servers
TRAVERSE_BIN=/folder/with/xray npm run desktop
```

`src/engine.js` reads subscriptions and writes the Xray configuration. `src/beam.js` draws the light. `electron` is Windows and Mac; `android/.../TunnelService.java` is the Android VPN.
