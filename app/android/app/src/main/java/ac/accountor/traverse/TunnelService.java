package ac.accountor.traverse;

import android.app.Notification;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkRequest;
import android.net.VpnService;
import android.os.Build;
import android.os.ParcelFileDescriptor;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import libv2ray.CoreCallbackHandler;
import libv2ray.CoreController;
import libv2ray.Libv2ray;

/** The VPN itself: hands all of the phone's traffic to Xray through a TUN interface. */
public class TunnelService extends VpnService {
    interface Listener { void changed(boolean running, String error); }

    static final String START = "start", STOP = "stop";
    static volatile boolean running;
    static volatile long since;
    static volatile boolean own; // only for this app's own requests, see support.js: Xray runs, but there is no VPN
    static volatile String config, title = "", appsMode = "off", apps = "[]";
    static volatile boolean ipv6;
    static volatile Listener listener;
    private static boolean ready;

    private final ExecutorService work = Executors.newSingleThreadExecutor();
    private ParcelFileDescriptor tun;
    private CoreController core;
    private ConnectivityManager.NetworkCallback network;

    private final CoreCallbackHandler events = new CoreCallbackHandler() {
        @Override public long startup() { return 0; }
        @Override public long shutdown() { return 0; }
        @Override public long onEmitStatus(long code, String text) { return 0; }
    };

    @Override
    public int onStartCommand(Intent intent, int flags, int id) {
        String action = intent == null ? STOP : intent.getAction();
        // Android ended the app while the VPN was on, and Keeper started it again: go on as before.
        boolean back = START.equals(action) && intent.getBooleanExtra("back", false);
        if (back && running) return START_NOT_STICKY;
        if (back) own = false;
        if (back && !recall()) action = STOP;
        if (START.equals(action)) starts++;
        else { worked = false; Card.warn(this, ""); } // the person ended it, so there is nothing to tell
        last = id; // what is still waiting for an older request is skipped
        if (START.equals(action)) {
            try { show(); } catch (RuntimeException e) { if (!back) throw e; } // Android requires the notification within a few seconds
            work.execute(() -> { if (!back && !own) remember(); begin(id); });
        } else {
            work.execute(() -> end(null, id));
        }
        return START_NOT_STICKY;
    }

    private final android.os.Binder life = new android.os.Binder();
    private boolean held;
    private final android.content.ServiceConnection hold = new android.content.ServiceConnection() {
        @Override public void onServiceConnected(android.content.ComponentName n, android.os.IBinder b) { }
        @Override public void onServiceDisconnected(android.content.ComponentName n) { }
    };

    private void keep(boolean on) {
        if (on == held) return;
        held = on;
        android.os.Bundle b = new android.os.Bundle();
        b.putBinder(Keeper.LIFE, life);
        try {
            if (on) bindService(new Intent(this, Keeper.class).putExtras(b), hold, BIND_AUTO_CREATE | BIND_IMPORTANT);
            else unbindService(hold);
        } catch (RuntimeException ignored) { }
    }

    /** What this connection was started with, for the case that Android ends the app. Readable by this app only. */
    private void remember() {
        try (java.io.FileOutputStream o = new java.io.FileOutputStream(Keeper.kept(this))) {
            o.write(new org.json.JSONObject().put("config", config).put("title", title).put("appsMode", appsMode).put("apps", apps).put("ipv6", ipv6).toString().getBytes("UTF-8"));
        } catch (Exception ignored) { }
    }

    private boolean recall() {
        try (java.io.FileInputStream i = new java.io.FileInputStream(Keeper.kept(this))) {
            java.util.Scanner s = new java.util.Scanner(i, "UTF-8").useDelimiter("\\A");
            org.json.JSONObject o = new org.json.JSONObject(s.next());
            if (VpnService.prepare(this) != null) return false; // another VPN is in use now
            android.content.SharedPreferences p = getSharedPreferences("back", MODE_PRIVATE);
            long now = System.currentTimeMillis(), from = p.getLong("from", 0);
            int n = now - from < 300000 && now >= from ? p.getInt("n", 0) + 1 : 1;
            p.edit().putInt("n", n).putLong("from", n == 1 ? now : from).commit();
            if (n > 4) { Keeper.kept(this).delete(); return false; } // it keeps ending, so something else is wrong
            config = o.getString("config"); title = o.optString("title"); appsMode = o.optString("appsMode", "off"); apps = o.optString("apps", "[]"); ipv6 = o.optBoolean("ipv6");
            return true;
        } catch (Exception e) { return false; }
    }

    private void show() {
        Notification n = Card.build(this, true, title);
        if (Build.VERSION.SDK_INT >= 34) startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
        else startForeground(1, n);
    }

    /**
     * Follows the person's choice. Without a notification the VPN simply goes on: Android itself keeps an app alive whose VPN
     * is in use.
     */
    synchronized void note() { // one at a time, so that the last one in always sees the newest choice
        if (!running) return;
        if (Card.wanted(this)) { show(); count(); return; }
        quiet();
        stopForeground(STOP_FOREGROUND_REMOVE);
        new android.os.Handler(android.os.Looper.getMainLooper()).postDelayed(() -> { // one that Android was still putting up
            if (!Card.wanted(this)) getSystemService(android.app.NotificationManager.class).cancel(1);
        }, 1500);
    }

