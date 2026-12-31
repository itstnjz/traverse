package ac.accountor.traverse;

import android.app.ActivityManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobScheduler;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.ConnectivityManager;
import android.os.Build;
import android.util.Base64;
import androidx.core.app.NotificationCompat;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.InetSocketAddress;
import java.net.Proxy;
import java.net.URL;
import java.security.MessageDigest;
import java.security.cert.CertificateFactory;
import java.security.cert.X509Certificate;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Updates the app from the person's own panel, or from GitHub. The list of files is signed with the key that signed this
 * app, so neither the panel nor the network can offer anything else. Android checks the same key again when installing.
 */
final class Updater {
    static final String NONE = "none", FOUND = "found", LOADING = "loading", READY = "ready", INSTALLING = "installing", ERROR = "error";
    static volatile String state = NONE, version = "", notes = "", error = "";
    static volatile int percent;
    static volatile boolean paused;
    static volatile Runnable changed;
    private static JSONObject file, small; // the complete app, and only what changed since the installed one
    private static volatile String wanted = "";
    private static String from = "";
    private static final Object lock = new Object();

    private Updater() { }

    static SharedPreferences prefs(Context c) { return c.getSharedPreferences("update", Context.MODE_PRIVATE); }

    private static void set(String s, String e) {
        state = s;
        if (!s.equals(LOADING)) paused = false;
        error = e == null ? "" : e;
        Runnable r = changed;
        if (r != null) r.run();
    }

    static String installed(Context c) throws Exception { return c.getPackageManager().getPackageInfo(c.getPackageName(), 0).versionName; }

    /** Above 0 when a is newer than b. */
    static int compare(String a, String b) {
        String[] x = a.split("\\."), y = b.split("\\.");
        for (int i = 0; i < Math.max(x.length, y.length); i++) {
            int d = (i < x.length ? Integer.parseInt(x[i]) : 0) - (i < y.length ? Integer.parseInt(y[i]) : 0);
            if (d != 0) return d;
        }
        return 0;
    }

    @SuppressWarnings("deprecation")
    static boolean genuine(Context c, String data, String sig) throws Exception {
        PackageManager pm = c.getPackageManager();
        Signature[] l;
        if (Build.VERSION.SDK_INT >= 28) l = pm.getPackageInfo(c.getPackageName(), PackageManager.GET_SIGNING_CERTIFICATES).signingInfo.getApkContentsSigners();
        else l = pm.getPackageInfo(c.getPackageName(), PackageManager.GET_SIGNATURES).signatures;
        for (Signature s : l) {
            X509Certificate x = (X509Certificate) CertificateFactory.getInstance("X.509").generateCertificate(new ByteArrayInputStream(s.toByteArray()));
            java.security.Signature v = java.security.Signature.getInstance("SHA256withRSA");
            v.initVerify(x.getPublicKey());
            v.update(data.getBytes("UTF-8"));
            if (v.verify(Base64.decode(sig, Base64.DEFAULT))) return true;
        }
        return false;
    }

    private static HttpURLConnection open(String url, boolean vpn, String range) throws java.io.IOException {
        Proxy p = vpn ? new Proxy(Proxy.Type.HTTP, new InetSocketAddress("127.0.0.1", VpnPlugin.proxyPort)) : Proxy.NO_PROXY;
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection(p);
        c.setConnectTimeout(12000);
        c.setReadTimeout(15000);
        c.setUseCaches(false);
        if (range != null) { c.setRequestProperty("Range", range); c.setRequestProperty("Accept-Encoding", "identity"); return c; }
        if (c.getResponseCode() != 200) { c.disconnect(); throw new java.io.IOException("status " + c.getResponseCode()); }
        return c;
    }

