# Windows, as administrator. Runs a real Traverse panel with strongSwan inside WSL and connects to it with the app's own code.
$ErrorActionPreference='Continue'
"--- before the fix, with nothing answering:"
Add-VpnConnection -AllUserConnection -Name 'Traverse 192.0.2.1' -ServerAddress '192.0.2.1' -TunnelType Ikev2 -AuthenticationMethod Eap -EncryptionLevel Required -RememberCredential
rasdial 'Traverse 192.0.2.1' sara secret | Select-String error
"--- with it:"
node test/ikev2-win.mjs 192.0.2.1
foreach($b in "$env:ProgramData\Microsoft\Network\Connections\Pbk\rasphone.pbk","$env:APPDATA\Microsoft\Network\Connections\Pbk\rasphone.pbk"){ $b; Test-Path $b; if(Test-Path $b){ Get-Content $b | Select-String '^\[|CustomAuth|VpnStrategy|PhoneNumber|AutoLogon|CacheCred' | Select-Object -First 14 } }
Get-VpnConnection -AllUserConnection | Format-List Name,ServerAddress,Guid
$t=Get-Content electron/ikev2-win.cjs -Raw
foreach($v in 'null','path'){ "book $v"
 $x=$t.Substring($t.IndexOf('$ErrorAction')); $x=$x.Substring(0,$x.LastIndexOf('`')); if($v -eq 'null'){$x=$x.Replace('RasDialW(x, book,','RasDialW(x, null,')}
 Set-Content x.ps1 $x -Encoding UTF8; $env:TRAVERSE_NAME='Traverse 192.0.2.1'; $env:TRAVERSE_USER='sara'; $env:TRAVERSE_PASS='secret'; powershell -NoProfile -ExecutionPolicy Bypass -File x.ps1 }
exit 0
