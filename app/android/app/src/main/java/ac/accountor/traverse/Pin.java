package ac.accountor.traverse;

import java.security.KeyStore;
import java.security.MessageDigest;
import java.security.cert.CertificateException;
import java.security.cert.X509Certificate;
import javax.net.ssl.HostnameVerifier;
import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLContext;
import javax.net.ssl.TrustManager;
import javax.net.ssl.TrustManagerFactory;
import javax.net.ssl.X509TrustManager;

/** Accepts a panel's own certificate, but only the exact one that the panel announced earlier. Public ones work as usual. */
final class Pin {
    private Pin() { }

    static boolean same(X509Certificate c, String pin) {
        try {
            StringBuilder s = new StringBuilder();
            for (byte b : MessageDigest.getInstance("SHA-256").digest(c.getEncoded())) s.append(String.format("%02x", b));
            return s.toString().equals(pin);
        } catch (Exception e) {
            return false;
        }
    }

    static void apply(HttpsURLConnection c, String pin) throws Exception {
        TrustManagerFactory f = TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm());
        f.init((KeyStore) null);
        X509TrustManager usual = (X509TrustManager) f.getTrustManagers()[0];
        SSLContext x = SSLContext.getInstance("TLS");
        x.init(null, new TrustManager[] {new X509TrustManager() {
            @Override public void checkClientTrusted(X509Certificate[] l, String t) throws CertificateException { throw new CertificateException(); }
            @Override public void checkServerTrusted(X509Certificate[] l, String t) throws CertificateException { if (!same(l[0], pin)) usual.checkServerTrusted(l, t); }
            @Override public X509Certificate[] getAcceptedIssuers() { return usual.getAcceptedIssuers(); }
        }}, null);
        c.setSSLSocketFactory(x.getSocketFactory());
        HostnameVerifier name = HttpsURLConnection.getDefaultHostnameVerifier();
        c.setHostnameVerifier((h, s) -> {
            try { return same((X509Certificate) s.getPeerCertificates()[0], pin) || name.verify(h, s); } catch (Exception e) { return false; }
        });
    }
}
