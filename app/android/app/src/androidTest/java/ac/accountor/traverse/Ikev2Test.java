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

    static Context c() { return InstrumentationRegistry.getInstrumentation().getTargetContext(); }

    /** Presses OK in Android's question, as a person would. */
    static void allow(android.content.Intent ask) throws Exception {
        android.app.Instrumentation i = InstrumentationRegistry.getInstrumentation();
        // Not startActivitySync: it waits until nothing on the screen moves, and the app's planet always does.
        c().startActivity(new android.content.Intent(c(), AppActivity.class).addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK));
        android.app.Activity[] at = new android.app.Activity[1];
        for (int n = 0; n < 60 && at[0] == null; n++) {
            Thread.sleep(500);
            i.runOnMainSync(() -> { for (android.app.Activity x : androidx.test.runner.lifecycle.ActivityLifecycleMonitorRegistry.getInstance().getActivitiesInStage(androidx.test.runner.lifecycle.Stage.RESUMED)) at[0] = x; });
        }
        android.app.Activity a = at[0];
        assertNotNull("the app did not open", a);
        i.runOnMainSync(() -> a.startActivityForResult(ask, 77));
        for (int n = 0; n < 40; n++) {
            Thread.sleep(500);
            android.view.accessibility.AccessibilityNodeInfo root = i.getUiAutomation().getRootInActiveWindow();
            if (root == null) continue;
            for (android.view.accessibility.AccessibilityNodeInfo b : root.findAccessibilityNodeInfosByViewId("android:id/button1")) if (b.performAction(android.view.accessibility.AccessibilityNodeInfo.ACTION_CLICK)) { say("allowed"); Thread.sleep(1500); return; }
        }
        say("no question seen");
    }

    /** What the app is tied to: Android ends it together with the owner of any provider in this list. */
    static void links() throws Exception {
        java.util.Scanner w = new java.util.Scanner(new android.os.ParcelFileDescriptor.AutoCloseInputStream(InstrumentationRegistry.getInstrumentation().getUiAutomation().executeShellCommand("dumpsys activity processes " + c().getPackageName()))).useDelimiter("\\A");
        boolean in = false;
        for (String x : (w.hasNext() ? w.next() : "").split("\n")) {
            if (x.contains("Connected Providers")) in = true; else if (in && !x.trim().startsWith("-")) in = false;
            if (in) say("  tied: " + x.trim());
        }
    }

    static void provision(Bundle a, String pass) throws Exception {
        android.content.Intent ask = Ikev2.provision(c(), a.getString("host"), a.getString("login"), pass, a.getString("ca"));
        if (ask != null) allow(ask);
    }

    static void xray() throws Exception {
        android.content.Intent ask = android.net.VpnService.prepare(c());
        if (ask != null) allow(ask);
        TunnelService.config = "{\"log\":{\"loglevel\":\"warning\"},\"inbounds\":[{\"tag\":\"tun\",\"port\":0,\"protocol\":\"tun\",\"settings\":{\"name\":\"xray0\",\"mtu\":9000}}],\"outbounds\":[{\"protocol\":\"freedom\"}]}";
        androidx.core.content.ContextCompat.startForegroundService(c(), new android.content.Intent(c(), TunnelService.class).setAction(TunnelService.START));
        assertTrue("Xray's VPN did not start", Ikev2.waitFor(() -> TunnelService.running, 15000));
        say("xray running, vpn=" + up(c()));
    }

    static void traffic(String when) throws Exception {
        net(c());
        assertTrue(when + ": no names or no internet", get("https://www.gstatic.com/generate_204") >= 0);
        assertEquals(when + ": download", 5000000, get("https://speed.cloudflare.com/__down?bytes=5000000"));
    }

    static void online(String when) throws Exception {
        Thread.sleep(1000); net(c());
        assertFalse(when + ": a VPN is still on", up(c()));
        assertTrue(when + ": the phone is offline", get("https://www.gstatic.com/generate_204") >= 0);
    }

    @Test
    public void realTraffic() throws Exception {
        Bundle a = InstrumentationRegistry.getArguments();
        assertTrue("the emulator is offline", Ikev2.waitFor(() -> Ikev2.online(4000), 60000)); Thread.sleep(3000);
        provision(a, a.getString("pass"));
        say("== connect"); long t = System.currentTimeMillis(); Ikev2.connect(c(), () -> true); say("connected in " + (System.currentTimeMillis() - t) + " ms"); traffic("first");
        say("== stop"); Ikev2.stop(c()); online("after stop");
        say("== again"); provision(a, a.getString("pass")); Ikev2.connect(c(), () -> true); traffic("again");
        links();
        say("== the other protocol while IKEv2 is on"); Ikev2.stop(c()); xray();
        say("== back to IKEv2 while the other is on"); provision(a, a.getString("pass")); Ikev2.connect(c(), () -> true); Thread.sleep(4000); traffic("switched");
        Ikev2.stop(c()); online("after switching");
        links();
        say("== wrong password"); provision(a, "wrong");
        try { Ikev2.connect(c(), () -> true); fail("a wrong password was accepted"); } catch (IllegalStateException e) { say("refused: " + e.getMessage()); }
        online("after a wrong password");
        say("== the server lets nothing through"); // the script blocks forwarding when it reads this line
        Thread.sleep(15000); provision(a, a.getString("pass"));
        try { Ikev2.connect(c(), () -> true); fail("a dead VPN counted as connected"); } catch (IllegalStateException e) { say("noticed: " + e.getMessage()); }
        online("after a dead VPN");
        // Android ends an app together with Google Play services if it uses anything of theirs.
        links();
        say("== done");
    }
}
