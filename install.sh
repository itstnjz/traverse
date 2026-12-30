#!/usr/bin/env bash
# AcclineVPN installer. Run as root:  bash install.sh
#   on an extra server in another country:  bash install.sh location
# Options: --port N   panel port      --addr HOST   public address of this server
set -euo pipefail

XRAY_VERSION="v26.10.31"          # the version this release's configuration was written for
REPO="${TRAVERSE_REPO:-itstnjz/traverse}"   # used when the program file is not next to this script
APP=/opt/traverse; DATA=/var/lib/traverse; UNIT=/etc/systemd/system/traverse.service
HERE="$(cd "$(dirname "${BASH_SOURCE[0]:-.}")" 2>/dev/null && pwd || pwd)"
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT

say() { printf '\033[36m•\033[0m %s\n' "$*"; }
die() { printf '\033[31mError:\033[0m %s\n' "$*" >&2; exit 1; }
# AcclineVPN's own files come from a private repository, so they need a read-only GitHub token.
TOKEN="${TRAVERSE_TOKEN:-}"; [ -n "$TOKEN" ] || TOKEN="$(cat "$APP/token" 2>/dev/null || true)"
own() {
  [[ "$TOKEN" =~ ^[A-Za-z0-9_]*$ ]] || die "that GitHub token contains unexpected characters"
  curl -fL --retry 3 --connect-timeout 15 --progress-bar -o "$2" \
    -K <([ -z "$TOKEN" ] || printf 'header = "Authorization: Bearer %s"\n' "$TOKEN") "https://raw.githubusercontent.com/$REPO/release/$1" \
    || die "could not download $1 from $REPO. Check that the GitHub token is right and has not expired."
}
get() { curl -fL --retry 3 --connect-timeout 15 --progress-bar -o "$2" "$1" || die "could not download $1"; }

[ "$(id -u)" = 0 ] || die "run this as root (sudo bash install.sh)"
[ -d /run/systemd/system ] || die "this server does not use systemd"
case "$(uname -m)" in
  x86_64|amd64) ARCH=amd64; XARCH=64 ;;
  aarch64|arm64) ARCH=arm64; XARCH=arm64-v8a ;;
  *) die "unsupported processor: $(uname -m)" ;;
esac