    /** Looks at every source and remembers the newest release that is meant for this app. */
    static void check(Context c) {
        if (state.equals(LOADING)) return; // it may be waiting for the internet
        synchronized (lock) {
            if (state.equals(INSTALLING)) return;
            try {
                String mine = installed(c), best = mine;
                JSONArray src = new JSONArray(prefs(c).getString("sources", "[]"));
                JSONObject pick = null, less = null;
                String at = "", text = "";
                boolean answered = false;
                for (int k = 0; k < 2 && !answered; k++) {
                    if (k == 1 && !TunnelService.running) break; // a second try goes through the VPN
                    for (int i = 0; i < src.length(); i++) {
                        try {
                            HttpURLConnection h = open(src.getString(i) + "latest.json", k == 1, null);
                            ByteArrayOutputStream o = new ByteArrayOutputStream();
                            byte[] b = new byte[8192];
                            try (InputStream in = h.getInputStream()) { for (int n; (n = in.read(b)) > 0 && o.size() < 1 << 20; ) o.write(b, 0, n); }
                            JSONObject m = new JSONObject(o.toString("UTF-8"));
                            String data = m.getString("data");
                            if (!genuine(c, data, m.getString("sig"))) continue;
                            answered = true;
                            if (new JSONObject(data).has("support")) prefs(c).edit().putString("support", new JSONObject(data).getString("support")).apply();
                            JSONObject d = new JSONObject(data), f = d.getJSONObject("files").optJSONObject("android");
                            if (f == null || compare(f.getString("version"), best) <= 0) continue;
                            best = f.getString("version");
                            pick = f;
                            less = d.getJSONObject("files").optJSONObject("android-patch");
                            if (less != null && (!best.equals(less.optString("version")) || less.getLong("size") > f.getLong("size") * 0.6)) less = null;
                            at = src.getString(i);
                            text = d.optString("notes", "");
                        } catch (Exception ignored) { }
                    }
                }
                if (!answered) { if (state.equals(NONE) || state.equals(ERROR)) set(ERROR, "The update server did not answer. Try again later."); return; }
                if (pick == null) { clean(c, null); version = ""; quiet(c); set(NONE, null); return; }
                boolean same = best.equals(version) && state.equals(READY);
                file = pick; small = less; wanted = pick.getString("sha256"); from = at; version = best; notes = text;
                clean(c, apk(c));
                set(same || apk(c).length() == file.getLong("size") ? READY : FOUND, null);
            } catch (Exception e) {
                set(ERROR, "The update server did not answer. Try again later.");
            }
        }
    }

    private static File apk(Context c) throws Exception {
        File d = new File(c.getFilesDir(), "update");
        d.mkdirs();
        return new File(d, file.getString("sha256") + ".apk");
    }

    private static void clean(Context c, File keep) {
        File[] l = new File(c.getFilesDir(), "update").listFiles();
        if (l != null) for (File f : l) if (keep == null || !f.getName().startsWith(keep.getName().substring(0, 16))) f.delete(); // what a download left unfinished stays, too
    }

    private static volatile long limit; // Android lets work in the background run for some minutes

    private static boolean get(Context c, JSONObject f, File to) throws Exception {
        java.util.LinkedHashSet<String> order = new java.util.LinkedHashSet<>();
        order.add(from);
        JSONArray src = new JSONArray(prefs(c).getString("sources", "[]"));
        for (int i = 0; i < src.length(); i++) order.add(src.getString(i));
        java.util.List<Fetch.Source> l = new java.util.ArrayList<>();
        for (String u : order) l.add(new Fetch.Source(u, false));
        if (TunnelService.running) for (String u : order) l.add(new Fetch.Source(u, true));
        return new Fetch(f, to, l, Updater::open, (p, wait) -> { if (p == percent && wait == paused) return; percent = p; paused = wait; set(LOADING, null); }, () -> limit == 0 || System.currentTimeMillis() < limit || visible()).run();
    }

    /** Normally only what changed is downloaded, a few MB. The complete app is the way out. */
    static boolean download(Context c) {
        synchronized (lock) {
            if (state.equals(READY)) return true;
            if (file == null) return false;
            percent = 0;
            set(LOADING, null);
            try {
                File out = apk(c);
                if (small != null) try {
                    File p = new File(out.getPath() + ".patch");
                    if (get(c, small, p)) { Patch.apply(p, new File(c.getApplicationInfo().sourceDir), out, file.getString("sha256")); p.delete(); set(READY, null); return true; }
                    set(FOUND, null);
                    return false;
                } catch (Exception e) { android.util.Log.i("UPTEST", "patch: " + e); small = null; percent = 0; set(LOADING, null); }
                if (get(c, file, out)) { set(READY, null); return true; }
                set(FOUND, null);
                return false;
            } catch (Exception e) { android.util.Log.i("UPTEST", "download: " + e); }
            set(ERROR, "The update could not be downloaded. Try again.");
            return false;
        }
    }

