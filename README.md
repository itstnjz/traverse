# Traverse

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

## Speed and blocked networks

**Add best connections** (Connections page, or a location's menu) adds what is missing from this set, after testing which camouflage site suits that server:

| Connection | Best for |
| --- | --- |
| VLESS + REALITY, Vision (TCP 443) | Home internet. Fastest where it is not blocked |
| VLESS + REALITY, XHTTP (TCP) | Networks that slow down or cut the first one |
| Hysteria2 (UDP 443) | Weak mobile signal and lines that lose packets |

Clash and sing-box apps test these every 3 minutes and use the quickest. In v2rayNG and similar apps, users run the app's own test and pick one. **VLESS + REALITY, XHTTP encrypted** is an extra option for apps with a recent Xray core.

No setup works on every network all the time, and filtering in Iran and Russia changes often. Keep all three, and prefer several small servers to one large one: a single address with many users is easier to notice and block.

The installer also tunes the server's network (BBR, larger buffers, no slow restart). The settings are in `/etc/sysctl.d/99-traverse.conf`, and uninstalling removes them.

Hysteria2 uses the server's own certificate. Apps check it by its fingerprint, which older apps do not support; those users should pick another connection.

## Cloudflare without a domain

Choose **Free address** for a location on the Cloudflare page. No account, domain or open port is needed. Know the limits first:

- **Terms.** Section 2.2.1 of Cloudflare's terms does not allow using its services to provide a VPN or similar proxy. A tunnel or account can be stopped. Keep a direct connection as well.
- **The address is temporary.** It survives panel restarts, but changes when the server reboots or cloudflared restarts. The main server's address is also in every subscription link, so users then need a new link. Other locations' addresses reach users with their next update.
- **200 requests at a time**, with no uptime promise.

A tunnel on your own domain removes the last two limits, not the first. Point its hostname to `http://localhost:30080`.

## Commands

| Command | What it does |
| --- | --- |
| `traverse info` | Show the panel address, or the join code on a location |
| `traverse status` | Show whether it is running |
| `traverse logs` | Follow the log |
| `traverse restart` | Restart it and Xray |
| `traverse reset-admin` | Set a new password and turn off two-step sign-in |
| `traverse update` | Upgrade Traverse, Xray and cloudflared; users and settings stay |
| `traverse uninstall` | Remove it, and its data if you agree |

## How limits behave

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

The installer downloads from the `release` branch: `install.sh`, `traverse-linux-amd64`, `traverse-linux-arm64` and `SHA256SUMS`. Replace all four together and push. Servers get the new version with `traverse update`.

## Build from source

Needs Go 1.24 and Node 18. The server uses only Go's standard library.

```
sh web/build.sh && go test ./... && CGO_ENABLED=0 go build -trimpath -ldflags "-s -w" .
```

The tests use stand-ins for Xray and cloudflared from `testdata`. The typefaces are Geist and Vazirmatn (SIL Open Font License); flags are from country-flag-icons (MIT).

## Apps

The `app` folder holds the client for Android, Windows and Mac, and a speed test for iPhone that contains no VPN. See `app/README.md`.
