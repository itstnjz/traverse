# Windows, as administrator. Runs a real Traverse panel with strongSwan inside WSL and connects to it with the app's own code.
$ErrorActionPreference='Continue'
"--- before the fix, with nothing answering:"
Add-VpnConnection -AllUserConnection -Name 'Traverse 192.0.2.1' -ServerAddress '192.0.2.1' -TunnelType Ikev2 -AuthenticationMethod Eap -EncryptionLevel Required -RememberCredential
rasdial 'Traverse 192.0.2.1' sara secret | Select-String error
"--- with it:"
node test/ikev2-win.mjs 192.0.2.1
"--- a real panel in WSL"
wsl --install Ubuntu-24.04 --no-launch --web-download 2>&1 | Out-Null
wsl -d Ubuntu-24.04 -u root -- bash -c "printf '[boot]\nsystemd=true\n' > /etc/wsl.conf"
wsl --shutdown; Start-Sleep 3
Start-Process wsl -ArgumentList '-d Ubuntu-24.04 -u root -- sleep 3000' -WindowStyle Hidden; Start-Sleep 8
$root = (wsl -d Ubuntu-24.04 -u root -- wslpath -a ((Resolve-Path ..).Path -replace '\\','/')).Trim()
$ip = ((wsl -d Ubuntu-24.04 -u root -- bash -c "ip -4 -o addr show eth0") -replace '.*inet ([0-9.]+)/.*','$1').Trim()
"server $ip, code $root"
wsl -d Ubuntu-24.04 -u root -- bash -c "apt-get update -qq; apt-get install -y -qq curl python3 iproute2 kmod >/dev/null 2>&1; bash $root/testdata/real/vpn.sh $root/panel $root/xr $ip $root/links 2>&1 | tail -25"
wsl -d Ubuntu-24.04 -u root -- bash -c "ip link add d0 type dummy; ip addr add 203.0.113.5/32 dev d0; ip link set d0 up; mkdir -p /srv/t; head -c 5000000 /dev/urandom > /srv/t/index.html; systemd-run -q --working-directory=/srv/t python3 -m http.server 8000 --bind 203.0.113.5; sleep 1; curl -s http://203.0.113.5:8000/ | wc -c"
node test/ikev2-win.mjs $ip ../links
$code = $LASTEXITCODE
if ($code) { wsl -d Ubuntu-24.04 -u root -- bash -c "journalctl -u strongswan --no-pager -n 45 -o cat" }
"--- again, without asking for anything"
node test/ikev2-win.mjs $ip ../links
$code2 = $LASTEXITCODE
"--- wrong password"
(Get-Content ../links) -replace '(ikev2://[^:]+:)[^@]+@','$1wrong@' | Set-Content ../bad
node test/ikev2-win.mjs $ip ../bad
"--- an older panel, and a home computer's usual number of authorities"
wsl -d Ubuntu-24.04 -u root -- bash -c "rm /etc/strongswan.d/traverse.conf; systemctl restart strongswan; sleep 3; swanctl --load-all --noprompt | tail -1"
"authorities before: " + (Get-ChildItem Cert:\LocalMachine\Root).Count
Get-ChildItem Cert:\LocalMachine\Root | Where-Object { $_.Subject -notmatch 'VPN|Microsoft|DigiCert|Sectigo|USERTrust|GlobalSign|ISRG|SSL\.com|Cloudflare|Google' } | Select-Object -Skip 25 | Remove-Item -ErrorAction SilentlyContinue
"authorities now: " + (Get-ChildItem Cert:\LocalMachine\Root).Count
Restart-Service IKEEXT -Force; Start-Sleep 2
node test/ikev2-win.mjs $ip ../links
"--- deleting the app"
node test/ikev2-win.mjs $ip ../links clean
if ($code -or $code2 -or $LASTEXITCODE) { exit 1 }
exit 0
