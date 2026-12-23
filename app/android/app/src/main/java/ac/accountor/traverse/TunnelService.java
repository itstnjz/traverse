package ac.accountor.traverse;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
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
import androidx.core.app.NotificationCompat;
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
        if (START.equals(action)) {
            show(); // Android requires the notification within a few seconds
            work.execute(this::begin);
        } else {
            work.execute(() -> end(null));
        }
        return START_NOT_STICKY;
    }

    private void show() {
        NotificationManager m = getSystemService(NotificationManager.class);
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel c = new NotificationChannel("vpn", "VPN", NotificationManager.IMPORTANCE_LOW);
            c.setShowBadge(false);
            m.createNotificationChannel(c);
        }
        int f = PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT;
        PendingIntent open = PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class), f);
        PendingIntent stop = PendingIntent.getService(this, 1, new Intent(this, TunnelService.class).setAction(STOP), f);
        Notification n = new NotificationCompat.Builder(this, "vpn").setSmallIcon(R.drawable.ic_stat).setContentTitle("Traverse").setContentText(title)
            .setOngoing(true).setShowWhen(false).setContentIntent(open).addAction(0, getString(R.string.disconnect), stop).build();
        if (Build.VERSION.SDK_INT >= 34) startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
        else startForeground(1, n);
    }

    private void begin() {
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
            tell(true, null);
        } catch (Exception e) {
            end(e.getMessage() == null ? e.toString() : e.getMessage());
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

    private void end(String error) {
        release();
        if (network != null) {
            try { getSystemService(ConnectivityManager.class).unregisterNetworkCallback(network); } catch (RuntimeException ignored) { }
            network = null;
        }
        running = false;
        stopForeground(STOP_FOREGROUND_REMOVE);
        stopSelf();
        tell(false, error);
    }

    private static void tell(boolean on, String error) {
        Listener l = listener;
        if (l != null) l.changed(on, error);
    }

    /** Android may say that another VPN took over just after this service was destroyed; there is nothing left to do then. */
    @Override public void onRevoke() {
        try { work.execute(() -> end(null)); } catch (java.util.concurrent.RejectedExecutionException ignored) { }
    }
    @Override public void onDestroy() { work.execute(this::release); work.shutdown(); super.onDestroy(); }
}
