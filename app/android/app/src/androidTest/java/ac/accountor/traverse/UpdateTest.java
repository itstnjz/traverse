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
        i().startActivitySync(new Intent(c(), AppActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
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
        i().startActivitySync(new Intent(c(), AppActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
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

    /** The notification appears, disappears when switched off while the VPN goes on, and comes back. */
    @Test
    public void card() throws Exception {
        i().startActivitySync(new Intent(c(), AppActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        i().getUiAutomation().executeShellCommand("appops set " + c().getPackageName() + " ACTIVATE_VPN allow").close();
        Thread.sleep(1500);
        android.net.VpnService.prepare(c());
        String card = new String(android.util.Base64.decode(InstrumentationRegistry.getArguments().getString("card"), 0), "UTF-8");
        Card.set(c(), card);
        TunnelService.config = "{\"log\":{\"loglevel\":\"warning\"},\"inbounds\":[{\"tag\":\"tun\",\"port\":0,\"protocol\":\"tun\",\"settings\":{\"name\":\"xray0\",\"mtu\":9000}}],\"outbounds\":[{\"protocol\":\"freedom\"}]}";
        androidx.core.content.ContextCompat.startForegroundService(c(), new Intent(c(), TunnelService.class).setAction(TunnelService.START));
        for (int n = 0; n < 60 && !TunnelService.running; n++) Thread.sleep(250);
        assertTrue(TunnelService.running);
        android.app.NotificationManager m = c().getSystemService(android.app.NotificationManager.class);
        Card.set(c(), card.replace("\"note\":true", "\"note\":false"));
        TunnelService.self.note();
        i().getUiAutomation().performGlobalAction(android.accessibilityservice.AccessibilityService.GLOBAL_ACTION_HOME);
        Thread.sleep(75000); // longer than the minute after which Android ends idle services
        assertEquals(0, shown(m));
        assertTrue("the VPN ended without its notification", TunnelService.running);
        say("hidden for 75 s in the background, VPN still on");
        for (int n = 0; n < 40; n++) { // switched on and off quickly, off is the last word
            Card.set(c(), n % 2 == 0 ? card : card.replace("\"note\":true", "\"note\":false"));
            TunnelService.self.note();
            Thread.sleep(n * 13 % 90);
        }
        Thread.sleep(6000);
        assertEquals(0, shown(m));
        Card.set(c(), card);
        Card.down = 80.3; Card.up = 42.4;
        TunnelService.self.note();
        Thread.sleep(1500);
        assertEquals(1, shown(m));
        m.cancelAll(); // the note about the update; the VPN's own stays
        TunnelService.self.note();
        say("SHOW");
        Thread.sleep(9000);
        android.accessibilityservice.AccessibilityServiceInfo a = i().getUiAutomation().getServiceInfo();
        a.flags |= android.accessibilityservice.AccessibilityServiceInfo.FLAG_RETRIEVE_INTERACTIVE_WINDOWS | android.accessibilityservice.AccessibilityServiceInfo.FLAG_REPORT_VIEW_IDS;
        i().getUiAutomation().setServiceInfo(a);
        for (android.view.accessibility.AccessibilityWindowInfo w : i().getUiAutomation().getWindows()) if (w.getRoot() != null)
            for (AccessibilityNodeInfo n : w.getRoot().findAccessibilityNodeInfosByText("Las Vegas"))
                for (AccessibilityNodeInfo x = n; x != null; x = x.getParent()) if (x.getActionList().contains(AccessibilityNodeInfo.AccessibilityAction.ACTION_EXPAND)) { x.performAction(AccessibilityNodeInfo.ACTION_EXPAND); say("expanded"); break; }
        if (android.os.Build.VERSION.SDK_INT < 35) for (android.view.accessibility.AccessibilityWindowInfo w : i().getUiAutomation().getWindows()) if (w.getRoot() != null)
            for (AccessibilityNodeInfo n : w.getRoot().findAccessibilityNodeInfosByViewId("android:id/expand_button")) { say("button " + n.isClickable()); for (AccessibilityNodeInfo x = n; x != null; x = x.getParent()) if (x.isClickable()) { x.performAction(AccessibilityNodeInfo.ACTION_CLICK); break; } }
        Thread.sleep(12000);
        // The launcher icon follows the colors: always exactly one, and neither the app nor the VPN is stopped by it.
        assertEquals("MainActivity", entry());
        for (String k : new String[]{"emerald", "rose", "sky"}) {
            Icons.want(c(), k); Icons.apply(c()); Thread.sleep(4000);
            assertEquals(k.equals("sky") ? "MainActivity" : "Icon_" + k, entry());
            android.graphics.drawable.Drawable d = c().getPackageManager().getActivityIcon(c().getPackageManager().getLaunchIntentForPackage(c().getPackageName()));
            android.graphics.Bitmap b = android.graphics.Bitmap.createBitmap(80, 80, android.graphics.Bitmap.Config.ARGB_8888); d.setBounds(0, 0, 80, 80); d.draw(new android.graphics.Canvas(b));
            java.io.ByteArrayOutputStream o = new java.io.ByteArrayOutputStream(); b.compress(android.graphics.Bitmap.CompressFormat.WEBP, 70, o);
            android.util.Log.i("UPICON", k + " " + android.util.Base64.encodeToString(o.toByteArray(), android.util.Base64.NO_WRAP));
            assertTrue("the icon stopped the VPN", TunnelService.running);
        }
        c().startActivity(c().getPackageManager().getLaunchIntentForPackage(c().getPackageName()).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        Thread.sleep(2000);
        say("icons follow the colors");
        c().startService(new Intent(c(), TunnelService.class).setAction(TunnelService.STOP));
        Thread.sleep(3000);
        assertFalse(TunnelService.running);
        assertEquals(0, shown(m));
        // Stopped and started in a hurry, as when a setting and a location are changed: the last request counts.
        for (int n = 0; n < 14; n++) {
            c().startService(new Intent(c(), TunnelService.class).setAction(TunnelService.STOP));
            Thread.sleep(n * 17 % 60);
            androidx.core.content.ContextCompat.startForegroundService(c(), new Intent(c(), TunnelService.class).setAction(TunnelService.START));
            Thread.sleep(n * 37 % 400);
        }
        Thread.sleep(4000);
        assertTrue("a stop ended the start that came after it", TunnelService.running);
        say("stopped and started in a hurry");
        c().startService(new Intent(c(), TunnelService.class).setAction(TunnelService.STOP));
        Thread.sleep(3000);
        assertFalse(TunnelService.running);
    }

    private static android.app.Notification told(android.app.NotificationManager m) { return java.util.Arrays.stream(m.getActiveNotifications()).filter((x) -> x.getId() == 5).map((x) -> x.getNotification()).findFirst().orElse(null); }
    private static String title(android.app.NotificationManager m) { android.app.Notification n = told(m); return n == null ? "" : String.valueOf(n.extras.getCharSequence("android.title")); }
    private static void until(android.app.NotificationManager m, String want, int seconds) throws Exception { long t0 = System.currentTimeMillis(); while (!title(m).equals(want) && System.currentTimeMillis() - t0 < seconds * 1000L) Thread.sleep(300); assertEquals(want, title(m)); say("alert '" + want + "' after " + (System.currentTimeMillis() - t0) / 1000 + " s"); }
    private static void shell(String s) throws Exception { try (java.io.InputStream in = new android.os.ParcelFileDescriptor.AutoCloseInputStream(i().getUiAutomation().executeShellCommand(s))) { while (in.read() >= 0) { } } }

    /** An interruption is told by itself: no internet, no route that answers, another VPN taking over. Ending it oneself is not. */
    @Test
    public void alerts() throws Exception {
        AppActivity a = (AppActivity) i().startActivitySync(new Intent(c(), AppActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        Thread.sleep(3000);
        js(a, "localStorage.clear();location.reload();1"); // without a subscription the app itself keeps out of this
        Thread.sleep(5000);
        shell("appops set " + c().getPackageName() + " ACTIVATE_VPN allow");
        Thread.sleep(1500);
        android.net.VpnService.prepare(c());
        Card.set(c(), "{\"note\":true,\"alert\":true,\"st\":\"on\",\"title\":\"Test\",\"colors\":{},\"words\":{\"net\":\"No internet\",\"net2\":\"n\",\"drop\":\"Interrupted\",\"drop2\":\"d\",\"end\":\"Ended\",\"end2\":\"e\"}}");
        java.util.concurrent.atomic.AtomicBoolean shut = new java.util.concurrent.atomic.AtomicBoolean();
        java.net.ServerSocket site = new java.net.ServerSocket(0, 50, java.net.InetAddress.getByName("127.0.0.1")); // what the routes are measured with
        new Thread(() -> { while (true) try (java.net.Socket x = site.accept()) { if (shut.get()) continue; x.getInputStream().read(new byte[2000]); x.getOutputStream().write("HTTP/1.1 204 No Content\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".getBytes()); } catch (Exception e) { return; } }).start();
        java.net.ServerSocket f = new java.net.ServerSocket(0); int port = f.getLocalPort(); f.close(); VpnPlugin.metricsPort = port;
        TunnelService.config = "{\"log\":{\"loglevel\":\"warning\"},\"stats\":{},\"policy\":{\"system\":{\"statsOutboundUplink\":true,\"statsOutboundDownlink\":true}},\"metrics\":{\"tag\":\"m\",\"listen\":\"127.0.0.1:" + port + "\"},\"observatory\":{\"subjectSelector\":[\"px-\"],\"probeUrl\":\"http://127.0.0.1:" + site.getLocalPort() + "/\",\"probeInterval\":\"2s\"},\"inbounds\":[{\"tag\":\"tun\",\"port\":0,\"protocol\":\"tun\",\"settings\":{\"name\":\"xray0\",\"mtu\":9000}}],\"outbounds\":[{\"tag\":\"px-0\",\"protocol\":\"freedom\"}]}";
        android.app.NotificationManager m = c().getSystemService(android.app.NotificationManager.class);
        TunnelService.fresh(c());
        androidx.core.content.ContextCompat.startForegroundService(c(), new Intent(c(), TunnelService.class).setAction(TunnelService.START));
        for (int n = 0; n < 60 && !TunnelService.running; n++) Thread.sleep(250);
        Thread.sleep(12000);
        assertEquals("", title(m));
        shut.set(true); until(m, "Interrupted", 40); shut.set(false); until(m, "", 40);
        shell("svc wifi disable"); shell("svc data disable"); until(m, "No internet", 40); shell("svc wifi enable"); shell("svc data enable"); until(m, "", 90);
        android.os.Handler h = new android.os.Handler(android.os.Looper.getMainLooper());
        h.post(() -> TunnelService.self.onRevoke()); until(m, "Ended", 15);
        TunnelService.fresh(c()); until(m, "", 5); // Android takes a moment to remove it
        androidx.core.content.ContextCompat.startForegroundService(c(), new Intent(c(), TunnelService.class).setAction(TunnelService.START));
        Thread.sleep(12000); assertTrue(TunnelService.running);
        c().startService(new Intent(c(), TunnelService.class).setAction(TunnelService.STOP)); Thread.sleep(4000);
        assertFalse(TunnelService.running); assertEquals("", title(m));
        site.close();
    }

    /** The home screen on this phone's own graphics: the planet is drawn, turns, and nothing in its programs is refused. */
    @Test
    public void globe() throws Exception {
        AppActivity a = (AppActivity) i().startActivitySync(new Intent(c(), AppActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        Thread.sleep(4000);
        js(a, "localStorage.setItem('tv-sub',JSON.stringify({url:'',servers:[],mine:['vless://bbe44117-15ee-4d33-a6ff-31efc106ba0e@203.0.113.9:443?security=reality&pbk=K&sid=a&sni=a.com&type=tcp#US'],title:'',used:0,total:0,expire:0,hours:1e6,at:Date.now(),app:2}));localStorage.setItem('tv-palette',JSON.stringify({light:'sky',dark:'midnight',icon:'sky'}));localStorage.setItem('tv-theme',JSON.stringify('dark'));location.reload();1");
        Thread.sleep(8000);
        long t0 = System.currentTimeMillis();
        for (int n = 0; n < 40 && !js(a, "(document.querySelector('.globe')||{dataset:{}}).dataset.map||''").contains("shown"); n++) Thread.sleep(1500);
        say("globe: map after " + (System.currentTimeMillis() - t0 + 8000) + " ms at most");
        String r = js(a, "(()=>{const c=document.querySelector('.globe .ball'),g=c&&!globalThis.oldEngine&&c.getContext('webgl2');if(!g)return (c?'fallback ':'no canvas ')+(globalThis.oldEngine?'false':!!document.createElement('canvas').getContext('webgl2'))+' '+navigator.userAgent.match(/Chrome.[0-9]+/)+' '+document.body.innerText.slice(0,80);const x=document.createElement('canvas');x.width=x.height=60;const d=x.getContext('2d');return 'webgl2 '+g.getParameter(g.MAX_TEXTURE_SIZE)+' '+g.getError()+' '+c.width+'x'+c.height+' map:'+(c.parentNode.dataset.map||'loading')+' mem:'+navigator.deviceMemory})()");
        say("globe: " + r);
        android.graphics.Bitmap b = i().getUiAutomation().takeScreenshot();
        android.graphics.Bitmap q = android.graphics.Bitmap.createScaledBitmap(b, 270, 270 * b.getHeight() / b.getWidth(), true); java.io.ByteArrayOutputStream o = new java.io.ByteArrayOutputStream();
        q.compress(android.graphics.Bitmap.CompressFormat.JPEG, 70, o); String t = android.util.Base64.encodeToString(o.toByteArray(), android.util.Base64.NO_WRAP);
        for (int n = 0; n * 3000 < t.length(); n++) Log.i("UPGLOBE", n + " " + t.substring(n * 3000, Math.min(t.length(), n * 3000 + 3000)));
        assertTrue(r, r.contains("webgl2") && r.contains(" 0 ") || r.contains("fallback false")); // an old web engine without WebGL 2 shows the simple picture
    }

    private static String js(AppActivity a, String code) throws Exception {
        java.util.concurrent.SynchronousQueue<String> got = new java.util.concurrent.SynchronousQueue<>();
        a.runOnUiThread(() -> a.getBridge().getWebView().evaluateJavascript(code, v -> new Thread(() -> { try { got.put(String.valueOf(v)); } catch (InterruptedException ignored) { } }).start()));
        String v = got.poll(15, java.util.concurrent.TimeUnit.SECONDS);
        return v == null ? "no answer" : v;
    }

    private static String entry() {
        java.util.List<android.content.pm.ResolveInfo> l = c().getPackageManager().queryIntentActivities(new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER).setPackage(c().getPackageName()), 0);
        assertEquals(1, l.size());
        return l.get(0).activityInfo.name.replaceAll(".*\\.", "");
    }

    private static long shown(android.app.NotificationManager m) { return java.util.Arrays.stream(m.getActiveNotifications()).filter(n -> n.getId() == 1).count(); }
}