    private volatile int last;
    static volatile TunnelService self;
    private java.util.concurrent.ScheduledExecutorService clock;
    private long was = 0, lastUp, lastDown;

    /** Speeds for the notification, only while the screen is on. */
    private synchronized void count() {
        if (clock != null) return;
        clock = Executors.newSingleThreadScheduledExecutor();
        was = 0;
        clock.scheduleWithFixedDelay(() -> {
            try {
                if (!running || !getSystemService(android.os.PowerManager.class).isInteractive()) { was = 0; return; }
                org.json.JSONObject m = new org.json.JSONObject(VpnPlugin.vars()), o = m.getJSONObject("stats").getJSONObject("outbound"), q = m.optJSONObject("observatory");
                long up = 0, down = 0, now = android.os.SystemClock.elapsedRealtime(), best = 0;
                for (java.util.Iterator<String> i = o.keys(); i.hasNext(); ) {
                    String k = i.next();
                    if (k.startsWith("px-") || k.startsWith("bk-")) { up += o.getJSONObject(k).optLong("uplink"); down += o.getJSONObject(k).optLong("downlink"); }
                }
                if (q != null) for (java.util.Iterator<String> i = q.keys(); i.hasNext(); ) {
                    org.json.JSONObject x = q.getJSONObject(i.next());
                    long d = x.optBoolean("alive") ? x.optLong("delay") : 0;
                    if (d > 0 && (best == 0 || d < best)) best = d;
                }
                if (best > 0 && Card.data.optLong("ms") <= 0) Card.ping = best; // the app tells the ping that it shows itself
                if (was > 0 && now > was) {
                    Card.up = Math.max(0, up - lastUp) * 8 / 1000.0 / (now - was);
                    Card.down = Math.max(0, down - lastDown) * 8 / 1000.0 / (now - was);
                    synchronized (this) { if (clock != null && running && Card.wanted(this)) Card.post(this, true, title); }
                }
                was = now; lastUp = up; lastDown = down;
            } catch (Exception ignored) { }
        }, 0, 2, java.util.concurrent.TimeUnit.SECONDS);
    }

    private java.util.concurrent.ScheduledExecutorService guard;
    private volatile long offline;

    /**
     * Watches whether the connection still works, also while the app is closed: no network at all, or no route that answers.
     * The app looks for another route by itself; here the person is told, and told no longer once it works again.
     */
    private synchronized void watch() {
        if (guard != null) return;
        guard = Executors.newSingleThreadScheduledExecutor();
        long[] s = {0, 0}; // since when no route answers; what had come in by then
        guard.scheduleWithFixedDelay(() -> {
            try {
                long now = android.os.SystemClock.elapsedRealtime();
                if (!running) { s[0] = 0; return; }
                if (offline > 0) { s[0] = 0; if (now - offline > 5000) Card.warn(this, "net"); return; }
                org.json.JSONObject m = new org.json.JSONObject(VpnPlugin.vars()), q = m.optJSONObject("observatory"), o = m.getJSONObject("stats").getJSONObject("outbound");
                boolean alive = false; long in = 0;
                if (q != null) for (java.util.Iterator<String> i = q.keys(); i.hasNext(); ) alive |= q.getJSONObject(i.next()).optBoolean("alive");
                for (java.util.Iterator<String> i = o.keys(); i.hasNext(); ) { String k = i.next(); if (k.startsWith("px-") || k.startsWith("bk-")) in += o.getJSONObject(k).optLong("downlink"); }
                if (alive) { worked = true; s[0] = 0; Card.warn(this, ""); return; }
                if (!worked || q == null || q.length() == 0) return; // still being tried for the first time
                if (s[0] == 0 || in - s[1] > 20000) { s[0] = now; s[1] = in; return; }
                if (now - s[0] > (config != null && config.contains("onion.accline") ? 45000 : 4500)) Card.warn(this, "drop");
            } catch (Exception ignored) { }
        }, 3, 3, java.util.concurrent.TimeUnit.SECONDS);
    }

    private static volatile int starts;
    private static volatile boolean worked; // a route has answered since the person asked to connect

    /** The person asked for a connection, so nothing counts as a drop until it has worked once. */
    static void fresh(android.content.Context c) { worked = false; Card.warn(c, ""); }

    private synchronized void rest() {
        if (guard != null) guard.shutdownNow();
        guard = null;
    }

    private synchronized void quiet() {
        if (clock != null) clock.shutdownNow();
        clock = null;
        Card.up = Card.down = 0;
    }

