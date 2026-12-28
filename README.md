# AcclineVPN

A control panel for Xray: many countries, one list of users. Supports VLESS with REALITY, VMess, Trojan and Shadowsocks 2022, with Cloudflare Tunnel built in, so it can use Cloudflare without a domain.

## Install the panel

You need a Linux server with systemd (Ubuntu, Debian, Fedora and similar), root access, and a 64-bit Intel/AMD or ARM processor. On the server, run:

```
curl -fsSL https://raw.githubusercontent.com/itstnjz/traverse/release/install.sh | sudo bash
```

It prints the panel address, username and password. Open the address, confirm the country, name a first user and press **Set up**.

**Upgrading from Kariz 1.0:** run the same command on the same server. Users, keys, settings, port and password move over. The free Cloudflare address changes once, so send users their new link. Then check the country shown for your server on the Locations page, because it appears in every name.

The installer downloads Xray v26.10.31 (checked against its published checksum) and the current cloudflared from GitHub, adds a systemd service, and tunes the network. If ufw is active it opens the panel port and 443, and the panel later opens the ports of connections you add. Many hosting providers have a separate firewall in their dashboard: open the same ports there.

## Add a location

Each country is a server of yours. On the new server, run:

```
curl -fsSL https://raw.githubusercontent.com/itstnjz/traverse/release/install.sh | sudo bash -s -- location
```

It prints a join code. In the panel choose **Locations**, **Add location** and paste it. Then add connections in that location. Open the port it names, and the ports of its connections, in that provider's firewall.

- Data limits, expiry and device limits count across all locations together.
- If the panel is unreachable, a location keeps working with its last settings and reports its traffic later. Traffic it has not reported yet is lost if the location restarts.
- The join code lets a panel control that server. Treat it like a password.

## Subscription groups

A group is a set of connections from any locations, for example *Premium* with every country and *Starter* with one. Put users in one or more groups and their subscription shows exactly those connections. Changes reach users the next time their app updates.

## Names in the user's app

Set under **Settings, Names**. The default is `{service} | {country} {flag} ({traffic})`, which gives:

```
Accountor.ac | US 🇺🇸 (12.4/50GB)
```

`{traffic}` is data used and the limit, or only data used when there is no limit. Apps read names when they update the subscription, so the number is as fresh as the last update. Set the update interval to 1 hour under **Settings, Subscriptions** to keep it close; some apps ignore that suggestion and use their own interval. A second connection in the same country gets `#2`. Windows shows letters instead of flag pictures.

## Flux and blocked networks