need() {
  local miss=(); for c in curl unzip; do command -v "$c" >/dev/null || miss+=("$c"); done
  [ ${#miss[@]} = 0 ] && return 0
  say "Installing ${miss[*]}"
  if command -v apt-get >/dev/null; then apt-get update -qq && apt-get install -y -qq "${miss[@]}" ca-certificates >/dev/null
  elif command -v dnf >/dev/null; then dnf install -y -q "${miss[@]}"
  elif command -v yum >/dev/null; then yum install -y -q "${miss[@]}"
  else die "install ${miss[*]} and run this again"; fi
}

fetch_core() {
  mkdir -p "$APP/bin"
  local base="https://github.com/XTLS/Xray-core/releases/download/$XRAY_VERSION/Xray-linux-$XARCH.zip"
  say "Downloading Xray $XRAY_VERSION"
  get "$base" "$TMP/xray.zip"; get "$base.dgst" "$TMP/xray.dgst"
  local want have
  want="$(grep -iE '^SHA(2-)?256' "$TMP/xray.dgst" | head -1 | grep -oiE '[0-9a-f]{64}' | tr 'A-F' 'a-f' || true)"
  have="$(sha256sum "$TMP/xray.zip" | cut -d' ' -f1)"
  [ -n "$want" ] && [ "$want" = "$have" ] || die "the Xray download does not match its published checksum"
  unzip -qo "$TMP/xray.zip" -d "$TMP/xray"
  install -m 755 "$TMP/xray/xray" "$APP/bin/xray"
  install -m 644 "$TMP/xray/geoip.dat" "$TMP/xray/geosite.dat" "$APP/bin/"
  say "Downloading cloudflared"
  get "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-$ARCH" "$TMP/cloudflared"
  chmod 755 "$TMP/cloudflared"; "$TMP/cloudflared" --version >/dev/null || die "cloudflared does not run on this server"
  install -m 755 "$TMP/cloudflared" "$APP/bin/cloudflared"
}

# Version 1 was called Kariz. Its users, keys and settings move over.
migrate() {
  [ -f /var/lib/kariz/kariz.json ] && [ ! -e "$DATA" ] || return 0
  say "Moving your Kariz users and settings to AcclineVPN"
  systemctl disable -q --now kariz 2>/dev/null || true; systemctl stop kariz-tunnel 2>/dev/null || true
  mv /var/lib/kariz "$DATA"; mv "$DATA/kariz.json" "$DATA/traverse.json"
  rm -f /etc/systemd/system/kariz.service /usr/local/bin/kariz /etc/sysctl.d/99-kariz.conf "$DATA/tunnel.key"; rm -rf /opt/kariz
}

# A server with little memory: less of it for each connection, and a swap file if there is none, so that Linux does not end
# Xray, and with it everyone's connection, when many people are online.
SWAP=/swapfile-acclinevpn
small_server() {
  local mem; mem=$(awk '/^MemTotal:/{print int($2/1024)}' /proc/meminfo)
  [ "${mem:-9999}" -lt 2500 ] || return 0
  sed -i -E 's/^(net\.(core\.[rw]mem_max=|ipv4\.tcp_[rw]mem=[0-9]+ [0-9]+ ))33554432$/\18388608/' /etc/sysctl.d/99-traverse.conf
  printf '# keep programs in memory as long as possible\nvm.swappiness=10\n' >> /etc/sysctl.d/99-traverse.conf
  [ "$(wc -l < /proc/swaps)" -le 1 ] && [ ! -e $SWAP ] || return 0
  [ "$(df -Pm / | awk 'NR==2{print $4}')" -gt 5000 ] || return 0
  if (umask 077; dd if=/dev/zero of=$SWAP bs=1M count=1024 status=none) 2>/dev/null && mkswap $SWAP >/dev/null 2>&1 && swapon $SWAP 2>/dev/null; then
    grep -q "^$SWAP " /etc/fstab || echo "$SWAP none swap sw 0 0" >> /etc/fstab
    say "Added 1 GB of swap, because this server has little memory"
  else rm -f $SWAP; fi
}

do_install() {
  local role=panel; if [ "${1:-}" = location ]; then role=location; shift; fi
  local args=()
  while [ $# -gt 0 ]; do case "$1" in
    --port) args+=(-port "${2:?}"); shift 2 ;;
    --addr) args+=(-addr "${2:?}"); shift 2 ;;
    *) die "unknown option $1" ;;
  esac; done
  need; [ $role = panel ] && migrate
  if [ $role = location ] && [ -f "$DATA/traverse.json" ]; then die "this server already runs the panel; use a different server for a new location"; fi
  if [ $role = panel ] && [ -f "$DATA/agent.json" ]; then role=location; fi
  local prog="$HERE/traverse-linux-$ARCH"
  if [ ! -f "$prog" ]; then
    say "Downloading AcclineVPN"; prog="$TMP/traverse"
    own "traverse-linux-$ARCH" "$prog"
    own install.sh "$TMP/install.sh"; HERE="$TMP"
    own SHA256SUMS "$TMP/sums"
    [ "$(awk -v f="traverse-linux-$ARCH" '$2==f{print $1}' "$TMP/sums")" = "$(sha256sum "$prog" | cut -d' ' -f1)" ] || die "the AcclineVPN download is damaged; run this again"
  fi
  fetch_core
  install -m 755 "$prog" "$APP/traverse"
  [ "$HERE/install.sh" -ef "$APP/install.sh" ] || install -m 755 "$HERE/install.sh" "$APP/install.sh"
  if [ -n "$TOKEN" ]; then (umask 077; printf '%s' "$TOKEN" > "$APP/token.new"); mv "$APP/token.new" "$APP/token"; fi # for "acclinevpn update"
  # The command was called traverse until 2.21; that name goes on working for people who know it by heart.
  ln -sf "$APP/traverse" /usr/local/bin/acclinevpn; ln -sf "$APP/traverse" /usr/local/bin/traverse

  cat > "$UNIT" <<U
[Unit]
Description=AcclineVPN $role
After=network-online.target
Wants=network-online.target

[Service]
ExecStart=$APP/traverse $([ $role = panel ] && echo serve || echo agent) -data $DATA -bin $APP/bin
Restart=always
RestartSec=3
LimitNOFILE=1048576
UMask=0077
ProtectHome=true
PrivateTmp=true

[Install]
WantedBy=multi-user.target
U
  # Network tuning for long, lossy routes. Removed again by "acclinevpn uninstall".
  modprobe tcp_bbr 2>/dev/null || true
  cat > /etc/sysctl.d/99-traverse.conf <<'N'
# BBR keeps speed up when packets are lost
net.core.default_qdisc=fq
net.ipv4.tcp_congestion_control=bbr
# room for fast connections far away, TCP and UDP
net.core.rmem_max=33554432
net.core.wmem_max=33554432
net.ipv4.tcp_rmem=4096 131072 33554432
net.ipv4.tcp_wmem=4096 65536 33554432
# no slow restart after a pause, and less data queued ahead of new requests
net.ipv4.tcp_slow_start_after_idle=0
net.ipv4.tcp_notsent_lowat=131072
# works around routes that silently drop large packets
net.ipv4.tcp_mtu_probing=1
net.ipv4.tcp_fastopen=3
# many users connecting at once
net.core.somaxconn=8192
net.core.netdev_max_backlog=16384
net.ipv4.tcp_max_syn_backlog=8192
# connections waiting at a door that closes go on to the program that takes over
net.ipv4.tcp_migrate_req=1
N
  small_server
  sysctl -e -q -p /etc/sysctl.d/99-traverse.conf 2>/dev/null || true

  systemctl daemon-reload
  local info; info="$("$APP/traverse" $([ $role = panel ] && echo init || echo init-location) -data "$DATA" ${args[@]+"${args[@]}"})"
  systemctl enable -q traverse; systemctl restart traverse
  sleep 2; systemctl is-active -q traverse || die "AcclineVPN did not start. See: acclinevpn logs"

  local port; port="$(printf '%s' "$info" | sed -nE -e 's|.*https://[^/]*:([0-9]+)/.*|\1|p' -e 's|^ *Port +([0-9]+)$|\1|p' | head -1)"
  if command -v ufw >/dev/null && ufw status | grep -q '^Status: active'; then
    say "Opening ports $port and 443 in ufw"; ufw allow "$port/tcp" >/dev/null; ufw allow 443 >/dev/null
  fi
  if [ $role = location ]; then
    printf '\n\033[1mThis location is ready\033[0m\n\n%s\n\n' "$info"
    echo "  In your panel choose Locations, Add location, and paste the join code."
    echo "  Treat it like a password: it lets a panel control this server."
    echo "  Allow port $port and the ports of its connections in your provider's firewall."
    return
  fi
  printf '\n\033[1mAcclineVPN is running\033[0m\n\n%s\n\n' "$info"
  echo "  Your browser warns about the certificate the first time, because this server made it itself."
  echo "  If the page does not open, allow port $port in your hosting provider's firewall."
  echo "  Manage from here with: acclinevpn"
}

