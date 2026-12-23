package ac.accountor.traverse;

import android.app.AppOpsManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.location.Criteria;
import android.location.Location;
import android.location.LocationManager;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.Process;
import android.os.SystemClock;
import androidx.core.app.NotificationCompat;

/**
 * Fake location: gives every app on the phone the chosen place instead of the real one. Android allows it to the one app
 * that the person chooses as "mock location app" in Developer options.
 */
public class GeoService extends Service {
    static volatile boolean running;
    private static volatile double lat, lon;
    private static volatile String place = "";
    private static final String[] PROVIDERS = {LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER, "fused"};
    private final Handler h = new Handler(Looper.getMainLooper());
    private final java.util.Random r = new java.util.Random();
    private final Runnable tick = new Runnable() {
        @Override public void run() {
            if (!push()) { stopSelf(); return; }
            h.postDelayed(this, 1000);
        }
    };

    @SuppressWarnings("deprecation")
    static boolean allowed(Context c) {
        AppOpsManager o = c.getSystemService(AppOpsManager.class);
        try {
            return (Build.VERSION.SDK_INT >= 29 ? o.unsafeCheckOpNoThrow("android:mock_location", Process.myUid(), c.getPackageName()) : o.checkOpNoThrow("android:mock_location", Process.myUid(), c.getPackageName())) == AppOpsManager.MODE_ALLOWED;
        } catch (Exception e) {
            return false;
        }
    }

    static void go(Context c, double la, double lo, String name) {
        lat = la; lon = lo; place = name;
        androidx.core.content.ContextCompat.startForegroundService(c, new Intent(c, GeoService.class));
    }

    @Override
    public int onStartCommand(Intent i, int f, int id) {
        show();
        h.removeCallbacks(tick);
        LocationManager m = getSystemService(LocationManager.class);
        boolean any = false;
        for (String p : PROVIDERS) any |= add(m, p);
        if (!any) { stopSelf(); return START_NOT_STICKY; }
        running = true;
        tick.run();
        return START_NOT_STICKY;
    }

    @SuppressWarnings("deprecation")
    private static boolean add(LocationManager m, String p) {
        if (p.equals("fused") && Build.VERSION.SDK_INT < 31) return false;
        try { m.removeTestProvider(p); } catch (Exception ignored) { }
        try {
            m.addTestProvider(p, false, false, false, false, true, true, true, Criteria.POWER_LOW, Criteria.ACCURACY_FINE);
            m.setTestProviderEnabled(p, true);
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    private boolean push() {
        LocationManager m = getSystemService(LocationManager.class);
        boolean any = false;
        double a = lat + r.nextGaussian() * 0.000012, b = lon + r.nextGaussian() * 0.000012; // a phone's position always moves by a metre or so
        for (String p : PROVIDERS) try {
            Location l = new Location(p);
            l.setLatitude(a); l.setLongitude(b); l.setAltitude(60 + r.nextGaussian()); l.setAccuracy(6 + r.nextFloat() * 3); l.setSpeed(0); l.setBearing(0);
            l.setTime(System.currentTimeMillis()); l.setElapsedRealtimeNanos(SystemClock.elapsedRealtimeNanos());
            if (Build.VERSION.SDK_INT >= 26) { l.setVerticalAccuracyMeters(4); l.setSpeedAccuracyMetersPerSecond(0.1f); l.setBearingAccuracyDegrees(10); }
            m.setTestProviderLocation(p, l);
            any = true;
        } catch (Exception ignored) { }
        return any;
    }

    private void show() {
        NotificationManager m = getSystemService(NotificationManager.class);
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel c = new NotificationChannel("geo", getString(R.string.geo), NotificationManager.IMPORTANCE_LOW);
            c.setShowBadge(false);
            m.createNotificationChannel(c);
        }
        Notification n = new NotificationCompat.Builder(this, "geo").setSmallIcon(R.drawable.ic_stat).setContentTitle(getString(R.string.geo)).setContentText(place).setOngoing(true).setShowWhen(false)
            .setContentIntent(PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT)).build();
        if (Build.VERSION.SDK_INT >= 34) startForeground(2, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
        else startForeground(2, n);
    }

    @Override
    public void onDestroy() {
        running = false;
        h.removeCallbacks(tick);
        LocationManager m = getSystemService(LocationManager.class);
        for (String p : PROVIDERS) try { m.removeTestProvider(p); } catch (Exception ignored) { }
        super.onDestroy();
    }

    @Override public IBinder onBind(Intent i) { return null; }
}
