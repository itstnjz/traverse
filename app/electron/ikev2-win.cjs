// Connects a Windows IKEv2 VPN without any window. rasdial.exe cannot do that: for a user name and password over EAP it
// stops with error 703, because it wants Windows to ask the person. So this hands Windows the sign-in in its own form
// (EapHost turns the XML into what the VPN stores) and then dials through the same interface that Settings uses.
// Name and password travel in environment variables, never on a command line that other programs can read.
exports.script = String.raw`
$ErrorActionPreference='Stop'; [Console]::OutputEncoding=[Text.Encoding]::UTF8
Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices; using System.Text; using System.Threading;
public static class TraverseVpn {
  [ComImport, Guid("2933BF80-7B36-11d2-B20E-00C04F983E60"), InterfaceType(ComInterfaceType.InterfaceIsDual)] public interface INode { }
  [StructLayout(LayoutKind.Sequential)] public struct Method { public byte type; public uint vendor, vendorType, author; }
  [DllImport("eappcfg.dll")] static extern uint EapHostPeerCredentialsXml2Blob(uint flags, INode doc, uint cfgLen, byte[] cfg, out uint len, out IntPtr blob, out Method m, out IntPtr err);
  [DllImport("eappcfg.dll")] static extern void EapHostPeerFreeMemory(IntPtr p);
  [DllImport("rasapi32.dll", CharSet=CharSet.Unicode)] static extern uint RasDialW(IntPtr ext, string book, IntPtr pars, uint kind, IntPtr notify, ref IntPtr conn);
  [DllImport("rasapi32.dll", CharSet=CharSet.Unicode)] static extern uint RasHangUpW(IntPtr conn);
  [DllImport("rasapi32.dll", CharSet=CharSet.Unicode)] static extern uint RasGetErrorStringW(uint e, StringBuilder s, uint n);
  static string Say(uint e) { var s = new StringBuilder(512); return RasGetErrorStringW(e, s, 512) == 0 ? s.ToString() : new System.ComponentModel.Win32Exception((int)e).Message; }
  static void Text(IntPtr p, int at, string s, int max) { var b = Encoding.Unicode.GetBytes(s); if (b.Length > max * 2) throw new Exception("too long"); Marshal.Copy(b, 0, p + at, b.Length); }
  static IntPtr Zero(int n) { var p = Marshal.AllocHGlobal(n); Marshal.Copy(new byte[n], 0, p, n); return p; }
  public static string Dial(object doc, string book, string entry, string user) {
    uint len; IntPtr blob, err; Method m;
    uint e = EapHostPeerCredentialsXml2Blob(0, (INode)doc, 0, null, out len, out blob, out m, out err);
    if (e != 0) return "EAP " + e + " - " + new System.ComponentModel.Win32Exception((int)e).Message;
    // Both structures are packed to 4 bytes (ras.h). RASDIALPARAMS: size, entry[257], phone[129], callback[129], user[257],
    // password[257], domain[16], subentry, callback id, interface, encrypted password.
    int o = IntPtr.Size, size = 2096 + 4 + o + 4 + o; IntPtr p = Zero(size); Marshal.WriteInt32(p, size); Text(p, 4, entry, 256);
    // RASDIALEXTENSIONS: size, options, window, reserved, reserved1, sign-in (length, data), skip flag, device info (length, data).
    int eap = 8 + 3 * o, ext = eap + 4 + o + 4 + 4 + o; IntPtr x = Zero(ext), h = IntPtr.Zero;
    Marshal.WriteInt32(x, ext); Marshal.WriteInt32(x, eap, (int)len); Marshal.WriteIntPtr(x, eap + 4, blob);
    e = RasDialW(x, book, p, 0, IntPtr.Zero, ref h);
    if (e == 0) return "";
    if (h != IntPtr.Zero) { RasHangUpW(h); Thread.Sleep(800); }
    return e + " - " + Say(e);
  }
}
'@
$esc={param($s)[Security.SecurityElement]::Escape($s)}
$x=New-Object -ComObject Msxml2.DOMDocument.6.0; $x.async=$false; $x.preserveWhiteSpace=$true
$ok=$x.loadXML('<EapHostUserCredentials xmlns="http://www.microsoft.com/provisioning/EapHostUserCredentials" xmlns:eapCommon="http://www.microsoft.com/provisioning/EapCommon" xmlns:baseEap="http://www.microsoft.com/provisioning/BaseEapMethodUserCredentials"><EapMethod><eapCommon:Type>26</eapCommon:Type><eapCommon:AuthorId>0</eapCommon:AuthorId></EapMethod><Credentials xmlns:eapUser="http://www.microsoft.com/provisioning/EapUserPropertiesV1" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:baseEap="http://www.microsoft.com/provisioning/BaseEapUserPropertiesV1" xmlns:MsChapV2="http://www.microsoft.com/provisioning/MsChapV2UserPropertiesV1"><baseEap:Eap><baseEap:Type>26</baseEap:Type><MsChapV2:EapType><MsChapV2:Username>'+(&$esc $env:TRAVERSE_USER)+'</MsChapV2:Username><MsChapV2:Password>'+(&$esc $env:TRAVERSE_PASS)+'</MsChapV2:Password><MsChapV2:LogonDomain></MsChapV2:LogonDomain></MsChapV2:EapType></baseEap:Eap></Credentials></EapHostUserCredentials>')
if(-not $ok){'EAP xml '+$x.parseError.reason; exit 1}
$book=Join-Path $env:ProgramData 'Microsoft\Network\Connections\Pbk\rasphone.pbk'
$r=[TraverseVpn]::Dial($x.documentElement,$book,$env:TRAVERSE_NAME,$env:TRAVERSE_USER)
if($r){$r; exit 1}; 'connected'
`;
