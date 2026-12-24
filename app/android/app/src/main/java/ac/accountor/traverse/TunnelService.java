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
        last = id; // what is still waiting for an older request is skipped
        if (START.equals(action)) {
            show(); // Android requires the notification within a few seconds
            work.execute(() -> begin(id));
        } else {
            work.execute(() -> end(null, id));
        }
        return START_NOT_STICKY;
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
    synchronized void note() { // one at a time: the last one in always sees the newest choice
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
                if (best > 0) Card.ping = best;
                if (was > 0 && now > was) {
                    Card.up = Math.max(0, up - lastUp) * 8 / 1000.0 / (now - was);
                    Card.down = Math.max(0, down - lastDown) * 8 / 1000.0 / (now - was);
                    synchronized (this) { if (clock != null && running && Card.wanted(this)) Card.post(this, true, title); }
                }
                was = now; lastUp = up; lastDown = down;
            } catch (Exception ignored) { }
        }, 0, 2, java.util.concurrent.TimeUnit.SECONDS);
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
            // Only IPv4 is configured. Android then blocks IPv6 while the VPN is on, so nothing leaks around it.
            Builder b = new Builder().setSession("Traverse").setMtu(9000).addAddress("172.19.0.1", 30).addRoute("0.0.0.0", 0).addDnsServer("1.1.1.1").addDnsServer("8.8.8.8");
            if (ipv6) b.addAddress("fdfe:dcba:9876::1", 126).addRoute("::", 0);
            if (Build.VERSION.SDK_INT >= 29) b.setMetered(false);
            org.json.JSONArray list = new org.json.JSONArray(apps);
            if ("only".equals(appsMode) && list.length() > 0) { // only the chosen apps use the VPN; Traverse itself is never among them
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
            core.startLoop(config, tun.getFd());
            follow();
            running = true;
            since = System.currentTimeMillis();
            self = this;
            note();
            tell(true, null);
        } catch (Exception e) {
            end(e.getMessage() == null ? e.toString() : e.getMessage(), id);
        }
    }

    /** Tells Android which real network carries the tunnel, so switching between Wi-Fi and mobile data is quick. */
    private void follow() {
        if (network != null) return;
        network = new ConnectivityManager.NetworkCallback() {
            @Override public void onAvailable(Network n) { setUnderlyingNetworks(new Network[] {n}); }
            @Override public void onLost(Network n) { setUnderlyingNetworks(null); }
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
        running = false;
        self = null;
        quiet();
        if (id != last) return; // a newer request has come in the meantime, and it is not told that it stopped
        stopForeground(STOP_FOREGROUND_REMOVE);
        stopSelfResult(id);
        tell(false, error);
    }

    private static void tell(boolean on, String error) {
        Listener l = listener;
        if (l != null) l.changed(on, error);
    }

    /** Android may say that another VPN took over just after this service was destroyed; there is nothing left to do then. */
    @Override public void onRevoke() {
        try { work.execute(() -> end(null, last)); } catch (java.util.concurrent.RejectedExecutionException ignored) { }
    }
    @Override public void onDestroy() { work.execute(this::release); work.shutdown(); super.onDestroy(); }
}