do_uninstall() {
  read -rp "Remove AcclineVPN from this server? [y/N] " a </dev/tty; [[ "$a" == [yY]* ]] || exit 0
  systemctl disable -q --now traverse 2>/dev/null || true; systemctl stop traverse-tunnel traverse-core0 traverse-core1 traverse-core2 traverse-core3 traverse-side traverse-tor 2>/dev/null || true
  if [ -e "$SWAP" ]; then swapoff "$SWAP" 2>/dev/null || true; rm -f "$SWAP"; sed -i "\\#^$SWAP #d" /etc/fstab; fi
  rm -f "$UNIT" /usr/local/bin/acclinevpn /usr/local/bin/traverse /etc/sysctl.d/99-traverse.conf; rm -rf "$APP" /var/lib/traverse-tor; systemctl daemon-reload
  read -rp "Also delete all users, keys and backups in $DATA? [y/N] " a </dev/tty
  if [[ "$a" == [yY]* ]]; then rm -rf "$DATA"; else echo "Kept $DATA"; fi
}

case "${1:-install}" in
  update) # the newest installer keeps this server's role, users and settings
    need; own install.sh "$TMP/new.sh"; TRAVERSE_TOKEN="$TOKEN" bash "$TMP/new.sh" ;;
  uninstall) do_uninstall ;;
  location) do_install "$@" ;;
  install) shift || true; do_install "$@" ;;
  *) do_install "$@" ;;
esac
