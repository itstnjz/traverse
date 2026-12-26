# Opens the installer as a person would, takes pictures, installs with a click, then uninstalls and looks for leftovers.
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type 'using System; using System.Runtime.InteropServices; public class M { [DllImport("user32.dll")] public static extern bool SetProcessDPIAware(); [DllImport("user32.dll")] public static extern bool SetCursorPos(int x,int y); [DllImport("user32.dll")] public static extern void mouse_event(uint f,uint x,uint y,uint d,int e); [DllImport("user32.dll")] public static extern IntPtr FindWindow(string c,string t); public struct R { public int a,b,c,d; } [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h,out R r); }'
[M]::SetProcessDPIAware() | Out-Null; $bad = 0
function ok($t, $v) { if ($v) { "ok    $t" } else { "FAIL  $t"; $script:bad = 1 } }
function pic($n) { $b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $m = New-Object System.Drawing.Bitmap $b.Width, $b.Height; $g = [System.Drawing.Graphics]::FromImage($m); $g.CopyFromScreen(0, 0, 0, 0, $m.Size); $s = New-Object IO.MemoryStream; $m.Save($s, [System.Drawing.Imaging.ImageFormat]::Jpeg); $t = [Convert]::ToBase64String($s.ToArray()); for ($i = 0; $i -lt $t.Length; $i += 800) { "IMG $n " + $t.Substring($i, [Math]::Min(800, $t.Length - $i)) } }
function rect { $r = New-Object M+R; $h = (Get-Process AcclineVPN-win-x64 | Where-Object MainWindowHandle -ne 0 | Select-Object -First 1).MainWindowHandle; [M]::GetWindowRect($h, [ref]$r) | Out-Null; $r }
$exe = (Get-ChildItem dist\AcclineVPN-win-x64.exe).FullName; $dir = "$env:LOCALAPPDATA\Programs\acclinevpn"
Start-Process $exe; Start-Sleep 8; $r = rect; "window $($r.a),$($r.b) $($r.c - $r.a) x $($r.d - $r.b)"; ok "the installer's window is open" ($r.c -gt $r.a)
[M]::SetCursorPos(5, 5) | Out-Null; pic start
$k = ($r.c - $r.a) / 720; [M]::SetCursorPos([int]($r.a + 140 * $k), [int]($r.b + 350 * $k)) | Out-Null; Start-Sleep 1; pic hover
[M]::mouse_event(2, 0, 0, 0, 0); [M]::mouse_event(4, 0, 0, 0, 0); Start-Sleep 3; pic busy; for ($i = 0; $i -lt 90 -and -not (Get-Process AcclineVPN -ErrorAction SilentlyContinue); $i++) { Start-Sleep 1; if ($i -eq 4) { pic busy2 } }
ok "the app is installed" (Test-Path "$dir\AcclineVPN.exe"); Start-Sleep 9; ok "the app opened by itself" ([bool](Get-Process AcclineVPN -ErrorAction SilentlyContinue)); pic app
$keep = "$env:APPDATA\AcclineVPN"; ok "it has settings" (Test-Path $keep); Set-Content "$keep\mine.txt" 1
# An update keeps the settings
Start-Process $exe -ArgumentList "/S", "--updated" -Wait; Start-Sleep 5; ok "an update keeps the settings" (Test-Path "$keep\mine.txt"); ok "an update keeps the app" (Test-Path "$dir\AcclineVPN.exe")
# Installing again while the app is open: nothing asks, and the app comes back
Start-Process "$dir\AcclineVPN.exe"; Start-Sleep 8; $was = (Get-Process AcclineVPN | Sort-Object StartTime | Select-Object -First 1).Id
Start-Process $exe; Start-Sleep 7; $r = rect; [M]::SetCursorPos([int]($r.a + 140), [int]($r.b + 350)) | Out-Null; Start-Sleep 1; [M]::mouse_event(2, 0, 0, 0, 0); [M]::mouse_event(4, 0, 0, 0, 0); Start-Sleep 4; pic again
for ($i = 0; $i -lt 60 -and ((Get-Process AcclineVPN-win-x64 -ErrorAction SilentlyContinue) -or -not (Get-Process AcclineVPN -ErrorAction SilentlyContinue)); $i++) { Start-Sleep 1 }; Start-Sleep 5; pic again2
ok "installed over an open app" ((Test-Path "$dir\AcclineVPN.exe") -and -not (Get-Process -Id $was -ErrorAction SilentlyContinue)); ok "and it opened again" ([bool](Get-Process AcclineVPN -ErrorAction SilentlyContinue)); ok "its settings are still there" (Test-Path "$keep\mine.txt")
Add-VpnConnection -Name "AcclineVPN 45.77.12.7" -ServerAddress 45.77.12.7 -TunnelType Ikev2 -Force; Add-VpnConnection -Name "Office" -ServerAddress 10.0.0.1 -TunnelType Ikev2 -Force
$own = (Get-FileHash "dist\win-unpacked\Uninstall AcclineVPN.exe").Hash; ok "the updater's uninstaller is the installed one" ($own -eq (Get-FileHash "$dir\Uninstall AcclineVPN.exe").Hash)
Start-Process "$dir\Uninstall AcclineVPN.exe" -ArgumentList "/S" -Wait; for ($i = 0; $i -lt 60 -and (Test-Path "$dir\AcclineVPN.exe"); $i++) { Start-Sleep 1 }; Start-Sleep 4
ok "the app is gone" (-not (Test-Path "$dir\AcclineVPN.exe")); ok "its settings are gone" (-not (Test-Path $keep)); ok "its VPN is gone" (-not (Get-VpnConnection -ErrorAction SilentlyContinue | Where-Object Name -like "AcclineVPN*")); ok "other VPNs stay" ([bool](Get-VpnConnection | Where-Object Name -eq "Office")); ok "no process is left" (-not (Get-Process AcclineVPN -ErrorAction SilentlyContinue))
Set-Culture fa-IR; Start-Process $exe; Start-Sleep 7; pic persian; Stop-Process -Name AcclineVPN-win-x64 -Force
exit $bad
