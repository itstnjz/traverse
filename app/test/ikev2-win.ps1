# Windows, as administrator. Runs a real Traverse panel with strongSwan inside WSL and connects to it with the app's own code.
$ErrorActionPreference='Continue'
"--- before the fix, with nothing answering:"
Add-VpnConnection -AllUserConnection -Name 'Traverse 192.0.2.1' -ServerAddress '192.0.2.1' -TunnelType Ikev2 -AuthenticationMethod Eap -EncryptionLevel Required -RememberCredential
rasdial 'Traverse 192.0.2.1' sara secret | Select-String error
"--- with it:"
$env:TRAVERSE_DEBUG=1
node test/ikev2-win.mjs 192.0.2.1
"--- a real server in WSL"
wsl --install Ubuntu-24.04 --no-launch --web-download 2>&1 | Out-String | Select-Object -Last 1
ubuntu2404 install --root 2>&1 | Out-Null
wsl -d Ubuntu-24.04 -u root -- bash -c "uname -r; id -un; printf '[boot]\nsystemd=true\n' > /etc/wsl.conf"
wsl --shutdown; Start-Sleep 3
wsl -d Ubuntu-24.04 -u root -- bash -c "sleep 5; systemctl is-system-running; ip -4 -br a; ls /sys/module | grep -i xfrm; zcat /proc/config.gz | grep -E 'XFRM=|INET_ESP=|XFRM_USER=|NETFILTER_XT_TARGET_TCPMSS|IP_NF_NAT|IP_NF_TARGET_MASQ'"