    private void begin(int id) {
        if (id != last) return;
        try {
            release();
            if (!ready) {
                go.Seq.setContext(getApplicationContext());
                Libv2ray.initCoreEnv(getFilesDir().getAbsolutePath(), "");
                ready = true;
            }
            org.json.JSONObject conf = new org.json.JSONObject(config);
            org.json.JSONArray side = conf.optJSONArray("side");
            conf.remove("side");
            String xray = side == null ? config : conf.toString();
            try { Side.start(this, side); } catch (Exception e) { android.util.Log.w("AcclineVPN", "side: " + e.getMessage()); } // the other servers of the same try go on without it
            if (own) {
                core = Libv2ray.newCoreController(events);
                core.startLoop(xray, 0);
                running = true;
                since = System.currentTimeMillis();
                self = this;
                tell(true, null);
                return;
            }
            // Only IPv4 is configured. Android then blocks IPv6 while the VPN is on, so nothing leaks around it.
            Builder b = new Builder().setSession("AcclineVPN").setMtu(9000).addAddress("172.19.0.1", 30).addRoute("0.0.0.0", 0).addDnsServer("1.1.1.1").addDnsServer("8.8.8.8");
            if (ipv6) b.addAddress("fdfe:dcba:9876::1", 126).addRoute("::", 0);
            if (Build.VERSION.SDK_INT >= 29) b.setMetered(false);
            org.json.JSONArray list = new org.json.JSONArray(apps);
            if ("only".equals(appsMode) && list.length() > 0) { // only the chosen apps use the VPN; AcclineVPN itself is never among them
                for (int i = 0; i < list.length(); i++) try { b.addAllowedApplication(list.getString(i)); } catch (PackageManager.NameNotFoundException ignored) { }
            } else {
                try {
                    b.addDisallowedApplication(getPackageName()); // Xray's own connections must not loop back in
                } catch (PackageManager.NameNotFoundException e) {
                    throw new IllegalStateException(e);
                }
                if ("skip".equals(appsMode)) for (int i = 0; i < list.length(); i++) try { b.addDisallowedApplication(list.getString(i)); } catch (PackageManager.NameNotFoundException ignored) { }
            }
            tun = b.establish();
            if (tun == null) throw new IllegalStateException("The VPN permission was withdrawn");
            core = Libv2ray.newCoreController(events);
            core.startLoop(xray, tun.getFd());
            follow();
            running = true;
            since = System.currentTimeMillis();
            self = this;
            keep(true);
            note();
            watch();
            tell(true, null);
        } catch (Exception e) {
            end(e.getMessage() == null ? e.toString() : e.getMessage(), id);
        }
    }

    /** Tells Android which real network carries the tunnel, so switching between Wi-Fi and mobile data is quick. */
    private void follow() {
        if (network != null) return;
        network = new ConnectivityManager.NetworkCallback() {
            @Override public void onAvailable(Network n) { offline = 0; setUnderlyingNetworks(new Network[] {n}); }
            @Override public void onLost(Network n) { offline = android.os.SystemClock.elapsedRealtime(); setUnderlyingNetworks(null); }
        };
        NetworkRequest q = new NetworkRequest.Builder().addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET).addCapability(NetworkCapabilities.NET_CAPABILITY_NOT_VPN).build();
        ConnectivityManager c = getSystemService(ConnectivityManager.class);
        try {
            if (Build.VERSION.SDK_INT >= 31) c.registerBestMatchingNetworkCallback(q, network, new android.os.Handler(android.os.Looper.getMainLooper()));
            else c.requestNetwork(q, network);
        } catch (RuntimeException e) {
            network = null;
        }
    }

    private void release() {
        Side.stop();
        if (core != null) {
            try { core.stopLoop(); } catch (Exception ignored) { }
            core = null;
        }
        if (tun != null) {
            try { tun.close(); } catch (Exception ignored) { }
            tun = null;
        }
    }

    private void end(String error, int id) {
        release();
        if (network != null) {
            try { getSystemService(ConnectivityManager.class).unregisterNetworkCallback(network); } catch (RuntimeException ignored) { }
            network = null;
        }
        boolean was = running && worked;
        running = false;
        self = null;
        quiet();
        rest();
        if (id != last) return; // a newer request has come in the meantime, and it is not told that it stopped
        Keeper.kept(this).delete();
        keep(false);
        stopForeground(STOP_FOREGROUND_REMOVE);
        stopSelfResult(id);
        if (was && (error != null || taken)) { // told only if nothing starts it again right away
            int n = starts;
            android.content.Context c = getApplicationContext();
            new android.os.Handler(android.os.Looper.getMainLooper()).postDelayed(() -> { if (n == starts && !running) Card.warn(c, "end"); }, 2500);
        }
        taken = false;
        offline = 0;
        tell(false, error);
    }

    private static void tell(boolean on, String error) {
        Listener l = listener;
        if (l != null) l.changed(on, error);
    }

    /** Android may say that another VPN took over just after this service was destroyed; there is nothing left to do then. */
    private volatile boolean taken; // another VPN, or the phone's settings, ended this one
    @Override public void onRevoke() {
        taken = true;
        try { work.execute(() -> end(null, last)); } catch (java.util.concurrent.RejectedExecutionException ignored) { }
    }
    @Override public void onDestroy() { Keeper.kept(this).delete(); keep(false); work.execute(this::release); work.shutdown(); super.onDestroy(); }
}