**Add best connections** (Connections page, or a location's menu) adds Flux and an XHTTP connection.

**Flux** is AcclineVPN's own protocol. One Flux connection opens several doors on a server:

| Door | Ports |
| --- | --- |
| VLESS + REALITY, Vision | TCP 443, 80, 8443, 2083, 8880 |
| Hysteria2 with obfuscation | UDP 443, 53, 8443, 2083, 3478 |
| Cloudflare, when the tunnel is on | Any Cloudflare address |

The AcclineVPN app (2.0 or later) gets one `flux://` link with all of them. It tries the doors side by side, sends a real request through each, keeps the quickest and remembers it for next time. If the usual doors are closed it searches Cloudflare's published addresses and ports for one that opens. If every door closes while connected, it looks for a new one by itself. Other apps get the same doors as ordinary links.

Flux is a way of finding and combining routes. The encryption is Xray's REALITY, Hysteria2 and TLS; Flux adds no cryptography of its own. It only looks for doors on your servers and on Cloudflare, never on other people's machines.

A port that another program already uses is left out. Open the rest in your hosting provider's firewall. Locations need AcclineVPN 2.2 too: run `sudo acclinevpn update` on each.

### More protocols

Under **Add connection → Direct** there are also **Trojan + REALITY** and **VLESS + REALITY gRPC**, next to VLESS REALITY, XHTTP, Hysteria2, Shadowsocks (2022 and classic), VMess TCP, TUIC, AnyTLS and Mieru. The last three are taken in by a second program, [mihomo](https://github.com/MetaCubeX/mihomo), which AcclineVPN downloads when the first of them is added and checks against a fixed checksum. It passes every user on to Xray, so limits and statistics are the same. **Classic VPN** also has WireGuard, with files for three devices and one for AmneziaWG, and a SOCKS5/HTTP proxy with a password, which is not encrypted and therefore never part of a subscription. **Through a CDN** has VLESS, VMess and Trojan over WebSocket, HTTPUpgrade and XHTTP.

### ArvanCloud

The **ArvanCloud** page gives every CDN connection, and Flux in the AcclineVPN apps, a second way in. It needs a domain in an ArvanCloud account. With an API key AcclineVPN makes the DNS record itself; otherwise the page shows what to enter. ArvanCloud then reaches the server on the panel's port (on a location, the port in its join code) over HTTPS. Under that name only connections and subscriptions answer, never the panel. ArvanCloud is an Iranian company and can suspend a domain that is used for a VPN.

### IKEv2 and OpenVPN

**Add connection → Classic VPN** adds IKEv2, OpenVPN UDP or OpenVPN TCP to any location. AcclineVPN installs strongSwan or OpenVPN on that server the first time, signs a certificate for it, and keeps their users in step with the panel: the same groups, data limits and end dates, with traffic counted in the same totals. Someone whose plan ends is signed out at once.

On an iPhone, the subscription page starts with **Add VPN to iPhone**: one profile that puts every IKEv2 location into the iPhone's own VPN settings, with no app, Apple ID or renewal.

**AcclineVPN on the iPhone's Home Screen (being tested):** a user's link followed by `/home` adds an AcclineVPN icon with a Connect button, the data left and the address in use. Connect opens an address that exists only inside the VPN, which makes iOS start it; Disconnect asks the server to end that phone's session. For a location, Disconnect needs version 2.14 there too.

Each user's subscription page then lists their user name, password and files: a profile for iPhone, iPad and Mac, a strongSwan profile for Android, a setup script for Windows' own VPN settings, and `.ovpn` files for the OpenVPN apps.

Open UDP 500 and 4500 for IKEv2, and the port shown for OpenVPN (1194 unless taken) in your provider's firewall.

These two are well known and easy to recognise, so in Iran and Russia they are usually blocked quickly. They suit customers elsewhere, and devices that cannot run a v2ray app.

### A bridge for shutdowns

When international traffic is cut but Iran's national network still works, phones can only reach servers inside Iran. A bridge is such a server: users enter there, and it forwards to one of your servers abroad.

1. Rent a server inside Iran and add it as a location.
2. Use **Add best connections** on it and on the server abroad.
3. Edit the location, turn on **This server is a bridge inside Iran** and choose where to send traffic.

The app tries bridges next to all other doors. A bridge helps only while its own data centre still has a route abroad. If the whole country is cut off, data centres included, no protocol can cross.

No setup works on every network all the time, and filtering in Iran and Russia changes often. Prefer several small servers to one large one: a single address with many users is easier to notice and block.

The installer also tunes the server's network (BBR, larger buffers, no slow restart). The settings are in `/etc/sysctl.d/99-traverse.conf`, and uninstalling removes them.

Hysteria2 uses the server's own certificate. Apps check it by its fingerprint, which older apps do not support; those users should pick another connection.

## Cloudflare without a domain

Choose **Free address** for a location on the Cloudflare page. No account, domain or open port is needed. Know the limits first:

- **Terms.** Section 2.2.1 of Cloudflare's terms does not allow using its services to provide a VPN or similar proxy. A tunnel or account can be stopped. Keep a direct connection as well.
- **The address is temporary.** It survives panel restarts, but changes when the server reboots or cloudflared restarts. The main server's address is also in subscription links, unless you use the permanent link: **Settings → Subscriptions → Permanent link**. It uses the server's own IP (or your domain) with a free Let's Encrypt certificate that renews itself, and needs port 80 open. AcclineVPN apps from 2.8 find a changed address by themselves. Other locations' addresses reach users with their next update.
- **200 requests at a time**, with no uptime promise.

A tunnel on your own domain removes the last two limits, not the first. Point its hostname to `http://localhost:30080`.

## Commands

| Command | What it does |
| --- | --- |
| `acclinevpn info` | Show the panel address, or the join code on a location |
| `acclinevpn status` | Show whether it is running |
| `acclinevpn logs` | Follow the log |
| `acclinevpn restart` | Restart it and Xray |
| `acclinevpn reset-admin` | Set a new password and turn off two-step sign-in |
| `acclinevpn update` | Upgrade AcclineVPN, Xray and cloudflared; users and settings stay |
| `acclinevpn uninstall` | Remove it, and its data if you agree |

## How limits behave

- **Statistics** shows which sites take the traffic, for today, 7 or 30 days. Only the site's name and the amounts are kept, for 30 days. By default they are counted for everyone together; counting them for each user is a choice there, and users are then told in the app and on their page. IKEv2, OpenVPN, calls and games have no site name; TUIC, AnyTLS, Mieru and SOCKS5 count only for everyone together. Locations need version 2.20.
- Traffic is read every 10 seconds, so a user can go slightly over their data limit.
- When a user expires, runs out or is paused, new connections are refused. One that is already open can last until it closes. **Restart Xray** ends all of them at once.
- The device limit counts different IP addresses. Phones behind one router count as one.

## API

Create a token under **Settings, API tokens**, then send `Authorization: Bearer TOKEN` to `https://SERVER:PORT/SECRET-PATH/api`.

| Request | Body |
| --- | --- |
| `GET /state`, `/users`, `/groups`, `/servers`, `/inbounds`, `/usage?range=month` | |
| `POST /users` | `{"name":"sara","quota":53687091200,"startDays":30,"ipLimit":2,"groups":[7]}` |
| `PATCH /users/ID` | the same fields, or `{"action":"reset-usage"}` / `{"action":"new-link"}` |
| `GET /users/ID/share`, `DELETE /users/ID` | |
| `POST /users/bulk` | `{"ids":[4,5],"action":"extend","days":30}` or `{"ids":[4],"action":"group","group":7}` |
| `POST /groups`, `PUT /groups/ID`, `DELETE /groups/ID` | `{"name":"Premium","color":"violet","inbounds":[2,3]}` |

Quota is in bytes; dates are Unix seconds.

## Files

`/var/lib/traverse` holds `traverse.json` (users, keys and settings) and 14 daily copies in `backups`. Anyone with that file has every user's access and control of every location. To use your own panel certificate, replace `panel.crt` and `panel.key` there and restart.

## Publishing a new version

The installer downloads from the `release` branch: `install.sh`, `traverse-linux-amd64`, `traverse-linux-arm64` and `SHA256SUMS`. Replace all four together and push. Servers get the new version with `acclinevpn update`.

## Build from source

Needs Go 1.24 and Node 18. The server uses only Go's standard library.

```
sh web/build.sh && go test ./... && CGO_ENABLED=0 go build -trimpath -ldflags "-s -w" .
```

The tests use stand-ins for Xray and cloudflared from `testdata`. Persian is set in Vazirmatn (SIL Open Font License); flags are from country-flag-icons (MIT); the icons inside the apps and on the customer page are from the Solar set by 480 Design (CC BY 4.0, sizes and line widths adapted).

## Support connection

A new customer on a restricted network often cannot open their link, so they cannot sign in. For them the AcclineVPN app has a support connection on its first page. It reaches the main server with a sign-in of the app's own and leads to this panel's subscriptions and nowhere else: nobody can browse with it, and nobody is billed for it. Only the main server's ways in are used, never those of a location. Switch it off in the panel under Settings, Subscriptions.

The apps get these ways in from `https://YOUR-PANEL/s/support.json` when they are built (`app/scripts/support.mjs`), and later from the signed list of updates (`.github/workflows/support.yml`). In a copy of this repository, put your own address there.

## Apps

### Double VPN, Onion over VPN and obfuscated servers

The AcclineVPN apps offer three special kinds of connection above the list of countries:

- **Double VPN** goes through two of your locations. The customer chooses the first and the second. It needs two locations, and the traffic counts on both, so twice on the plan. Going from one of your servers to the other does not count as another device.
- **Onion over VPN** goes on from a location through the Tor network and opens `.onion` sites. Switch it on under Locations, Edit. The panel installs Tor there and runs it as `traverse-tor`; it is a client only, never a relay or an exit. A country or provider that blocks Tor shows up there as an error.
- **Obfuscated servers** use only routes that look like visits to ordinary websites: Flux over TCP or a CDN, REALITY, XHTTP, AnyTLS and TLS through a CDN. There is nothing to set up.

The same Android file also runs on Android TV and Google TV, with a layout for the remote control. Customers find the steps on their page under TV.

The `app` folder holds the client for Android, iPhone, Windows and Mac. See `app/README.md`, and `app/TESTFLIGHT.md` for getting it onto iPhones.
