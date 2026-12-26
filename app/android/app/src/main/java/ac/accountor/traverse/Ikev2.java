package ac.accountor.traverse;

import android.content.Context;
import android.content.Intent;
import android.net.ConnectivityManager;
import android.net.Ikev2VpnProfile;
import android.net.NetworkCapabilities;
import android.net.VpnManager;
import android.util.Base64;
import androidx.annotation.RequiresApi;
import java.io.ByteArrayInputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.cert.CertificateFactory;
import java.security.cert.X509Certificate;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorCompletionService;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.function.BooleanSupplier;

/** IKEv2 in Android's own VPN (Android 11 and newer). */
@RequiresApi(30)
final class Ikev2 {
    private Ikev2() { }

    static VpnManager manager(Context c) { return (VpnManager) c.getSystemService(Context.VPN_MANAGEMENT_SERVICE); }

    static Ikev2VpnProfile profile(String host, String login, String pass, String ca) throws Exception {
        byte[] der = Base64.decode(ca, Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING);
        X509Certificate cert = (X509Certificate) CertificateFactory.getInstance("X.509").generateCertificate(new ByteArrayInputStream(der));
        Ikev2VpnProfile.Builder b = new Ikev2VpnProfile.Builder(host, login).setAuthUsernamePassword(login, pass, cert).setMaxMtu(1360);
        // Lets Android choose how often a sleeping phone has to speak up so that its network does not forget the VPN.
        if (android.os.Build.VERSION.SDK_INT >= 34) b.setAutomaticNattKeepaliveTimerEnabled(true).setAutomaticIpVersionSelectionEnabled(true);
        return b.build();
    }

    /** Stores the profile. Returns the question Android wants to ask first, or null. */
    static Intent provision(Context c, String host, String login, String pass, String ca) throws Exception { return manager(c).provisionVpnProfile(profile(host, login, pass, ca)); }

    /** Whether a VPN is the phone's network. */
    static boolean up(Context c) {
        ConnectivityManager m = c.getSystemService(ConnectivityManager.class);
        NetworkCapabilities n = m.getNetworkCapabilities(m.getActiveNetwork());
        return n != null && n.hasTransport(NetworkCapabilities.TRANSPORT_VPN);
    }

    /** Whether the internet answers through the current network. Asks two companies, by name, so names are tested too. */
    static boolean online(int ms) {
        ExecutorService p = Executors.newFixedThreadPool(2);
        ExecutorCompletionService<Boolean> q = new ExecutorCompletionService<>(p);
        for (String u : new String[] {"http://cp.cloudflare.com/generate_204", "http://connectivitycheck.gstatic.com/generate_204"}) q.submit(() -> {
            HttpURLConnection h = (HttpURLConnection) new URL(u).openConnection();
            try {
                h.setConnectTimeout(ms); h.setReadTimeout(ms); h.setUseCaches(false); h.setInstanceFollowRedirects(false);
                h.setRequestProperty("Connection", "close");
                return h.getResponseCode() == 204;
            } finally { h.disconnect(); }
        });
        long end = System.currentTimeMillis() + ms;
        try {
            for (int i = 0; i < 2; i++) {
                Future<Boolean> f = q.poll(Math.max(1, end - System.currentTimeMillis()), TimeUnit.MILLISECONDS);
                if (f == null) return false;
                try { if (f.get()) return true; } catch (ExecutionException ignored) { }
            }
        } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
        finally { p.shutdownNow(); }
        return false;
    }

    static boolean waitFor(BooleanSupplier b, long ms) throws InterruptedException {
        for (long end = System.currentTimeMillis() + ms; !b.getAsBoolean(); Thread.sleep(150)) if (System.currentTimeMillis() > end) return false;
        return true;
    }

    /**
     * Connects, and returns only when data really passes. Otherwise the VPN is taken down again, because Android keeps a
     * VPN that carries nothing as the phone's network, and the phone is then offline. Not for the main thread.
     */
    static void connect(Context c, BooleanSupplier wanted) throws Exception {
        // Android ends the new VPN together with the old one if they overlap.
        if (TunnelService.running) c.startService(new Intent(c, TunnelService.class).setAction(TunnelService.STOP));
        waitFor(() -> !TunnelService.running && !up(c), 6000);
        String why = null;
        try {
            manager(c).startProvisionedVpnProfile();
            if (!waitFor(() -> up(c) || !wanted.getAsBoolean(), 25000)) why = "The server did not answer over IKEv2. Your network may block it. Choose another protocol.";
            else if (wanted.getAsBoolean()) {
                boolean ok = false;
                // Up to half a minute: with older servers Android's encrypted DNS can hang for the first 15 seconds.
                for (int i = 0; i < 6 && !ok && wanted.getAsBoolean(); i++) { ok = online(5000); if (!ok) Thread.sleep(500); }
                if (!ok) why = "IKEv2 connected, but no data came through, so it was switched off. Choose another protocol.";
            }
        } catch (Exception e) {
            stop(c);
            throw e;
        }
        if (!wanted.getAsBoolean()) { stop(c); throw new IllegalStateException("replaced"); }
        if (why != null) { stop(c); throw new IllegalStateException(why); }
    }

    /** Takes the VPN down. Some versions of Android refuse the ordinary request and leave the VPN on; removing the profile always works. */
    static void stop(Context c) {
        VpnManager m = manager(c);
        try { m.stopProvisionedVpnProfile(); } catch (Exception ignored) { }
        try { m.deleteProvisionedVpnProfile(); } catch (Exception ignored) { }
        try { waitFor(() -> TunnelService.running || !up(c), 4000); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
    }
}
