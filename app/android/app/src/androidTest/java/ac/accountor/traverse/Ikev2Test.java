package ac.accountor.traverse;

import static org.junit.Assert.*;

import android.content.Context;
import android.net.ConnectivityManager;
import android.net.LinkProperties;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.os.Bundle;
import android.util.Log;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import org.junit.Test;
import org.junit.runner.RunWith;

/** Connects to a real server with the app's own code and moves real traffic. Run by .github/workflows/ikev2-android.yml. */
@RunWith(AndroidJUnit4.class)
public class Ikev2Test {
    static void say(String s) { Log.i("IKETEST", s); }

    static long get(String url) {
        long t = System.currentTimeMillis();
        try {
            HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
            c.setConnectTimeout(8000); c.setReadTimeout(8000); c.setUseCaches(false);
            long n = 0; int r; byte[] b = new byte[65536];
            int code = c.getResponseCode();
            try (InputStream in = c.getInputStream()) { while ((r = in.read(b)) > 0) n += r; } catch (Exception e) { say("  body: " + e); n = -1; }
            say("  " + url + " -> " + code + ", " + n + " bytes, " + (System.currentTimeMillis() - t) + " ms");
            return n;
        } catch (Exception e) { say("  " + url + " -> " + e + ", " + (System.currentTimeMillis() - t) + " ms"); return -1; }
    }

    static void net(Context c) {
        ConnectivityManager cm = (ConnectivityManager) c.getSystemService(Context.CONNECTIVITY_SERVICE);
        Network n = cm.getActiveNetwork(); NetworkCapabilities k = cm.getNetworkCapabilities(n); LinkProperties l = cm.getLinkProperties(n);
        say("active " + n + " vpn=" + (k != null && k.hasTransport(NetworkCapabilities.TRANSPORT_VPN)) + " validated=" + (k != null && k.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)) + " " + l);
    }

    static boolean up(Context c) {
        ConnectivityManager cm = (ConnectivityManager) c.getSystemService(Context.CONNECTIVITY_SERVICE);
        NetworkCapabilities k = cm.getNetworkCapabilities(cm.getActiveNetwork());
        return k != null && k.hasTransport(NetworkCapabilities.TRANSPORT_VPN);
    }

    @Test
    public void realTraffic() throws Exception {
        Context c = InstrumentationRegistry.getInstrumentation().getTargetContext(); Bundle a = InstrumentationRegistry.getArguments();
        say("before"); net(c); get("http://1.1.1.1/cdn-cgi/trace"); get("https://www.gstatic.com/generate_204");
        assertNull("Android still asks for permission", Ikev2.provision(c, a.getString("host"), a.getString("login"), a.getString("pass"), a.getString("ca")));
        Ikev2.manager(c).startProvisionedVpnProfile();
        long t = System.currentTimeMillis(); while (!up(c) && System.currentTimeMillis() - t < 40000) Thread.sleep(200);
        say("vpn up=" + up(c) + " after " + (System.currentTimeMillis() - t) + " ms"); net(c);
        long ip = -1, name = -1, big = -1;
        for (int i = 0; i < 4 && big < 5000000; i++) { Thread.sleep(2000); net(c); ip = get("http://1.1.1.1/cdn-cgi/trace"); name = get("https://www.gstatic.com/generate_204"); big = get("https://speed.cloudflare.com/__down?bytes=5000000"); }
        boolean was = up(c); Ikev2.manager(c).stopProvisionedVpnProfile(); Thread.sleep(3000); say("stopped"); net(c); long after = get("https://www.gstatic.com/generate_204");
        assertTrue("no VPN", was); assertTrue("no address", ip > 0); assertTrue("no names", name >= 0); assertEquals("download", 5000000, big); assertTrue("network does not come back", after >= 0);
    }
}