    /** Hands the file to Android. Android 12 and newer install it without a question; older ones ask the person. */
    static void install(Context c) {
        synchronized (lock) {
            if (!state.equals(READY)) return;
            PackageInstaller pi = c.getPackageManager().getPackageInstaller();
            int id = -1;
            try {
                for (PackageInstaller.SessionInfo s : pi.getMySessions()) try { pi.abandonSession(s.getSessionId()); } catch (Exception ignored) { }
                PackageInstaller.SessionParams p = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
                p.setAppPackageName(c.getPackageName());
                long size = file.getLong("size");
                p.setSize(size);
                if (Build.VERSION.SDK_INT >= 31) p.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
                id = pi.createSession(p);
                try (PackageInstaller.Session s = pi.openSession(id)) {
                    MessageDigest h = MessageDigest.getInstance("SHA-256");
                    try (InputStream in = new FileInputStream(apk(c)); OutputStream o = s.openWrite("app.apk", 0, size)) {
                        byte[] b = new byte[65536];
                        for (int n; (n = in.read(b)) > 0; ) { o.write(b, 0, n); h.update(b, 0, n); }
                        s.fsync(o);
                    }
                    if (!Fetch.hex(h.digest()).equals(file.getString("sha256"))) { apk(c).delete(); throw new IllegalStateException("damaged"); }
                    set(INSTALLING, null);
                    Intent i = new Intent(c, UpdateReceiver.class).setAction(UpdateReceiver.STATUS).setPackage(c.getPackageName());
                    s.commit(PendingIntent.getBroadcast(c, id, i, PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0)).getIntentSender());
                }
            } catch (Exception e) {
                if (id >= 0) try { pi.abandonSession(id); } catch (Exception ignored) { }
                set(FOUND, "The update could not be installed. Try again.");
            }
        }
    }

    static void ended(String why) { if (state.equals(INSTALLING)) set(READY, why); }

    static boolean visible() {
        ActivityManager.RunningAppProcessInfo i = new ActivityManager.RunningAppProcessInfo();
        ActivityManager.getMyMemoryState(i);
        return i.importance <= ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND;
    }

    static boolean free(Context c) { return !c.getSystemService(ConnectivityManager.class).isActiveNetworkMetered(); }
    /** What changed is so small that it may also use mobile data. */
    static boolean light(Context c) { return free(c) || (small != null && small.optLong("size", 1L << 40) < 15 << 20); }
    static boolean auto(Context c) { return prefs(c).getBoolean("auto", true); }

    /** What happens without the app being open: look, download on Wi-Fi, then install if no VPN would be interrupted. */
    static void background(Context c) {
        check(c);
        if (state.equals(FOUND) && auto(c) && light(c)) { limit = System.currentTimeMillis() + 8 * 60000; try { download(c); } finally { limit = 0; } }
        if (!state.equals(FOUND) && !state.equals(READY)) return;
        boolean vpn = TunnelService.running || (Build.VERSION.SDK_INT >= 30 && Ikev2.up(c));
        if (state.equals(READY) && auto(c) && allowed(c) && Build.VERSION.SDK_INT >= 31 && !vpn && !visible()) { install(c); return; }
        if (visible() || version.equals(prefs(c).getString("told", ""))) return;
        prefs(c).edit().putString("told", version).apply();
        note(c, c.getString(R.string.update_title, version), c.getString(state.equals(READY) ? R.string.update_ready : R.string.update_found), open(c));
    }

    /** Android has one switch per app, "Allow from this source". It has to be on before AcclineVPN may install anything. */
    static boolean allowed(Context c) { return Build.VERSION.SDK_INT < 26 || c.getPackageManager().canRequestPackageInstalls(); }

    static PendingIntent open(Context c) {
        return PendingIntent.getActivity(c, 2, new Intent(c, AppActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private static final int NOTE = 6; // 5 is for an interrupted connection
    static void quiet(Context c) { c.getSystemService(NotificationManager.class).cancel(NOTE); }

    static void note(Context c, String title, String text, PendingIntent go) {
        NotificationManager m = c.getSystemService(NotificationManager.class);
        if (Build.VERSION.SDK_INT >= 26) m.createNotificationChannel(new NotificationChannel("updates", c.getString(R.string.updates), NotificationManager.IMPORTANCE_DEFAULT));
        Notification n = new NotificationCompat.Builder(c, "updates").setSmallIcon(R.drawable.ic_stat).setContentTitle(title).setContentText(text).setContentIntent(go).setAutoCancel(true).build();
        try { m.notify(NOTE, n); } catch (SecurityException ignored) { }
    }

    static void schedule(Context c) {
        JobScheduler s = c.getSystemService(JobScheduler.class);
        if (s.getPendingJob(70) != null) return;
        s.schedule(new JobInfo.Builder(70, new ComponentName(c, UpdateJob.class)).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPeriodic(6 * 3600000L).setPersisted(true).build());
    }
}
