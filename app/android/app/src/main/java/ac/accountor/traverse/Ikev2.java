package ac.accountor.traverse;

import android.content.Context;
import android.content.Intent;
import android.net.Ikev2VpnProfile;
import android.net.VpnManager;
import android.util.Base64;
import androidx.annotation.RequiresApi;
import java.io.ByteArrayInputStream;
import java.security.cert.CertificateFactory;
import java.security.cert.X509Certificate;

/** IKEv2 in Android's own VPN (Android 11 and newer). */
@RequiresApi(30)
final class Ikev2 {
    private Ikev2() { }

    static VpnManager manager(Context c) { return (VpnManager) c.getSystemService(Context.VPN_MANAGEMENT_SERVICE); }

    static Ikev2VpnProfile profile(String host, String login, String pass, String ca) throws Exception {
        byte[] der = Base64.decode(ca, Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING);
        X509Certificate cert = (X509Certificate) CertificateFactory.getInstance("X.509").generateCertificate(new ByteArrayInputStream(der));
        return new Ikev2VpnProfile.Builder(host, login).setAuthUsernamePassword(login, pass, cert).setMaxMtu(1360).build();
    }

    /** Stores the profile. Returns the question Android wants to ask first, or null. */
    static Intent provision(Context c, String host, String login, String pass, String ca) throws Exception { return manager(c).provisionVpnProfile(profile(host, login, pass, ca)); }
}
