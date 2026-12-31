package ac.accountor.traverse;

import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.net.ConnectivityManager;
import android.net.LinkProperties;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.VpnManager;
import android.os.Build;
import android.os.IBinder;
import android.os.SystemClock;
import androidx.annotation.RequiresApi;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

/**
 * Stays with Android's own IKEv2 while it is on. That VPN runs without this app, so with the app closed nobody noticed when
 * it ended during a sleep or a change of networks, and Android does not start it again. This does, until the person ends it.
 */
@RequiresApi(30)
public class IkeService extends Service {
    static final String ON = "on", OFF = "off";
    private static volatile boolean wanted;
    private ScheduledExecutorService clock;
    private long gone, next, seen, calm, wall, up;
    private int tries, miss;

    static void set(Context c, boolean on) {
        wanted = on;
        Updater.prefs(c).edit().putBoolean("ike", on).apply();
        Intent i = new Intent(c, IkeService.class);
        try {
            if (on) androidx.core.content.ContextCompat.startForegroundService(c, i.setAction(ON));
            else c.stopService(i);
        } catch (RuntimeException ignored) { }
    }

    @Override public IBinder onBind(Intent i) { return null; }

    @Override
    public int onStartCommand(Intent i, int flags, int id) {
        try {
            if (Build.VERSION.SDK_INT >= 34) startForeground(1, Card.build(this, false, ""), ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
            else startForeground(1, Card.build(this, false, ""));
        } catch (RuntimeException e) { if (i != null) { stopSelf(); return START_NOT_STICKY; } } // started again by Android, it goes on for as long as it may
        // Android tells it when the person switched the VPN off in the phone's settings.
        boolean ended = i != null && VpnManager_EVENT.equals(i.getAction());
        if (ended || !Updater.prefs(this).getBoolean("ike", false)) { finish(); return START_NOT_STICKY; }
        wanted = true;
        if (clock == null) {
            gone = next = calm = 0; tries = miss = 0;
            seen = wall = SystemClock.elapsedRealtime(); up = SystemClock.uptimeMillis();
            clock = Executors.newSingleThreadScheduledExecutor();
            clock.scheduleWithFixedDelay(this::look, 4, 4, TimeUnit.SECONDS);
        }
        return START_STICKY;
    }

    static final String VpnManager_EVENT = "android.net.action.VPN_MANAGER_EVENT";

    private void finish() {
        wanted = false;
        Updater.prefs(this).edit().putBoolean("ike", false).apply();
        stopForeground(STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    /** 1: this VPN is on, 0: none is, -1: another app's. */
    private int state() {
        ConnectivityManager m = getSystemService(ConnectivityManager.class);
        for (Network n : m.getAllNetworks()) {
            NetworkCapabilities c = m.getNetworkCapabilities(n);
            if (c == null || !c.hasTransport(NetworkCapabilities.TRANSPORT_VPN)) continue;
            int o = c.getOwnerUid();
            return o == android.os.Process.myUid() || o == -1 && "ipsec".equals(kind(m.getLinkProperties(n))) ? 1 : -1;
        }
        return 0;
    }
    private static String kind(LinkProperties p) { return p == null || p.getInterfaceName() == null ? "" : p.getInterfaceName().replaceAll("\\d+$", ""); }

    private boolean internet() {
        ConnectivityManager m = getSystemService(ConnectivityManager.class);
        for (Network n : m.getAllNetworks()) {
            NetworkCapabilities c = m.getNetworkCapabilities(n);
            if (c != null && c.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_VPN) && c.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)) return true;
        }
        return false;
    }

    private void look() {
        try {
            if (!wanted) { finish(); return; }
            long now = SystemClock.elapsedRealtime(), u = SystemClock.uptimeMillis();
            boolean slept = now - wall - (u - up) > 20000;
            wall = now; up = u;
            boolean net = internet();
            if (!net) calm = 0; else if (calm == 0 || slept) calm = now;
            int s = state();
            if (s < 0 || TunnelService.running) { finish(); return; } // the person uses another VPN now
            if (s > 0) {
                gone = 0;
                boolean awake = getSystemService(android.os.PowerManager.class).isInteractive();
                if (!net || !slept && now - seen < (awake ? 20000 : 120000)) return;
                if (Ikev2.online(6000)) { miss = tries = 0; seen = SystemClock.elapsedRealtime(); return; }
                if (++miss < 2) return;
            } else {
                if (gone == 0) {
                    gone = now;
                    // Before Android 13 nobody says that it was switched off by hand. With the screen on and a steady network it was.
                    if (Build.VERSION.SDK_INT < 33 && calm > 0 && now - calm > 15000 && now - seen < 30000 && getSystemService(android.os.PowerManager.class).isInteractive() && !Updater.visible()) { finish(); return; }
                    return;
                }
                if (!net) return;
            }
            if (Updater.visible() || now < next) return; // the open app does it itself
            next = now + Math.min(120000, 6000L << Math.min(5, tries++));
            miss = 0;
            Ikev2.manager(this).startProvisionedVpnProfile();
            Ikev2.waitFor(() -> !wanted || state() == 1, 20000);
            if (!wanted) { Ikev2.stop(this); return; }
            seen = 0; // looked at again right away
        } catch (SecurityException | IllegalStateException e) { finish(); // the permission was taken back
        } catch (Exception ignored) { }
    }

    @Override public void onDestroy() { if (clock != null) clock.shutdownNow(); clock = null; super.onDestroy(); }
}
