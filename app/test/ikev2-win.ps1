# Windows, as administrator. Runs a real Traverse panel with strongSwan inside WSL and connects to it with the app's own code.
$ErrorActionPreference='Continue'
"--- before the fix, with nothing answering:"
Add-VpnConnection -AllUserConnection -Name 'Traverse 192.0.2.1' -ServerAddress '192.0.2.1' -TunnelType Ikev2 -AuthenticationMethod Eap -EncryptionLevel Required -RememberCredential
rasdial 'Traverse 192.0.2.1' sara secret | Select-String error
"--- with it:"
node test/ikev2-win.mjs 192.0.2.1
"--- WSL"
wsl --status; wsl --list --online | Select-Object -First 12
