package ac.accountor.traverse;

import static org.junit.Assert.*;

import android.app.Instrumentation;
import android.content.Context;
import android.content.Intent;
import android.util.Log;
import android.view.accessibility.AccessibilityNodeInfo;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.util.List;
import org.junit.Test;
import org.junit.runner.RunWith;

/** The app updates itself from a local server, and sets a fake location. Run by .github/workflows/updates.yml. */
@RunWith(AndroidJUnit4.class)
public class UpdateTest {
    static void say(String s) { Log.i("UPTEST", s); }
    static Instrumentation i() { return InstrumentationRegistry.getInstrumentation(); }
    static Context c() { return i().getTargetContext(); }

    @Test
    public void update() throws Exception {
        i().startActivitySync(new Intent(c(), MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        String base = InstrumentationRegistry.getArguments().getString("base");
        Updater.prefs(c()).edit().putString("sources", "[\"" + base + "forged/\"]").commit();
        Updater.check(c());
        say("forged list: " + Updater.state + " " + Updater.version);
        assertEquals("", Updater.version);
        Updater.prefs(c()).edit().putString("sources", "[\"" + base + "forged/\",\"" + base + "app/\"]").commit();
        Updater.check(c());
        say("now " + Updater.installed(c()) + ", offered " + Updater.version + " " + Updater.state);
        assertEquals(Updater.FOUND, Updater.state);
        assertTrue(Updater.download(c()));
        say("downloaded " + Updater.percent + "%");
        if (!Updater.allowed(c())) { // what the person's one tap on "Allow from this source" does
            say("not allowed yet");
            i().getUiAutomation().executeShellCommand("appops set " + c().getPackageName() + " REQUEST_INSTALL_PACKAGES allow").close();
            Thread.sleep(1500);
            assertTrue(Updater.allowed(c()));
        }
        Updater.install(c());
        for (int n = 0; n < 60; n++) { // Android ends this process when the new version is in place
            Thread.sleep(500);
            AccessibilityNodeInfo r = i().getUiAutomation().getRootInActiveWindow();
            if (r == null) continue;
            List<AccessibilityNodeInfo> l = r.findAccessibilityNodeInfosByViewId("android:id/button1");
            if (l != null) for (AccessibilityNodeInfo b : l) if (b.isEnabled()) { say("Android asks: " + b.getText()); b.performAction(AccessibilityNodeInfo.ACTION_CLICK); Thread.sleep(1500); break; }
        }
        fail("not updated: " + Updater.state + " " + Updater.error);
    }

    @Test
    public void location() throws Exception {
        i().startActivitySync(new Intent(c(), MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        assertTrue(GeoService.allowed(c()));
        GeoService.go(c(), 52.52, 13.405, "Berlin");
        Thread.sleep(9000);
        assertTrue(GeoService.running);
        c().stopService(new Intent(c(), GeoService.class));
        Thread.sleep(3000);
        assertFalse(GeoService.running);
    }

    /** A panel's own certificate is accepted only where its exact fingerprint is known. */
    @Test
    public void pin() throws Exception {
        String pin = InstrumentationRegistry.getArguments().getString("pin");
        assertEquals(200, ask(pin));
        assertEquals(0, ask(pin.replace(pin.charAt(0), pin.charAt(0) == 'a' ? 'b' : 'a')));
        assertEquals(0, ask(null));
    }

    private static int ask(String pin) throws Exception {
        javax.net.ssl.HttpsURLConnection h = (javax.net.ssl.HttpsURLConnection) new java.net.URL("https://10.0.2.2:8078/").openConnection();
        h.setRequestProperty("Connection", "close");
        if (pin != null) Pin.apply(h, pin);
        try { return h.getResponseCode(); } catch (javax.net.ssl.SSLException e) { return 0; } finally { h.disconnect(); }
    }
}
