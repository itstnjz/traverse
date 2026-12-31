package ac.accountor.traverse;

import android.Manifest;
import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.net.VpnService;
import android.os.Build;
import androidx.activity.result.ActivityResult;
import androidx.core.content.ContextCompat;
import androidx.webkit.ProxyConfig;
import androidx.webkit.ProxyController;
import androidx.webkit.WebViewFeature;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URL;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import org.json.JSONArray;
import org.json.JSONObject;

@CapacitorPlugin(name = "Vpn")
public class VpnPlugin extends Plugin {
    private static VpnPlugin self;
    static int proxyPort;
    static int metricsPort;
    private static int racePort;
    private final ExecutorService pool = Executors.newCachedThreadPool();
    private PluginCall starting;

    @Override
    public void load() {
        self = this;
        TunnelService.listener = (on, error) -> {
            PluginCall c;
            synchronized (this) { c = starting; starting = null; }
            if (c != null) {
                if (on) c.resolve();
                else c.reject(error == null ? "stopped" : error, "CORE");
            } else notifyListeners("state", new JSObject().put("running", on).put("error", error));
        };
    }

    // ---- notification ----

    static volatile Runnable act;

    /** The color behind the system bars and before the first picture, so that nothing there stays white in dark colors. */
    @PluginMethod
    public void page(PluginCall call) {
        try {
            int color = android.graphics.Color.parseColor(call.getString("color", ""));
            Updater.prefs(getContext()).edit().putInt("page", color).apply();
            getActivity().runOnUiThread(() -> AppActivity.paint(getActivity(), getBridge().getWebView(), color));
            call.resolve();
        } catch (RuntimeException e) { call.reject("color"); }
    }

    /** An interruption that only the app itself can see, such as the phone's own IKEv2 ending. */
    @PluginMethod
    public void alert(PluginCall call) {
        Card.alert(getContext(), call.getString("title", ""), call.getString("body", ""));
        call.resolve();
    }

    /** What the notification shows, and whether there should be one. */
    @PluginMethod
    public void note(PluginCall call) {
        try {
            Card.set(getContext(), call.getString("card", "{}"));
            act = () -> notifyListeners("act", new JSObject().put("a", "toggle"));
            TunnelService s = TunnelService.self;
            if (s != null) s.note();
            else if (!TunnelService.running) { // IKEv2 runs inside Android, without a service of this app
                boolean on = "on".equals(Card.data.optString("st"));
                if (on && Card.wanted(getContext())) Card.post(getContext(), false, "");
                else if (!"connecting".equals(Card.data.optString("st"))) getContext().getSystemService(android.app.NotificationManager.class).cancel(1);
            }
            call.resolve();
        } catch (Exception e) {
            call.reject(String.valueOf(e.getMessage()));
        }
    }

    /** The launcher icon in the colors of a palette. It changes once the app is out of sight, because launchers redraw then. */
    @PluginMethod
    public void icon(PluginCall call) {
        Icons.want(getContext(), call.getString("k", "sky"));
        call.resolve();
    }

    @Override
    protected void handleOnStop() {
        super.handleOnStop();
        android.content.Context c = getContext().getApplicationContext();
        pool.execute(() -> Icons.apply(c));
    }

    static String vars() throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL("http://127.0.0.1:" + metricsPort + "/debug/vars").openConnection();
        c.setConnectTimeout(1500);
        c.setReadTimeout(1500);
        return read(c.getInputStream(), 1 << 20);
    }

    // ---- updates ----

    private JSObject update() {
        return new JSObject().put("state", Updater.state).put("version", Updater.version).put("notes", Updater.notes).put("p", Updater.percent).put("paused", Updater.paused).put("error", Updater.error).put("auto", Updater.auto(getContext())).put("allowed", Updater.allowed(getContext())).put("support", Updater.prefs(getContext()).getString("support", ""));
    }

    /** Remembers where updates come from, then looks for one. With "auto" it is also downloaded, on Wi-Fi. */
    @PluginMethod
    public void updateCheck(PluginCall call) {
        android.content.SharedPreferences.Editor e = Updater.prefs(getContext()).edit().putString("sources", call.getString("sources", "[]"));
        if (call.getBoolean("auto") != null) e.putBoolean("auto", Boolean.TRUE.equals(call.getBoolean("auto")));
        e.apply();
        Updater.changed = () -> notifyListeners("update", update());
        Updater.schedule(getContext());
        pool.execute(() -> {
            Updater.check(getContext());
            call.resolve(update());
            if (Updater.state.equals(Updater.FOUND) && Updater.auto(getContext()) && Updater.light(getContext())) Updater.download(getContext());
        });
    }

    @PluginMethod
    public void updateInstall(PluginCall call) {
        if (Updater.allowed(getContext())) { updateGo(call); return; }
        try {
            startActivityForResult(call, new Intent(android.provider.Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getContext().getPackageName())), "updateAllowed");
        } catch (Exception e) {
            updateGo(call); // Android then asks in its own way
        }
    }

    @ActivityCallback
    private void updateAllowed(PluginCall call, ActivityResult r) {
        if (call == null) return;
        if (Updater.allowed(getContext())) updateGo(call);
        else call.reject("Switch on Allow from this source to update", "DENIED");
    }

    private void updateGo(PluginCall call) {
        pool.execute(() -> {
            if (Updater.download(getContext())) Updater.install(getContext());
            call.resolve(update());
        });
    }

    // ---- fake location ----

    @PluginMethod
    public void geoSet(PluginCall call) {
        if (!GeoService.allowed(getContext())) { call.reject("Choose AcclineVPN as the mock location app first", "SETUP"); return; }
        try {
            GeoService.go(getContext(), call.getDouble("lat"), call.getDouble("lon"), call.getString("name", ""));
            call.resolve();
        } catch (Exception e) {
            call.reject(String.valueOf(e.getMessage()));
        }
    }

    @PluginMethod
    public void geoStop(PluginCall call) {
        getContext().stopService(new Intent(getContext(), GeoService.class));
        call.resolve();
    }

    @PluginMethod
    public void geoStatus(PluginCall call) {
        boolean dev = android.provider.Settings.Global.getInt(getContext().getContentResolver(), android.provider.Settings.Global.DEVELOPMENT_SETTINGS_ENABLED, 0) != 0;
        call.resolve(new JSObject().put("allowed", GeoService.allowed(getContext())).put("developer", dev).put("on", GeoService.running));
    }

    /** Developer options if they are on, otherwise the page where the build number is tapped seven times. */
    @PluginMethod
    public void geoSettings(PluginCall call) {
        boolean dev = android.provider.Settings.Global.getInt(getContext().getContentResolver(), android.provider.Settings.Global.DEVELOPMENT_SETTINGS_ENABLED, 0) != 0;
        for (String a : dev ? new String[] {android.provider.Settings.ACTION_APPLICATION_DEVELOPMENT_SETTINGS, android.provider.Settings.ACTION_SETTINGS} : new String[] {android.provider.Settings.ACTION_DEVICE_INFO_SETTINGS, android.provider.Settings.ACTION_SETTINGS}) try {
            Intent i = new Intent(a);
            android.os.Bundle b = new android.os.Bundle();
            b.putString(":settings:fragment_args_key", "mock_location_app");
            i.putExtra(":settings:fragment_args_key", "mock_location_app").putExtra(":settings:show_fragment_args", b);
            getActivity().startActivity(i);
            break;
        } catch (Exception ignored) { }
        call.resolve();
    }

    /** The address that websites see: through Xray while it is on, otherwise directly. */
    @PluginMethod
    public void myIp(PluginCall call) {
        boolean vpn = Boolean.TRUE.equals(call.getBoolean("vpn", false));
        pool.execute(() -> {
            for (String u : new String[] {"https://www.cloudflare.com/cdn-cgi/trace", "https://1.1.1.1/cdn-cgi/trace", "https://checkip.amazonaws.com/"}) try {
                java.net.Proxy p = vpn ? new java.net.Proxy(java.net.Proxy.Type.HTTP, new InetSocketAddress("127.0.0.1", proxyPort)) : java.net.Proxy.NO_PROXY;
                HttpURLConnection c = (HttpURLConnection) new URL(u).openConnection(p);
                c.setConnectTimeout(6000);
                c.setReadTimeout(6000);
                c.setUseCaches(false);
                c.setRequestProperty("Connection", "close");
                String x = read(c.getInputStream(), 8192).trim();
                if (x.matches("[\\d.]{7,15}")) x = "ip=" + x;
                if (!x.contains("ip=")) continue;
                call.resolve(new JSObject().put("text", x));
                return;
            } catch (Exception ignored) { }
            call.reject("no answer");
        });
    }

    static void back() {
        if (self != null) self.notifyListeners("back", new JSObject());
    }

    @PluginMethod
    public void exit(PluginCall call) {
        getActivity().moveTaskToBack(true);
        call.resolve();
    }

    private static String read(InputStream in, int max) throws Exception {
        try (InputStream i = in) {
            ByteArrayOutputStream o = new ByteArrayOutputStream();
            byte[] b = new byte[16384];
            for (int n; (n = i.read(b)) > 0; ) {
                o.write(b, 0, n);
                if (o.size() > max) throw new IllegalStateException("too large");
            }
            return o.toString("UTF-8");
        }
    }

    @PluginMethod
    public void fetchText(PluginCall call) {
        String url = call.getString("url", "");
        if (!url.startsWith("https://") && !url.startsWith("http://")) { call.reject("address"); return; }
        boolean vpn = Boolean.TRUE.equals(call.getBoolean("vpn", false));
        String pin = call.getString("pin", "");
        if (vpn && !TunnelService.running) { call.reject("off"); return; }
        pool.execute(() -> {
            try {
                java.net.Proxy p = vpn ? new java.net.Proxy(java.net.Proxy.Type.HTTP, new InetSocketAddress("127.0.0.1", proxyPort)) : null;
                HttpURLConnection c = (HttpURLConnection) (p == null ? new URL(url).openConnection() : new URL(url).openConnection(p));
                if (!pin.isEmpty() && c instanceof javax.net.ssl.HttpsURLConnection) Pin.apply((javax.net.ssl.HttpsURLConnection) c, pin);
                c.setConnectTimeout(12000);
                c.setReadTimeout(15000);
                c.setRequestProperty("User-Agent", "AcclineVPN/" + BuildConfig.VERSION_NAME + " (android) v2ray");
                int status = c.getResponseCode();
                JSObject h = new JSObject();
                for (Map.Entry<String, List<String>> e : c.getHeaderFields().entrySet()) if (e.getKey() != null) h.put(e.getKey(), e.getValue().get(0));
                String body = status < 400 ? read(c.getInputStream(), 8 << 20) : "";
                call.resolve(new JSObject().put("status", status).put("body", body).put("headers", h));
            } catch (Exception e) {
                call.reject(e.toString());
            }
        });
    }

    /** Time to open a TCP connection to each server. UDP-only servers cannot be measured this way and return 0. */
    @PluginMethod
    public void ping(PluginCall call) {
        pool.execute(() -> {
            ExecutorService p = Executors.newFixedThreadPool(48);
            try {
                JSONArray in = new JSONArray(call.getString("list", "[]")), out = new JSONArray();
                List<Future<Long>> l = new ArrayList<>();
                for (int i = 0; i < in.length(); i++) {
                    JSONObject o = in.getJSONObject(i);
                    String host = o.getString("host");
                    int port = o.getInt("port");
                    boolean udp = o.optBoolean("udp"), quick = o.optBoolean("quick");
                    l.add(p.submit(() -> {
                        if (udp) return 0L;
                        long best = -1;
                        try {
                            InetAddress a = InetAddress.getByName(host);
                            for (int k = 0; k < (quick ? 1 : 2); k++) {
                                long t = System.nanoTime();
                                try (Socket s = new Socket()) { s.connect(new InetSocketAddress(a, port), quick ? 1400 : 2500); }
                                long ms = Math.max(1, (System.nanoTime() - t) / 1000000);
                                best = best < 0 ? ms : Math.min(best, ms);
                            }
                        } catch (Exception ignored) { }
                        return best;
                    }));
                }
                for (Future<Long> f : l) out.put(f.get());
                call.resolve(new JSObject().put("result", out.toString()));
            } catch (Exception e) {
                call.reject(e.toString());
            } finally {
                p.shutdownNow();
            }
        });
    }

    // ---- Android TV ----

    /** A TV, or a box that is used like one. */
    static boolean tv(Context c) {
        android.app.UiModeManager m = (android.app.UiModeManager) c.getSystemService(Context.UI_MODE_SERVICE);
        android.content.pm.PackageManager p = c.getPackageManager();
        return (m != null && m.getCurrentModeType() == android.content.res.Configuration.UI_MODE_TYPE_TELEVISION) || p.hasSystemFeature("android.software.leanback") || p.hasSystemFeature("amazon.hardware.fire_tv");
    }

    private final PhoneSign phone = new PhoneSign();

    @PluginMethod
    public void phoneStart(PluginCall call) {
        pool.execute(() -> {
            try { call.resolve(new JSObject().put("url", phone.start((text) -> notifyListeners("phone", new JSObject().put("text", text))))); } catch (Exception e) { call.reject(e.toString()); }
        });
    }

    @PluginMethod
    public void phoneStop(PluginCall call) { pool.execute(() -> { phone.stop(); call.resolve(); }); }

    /** Opens the keyboard on the screen, and says whether it was open already. */
    @PluginMethod
    public void keyboard(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            android.view.View w = getBridge().getWebView();
            androidx.core.view.WindowInsetsCompat i = androidx.core.view.ViewCompat.getRootWindowInsets(w);
            boolean was = i != null && i.isVisible(androidx.core.view.WindowInsetsCompat.Type.ime());
            if (!was) {
                w.requestFocus();
                ((android.view.inputmethod.InputMethodManager) getContext().getSystemService(Context.INPUT_METHOD_SERVICE)).showSoftInput(w, 0);
            }
            call.resolve(new JSObject().put("was", was));
        });
    }

    @PluginMethod
    public void ports(PluginCall call) {
        List<ServerSocket> l = new ArrayList<>();
        try { // the last eight are for the servers that Side takes
            JSArray a = new JSArray();
            for (int i = 0; i < 11; i++) { ServerSocket x = new ServerSocket(0, 1, InetAddress.getLoopbackAddress()); l.add(x); a.put(x.getLocalPort()); }
            proxyPort = l.get(0).getLocalPort();
            metricsPort = l.get(1).getLocalPort();
            racePort = l.get(2).getLocalPort();
            call.resolve(new JSObject().put("ports", a));
        } catch (Exception e) {
            call.reject(e.toString());
        } finally {
            for (ServerSocket x : l) try { x.close(); } catch (Exception ignored) { }
        }
    }

    /** Game mode: round trips through each route, all at once, to an address where game servers stand. */
    @PluginMethod
    public void trips(PluginCall call) {
        pool.execute(() -> {
            ExecutorService p = Executors.newCachedThreadPool();
            try {
                String host = call.getString("host", ""), pass = call.getString("pass", "");
                if (!host.equals("1.1.1.1") && !host.matches("[a-z0-9.-]+\\.amazonaws\\.com")) throw new IllegalArgumentException("host");
                JSONArray users = new JSONArray(call.getString("users", "[]")), out = new JSONArray();
                List<Future<JSONObject>> l = new ArrayList<>();
                for (int i = 0; i < Math.min(users.length(), 16); i++) { String u = users.getString(i); l.add(p.submit(() -> trip(u, pass, host, 8))); }
                for (Future<JSONObject> f : l) { JSONObject r = null; try { r = f.get(12, java.util.concurrent.TimeUnit.SECONDS); } catch (Exception ignored) { } out.put(r == null ? JSONObject.NULL : r); }
                call.resolve(new JSObject().put("result", out.toString()));
            } catch (Exception e) {
                call.reject(e.toString());
            } finally {
                p.shutdownNow();
            }
        });
    }

    private static JSONObject trip(String user, String pass, String host, int n) throws Exception {
        List<Double> l = new ArrayList<>();
        int lost = 0;
        try (Socket s = new Socket()) {
            s.connect(new InetSocketAddress(InetAddress.getLoopbackAddress(), racePort), 1000);
            s.setTcpNoDelay(true);
            s.setSoTimeout(5000);
            String auth = android.util.Base64.encodeToString((user + ":" + pass).getBytes("UTF-8"), android.util.Base64.NO_WRAP);
            s.getOutputStream().write(("CONNECT " + host + ":80 HTTP/1.1\r\nHost: " + host + ":80\r\nProxy-Authorization: Basic " + auth + "\r\n\r\n").getBytes("UTF-8"));
            InputStream in = new java.io.BufferedInputStream(s.getInputStream());
            if (!head(in).matches("(?s)HTTP/1\\.[01] 200.*")) return null;
            byte[] ask = ("GET /ping HTTP/1.1\r\nHost: " + host + "\r\nConnection: keep-alive\r\n\r\n").getBytes("UTF-8");
            for (int i = 0; i <= n; i++) {
                if (i == 1) s.setSoTimeout(1500);
                long t = System.nanoTime();
                s.getOutputStream().write(ask);
                String h = head(in).toLowerCase(java.util.Locale.ROOT);
                java.util.regex.Matcher m = java.util.regex.Pattern.compile("content-length: *(\\d+)").matcher(h);
                for (int left = m.find() ? Math.min(65536, Integer.parseInt(m.group(1))) : 0; left > 0; left--) if (in.read() < 0) break;
                if (i > 0) l.add((System.nanoTime() - t) / 1e6); // the first also opens the way to the host
                if (h.contains("connection: close")) break;
            }
        } catch (java.net.SocketTimeoutException e) {
            lost++;
        } catch (java.io.IOException ignored) { }
        if (l.size() < 3) return null;
        List<Double> o = new ArrayList<>(l);
        java.util.Collections.sort(o);
        double mid = o.get(o.size() / 2), off = 0;
        for (double x : l) off += Math.abs(x - mid);
        return new JSONObject().put("ms", Math.max(1, Math.round(mid))).put("jitter", Math.round(off / l.size())).put("lost", lost);
    }

    private static String head(InputStream in) throws java.io.IOException {
        StringBuilder b = new StringBuilder();
        for (int c; b.length() < 8192; ) {
            if ((c = in.read()) < 0) throw new java.io.EOFException();
            b.append((char) c);
            if (c == '\n' && b.length() > 3 && b.charAt(b.length() - 2) == '\r' && b.charAt(b.length() - 3) == '\n') break;
        }
        return b.toString();
    }

    /** Turbo: bytes per second through each route, measured one after the other with a short download. */
    @PluginMethod
    public void race(PluginCall call) {
        pool.execute(() -> {
            try {
                JSONArray users = new JSONArray(call.getString("users", "[]")), out = new JSONArray();
                for (int i = 0; i < Math.min(users.length(), 6); i++) out.put(lane(users.getString(i), call.getString("pass", "")));
                call.resolve(new JSObject().put("result", out.toString()));
            } catch (Exception e) {
                call.reject(e.toString());
            }
        });
    }

    private static long lane(String user, String pass) {
        final String host = "speed.cloudflare.com";
        final long cap = 8000000, ms = 1100, until = System.nanoTime() + 3600L * 1000000;
        java.util.concurrent.atomic.AtomicLong bytes = new java.util.concurrent.atomic.AtomicLong(), first = new java.util.concurrent.atomic.AtomicLong(), last = new java.util.concurrent.atomic.AtomicLong();
        ExecutorService p = Executors.newFixedThreadPool(3);
        List<Future<?>> l = new ArrayList<>();
        for (int i = 0; i < 3; i++) l.add(p.submit(() -> {
            try (Socket raw = new Socket()) {
                raw.connect(new InetSocketAddress(InetAddress.getLoopbackAddress(), racePort), 1000);
                raw.setSoTimeout(2500);
                String auth = android.util.Base64.encodeToString((user + ":" + pass).getBytes("UTF-8"), android.util.Base64.NO_WRAP);
                raw.getOutputStream().write(("CONNECT " + host + ":443 HTTP/1.1\r\nHost: " + host + ":443\r\nProxy-Authorization: Basic " + auth + "\r\n\r\n").getBytes("UTF-8"));
                InputStream in = raw.getInputStream();
                StringBuilder head = new StringBuilder();
                for (int c; !head.toString().endsWith("\r\n\r\n"); head.append((char) c)) if ((c = in.read()) < 0 || head.length() > 4096) return;
                if (!head.toString().startsWith("HTTP/1.1 200") && !head.toString().startsWith("HTTP/1.0 200")) return;
                javax.net.ssl.SSLSocket t = (javax.net.ssl.SSLSocket) ((javax.net.ssl.SSLSocketFactory) javax.net.ssl.SSLSocketFactory.getDefault()).createSocket(raw, host, 443, true);
                javax.net.ssl.SSLParameters q = t.getSSLParameters();
                q.setEndpointIdentificationAlgorithm("HTTPS");
                t.setSSLParameters(q);
                t.getOutputStream().write(("GET /__down?bytes=" + cap + " HTTP/1.1\r\nHost: " + host + "\r\nUser-Agent: Mozilla/5.0\r\nAccept: */*\r\nConnection: close\r\n\r\n").getBytes("UTF-8"));
                InputStream d = t.getInputStream();
                byte[] b = new byte[65536];
                boolean ok = false;
                for (int n; (n = d.read(b)) > 0; ) {
                    if (!ok && !(ok = new String(b, 0, Math.min(n, 12), "ISO-8859-1").startsWith("HTTP/1.1 200"))) return;
                    long now = System.nanoTime();
                    first.compareAndSet(0, now);
                    last.set(now);
                    if (bytes.addAndGet(n) >= cap || now - first.get() > ms * 1000000 || now > until) return;
                }
            } catch (Exception ignored) { }
        }));
        for (Future<?> f : l) try { f.get(Math.max(1, until - System.nanoTime()), java.util.concurrent.TimeUnit.NANOSECONDS); } catch (Exception ignored) { }
        p.shutdownNow();
        long span = last.get() - first.get();
        return first.get() == 0 || span <= 0 ? 0 : (long) (bytes.get() / (span / 1e9));
    }

    // IKEv2 runs in Android's own VPN (Android 11 and newer). Android asks the person once to allow it.
    private final java.util.concurrent.atomic.AtomicInteger ike = new java.util.concurrent.atomic.AtomicInteger();
    private volatile boolean ikeOn;
    private volatile int ikeMiss;
    private volatile long ikeSeen;

    @PluginMethod
    public void ikev2Start(PluginCall call) {
        if (Build.VERSION.SDK_INT < 30) {
            call.reject("IKEv2 in the app needs Android 11 or newer. Use the strongSwan app with the file from your subscription page.", "OLD");
            return;
        }
        try {
            Intent ask = Ikev2.provision(getContext(), call.getString("host"), call.getString("login"), call.getString("pass"), call.getString("ca", ""));
            if (ask != null) startActivityForResult(call, ask, "ikeAllowed");
            else ikeGo(call);
        } catch (Exception e) {
            call.reject(String.valueOf(e.getMessage()));
        }
    }

    @ActivityCallback
    private void ikeAllowed(PluginCall call, ActivityResult r) {
        if (call == null) return;
        if (r.getResultCode() == Activity.RESULT_OK) ikeGo(call);
        else call.reject("Allow the VPN request to connect", "DENIED");
    }

    private void ikeGo(PluginCall call) {
        final int me = ike.incrementAndGet();
        if (Build.VERSION.SDK_INT >= 30) pool.execute(() -> {
            try {
                Ikev2.connect(getContext(), () -> ike.get() == me);
                ikeMiss = 0; ikeSeen = System.currentTimeMillis(); ikeOn = true;
                IkeService.set(getContext(), true);
                call.resolve();
            } catch (Exception e) {
                call.reject(String.valueOf(e.getMessage()));
            }
        });
    }

    @PluginMethod
    public void ikev2Stop(PluginCall call) {
        ike.incrementAndGet();
        ikeOn = false;
        if (Build.VERSION.SDK_INT >= 30) IkeService.set(getContext(), false);
        if (Build.VERSION.SDK_INT >= 30) pool.execute(() -> { Ikev2.stop(getContext()); call.resolve(); });
        else call.resolve();
    }

    /** Whether the VPN is up and data still passes. Every 15 seconds it is really tried; three misses in a row count as gone. */
    @PluginMethod
    public void ikev2Status(PluginCall call) {
        if (Build.VERSION.SDK_INT < 30) { call.resolve(new JSObject().put("connected", false)); return; }
        pool.execute(() -> {
            boolean up = Ikev2.up(getContext());
            if (up && ikeOn && System.currentTimeMillis() - ikeSeen > 15000) {
                if (Ikev2.online(6000)) { ikeMiss = 0; ikeSeen = System.currentTimeMillis(); } else ikeMiss++;
            }
            call.resolve(new JSObject().put("connected", up && ikeMiss < 3));
        });
    }

    /** Many phones end apps in the background to save battery, a VPN too, unless the person allows this one to go on. */
    @PluginMethod
    public void battery(PluginCall call) {
        android.os.PowerManager m = getContext().getSystemService(android.os.PowerManager.class);
        boolean ok = m.isIgnoringBatteryOptimizations(getContext().getPackageName());
        if (!ok && Boolean.TRUE.equals(call.getBoolean("ask", false))) try {
            getActivity().startActivity(new Intent(android.provider.Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + getContext().getPackageName())));
        } catch (RuntimeException e) {
            try { getActivity().startActivity(new Intent(android.provider.Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)); } catch (RuntimeException ignored) { }
        }
        call.resolve(new JSObject().put("ok", ok));
    }

    /** Hands an OpenVPN profile to the OpenVPN app. */
    @PluginMethod
    public void openProfile(PluginCall call) {
        try {
            java.io.File f = new java.io.File(getContext().getCacheDir(), call.getString("name", "traverse.ovpn"));
            java.nio.file.Files.write(f.toPath(), call.getString("text", "").getBytes("UTF-8"));
            Uri u = androidx.core.content.FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", f);
            Intent i = new Intent(Intent.ACTION_VIEW).setDataAndType(u, "application/x-openvpn-profile").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            getActivity().startActivity(Intent.createChooser(i, "OpenVPN"));
            call.resolve();
        } catch (Exception e) {
            call.reject("Install OpenVPN Connect from Google Play first", "NOAPP");
        }
    }

    @PluginMethod
    public void start(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 33 && (Card.wanted(getContext()) || Card.warns(getContext())) && ContextCompat.checkSelfPermission(getContext(), Manifest.permission.POST_NOTIFICATIONS) != 0)
            getActivity().requestPermissions(new String[] {Manifest.permission.POST_NOTIFICATIONS}, 7);
        // The support connection serves this app alone. It is no VPN, so Android has nothing to allow.
        Intent ask = Boolean.TRUE.equals(call.getBoolean("own", false)) ? null : VpnService.prepare(getContext());
        if (ask != null) startActivityForResult(call, ask, "allowed");
        else launch(call);
    }

    @ActivityCallback
    private void allowed(PluginCall call, ActivityResult r) {
        if (call == null) return;
        if (r.getResultCode() == Activity.RESULT_OK) launch(call);
        else call.reject("Allow the VPN request to connect", "DENIED");
    }

    private void launch(PluginCall call) {
        TunnelService.config = call.getString("config");
        TunnelService.title = call.getString("title", "");
        TunnelService.own = Boolean.TRUE.equals(call.getBoolean("own", false));
        TunnelService.appsMode = call.getString("appsMode", "off");
        TunnelService.apps = call.getString("apps", "[]");
        TunnelService.ipv6 = Boolean.TRUE.equals(call.getBoolean("ipv6", false));
        if (Boolean.TRUE.equals(call.getBoolean("fresh", true))) TunnelService.fresh(getContext());
        PluginCall old;
        synchronized (this) { old = starting; starting = call; }
        if (old != null) old.reject("replaced", "CORE");
        ContextCompat.startForegroundService(getContext(), new Intent(getContext(), TunnelService.class).setAction(TunnelService.START));
    }

    /** Apps that can be opened, for choosing which ones use the VPN. */
    @PluginMethod
    public void apps(PluginCall call) {
        pool.execute(() -> {
            android.content.pm.PackageManager pm = getContext().getPackageManager();
            Intent main = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER);
            JSONArray out = new JSONArray();
            java.util.Set<String> seen = new java.util.HashSet<>();
            for (android.content.pm.ResolveInfo r : pm.queryIntentActivities(main, 0)) {
                String id = r.activityInfo.packageName;
                if (id.equals(getContext().getPackageName()) || !seen.add(id)) continue;
                try { out.put(new JSONObject().put("id", id).put("name", String.valueOf(r.loadLabel(pm)))); } catch (Exception ignored) { }
            }
            call.resolve(new JSObject().put("result", out.toString()));
        });
    }

    /** Android's own VPN settings, where "Always-on VPN" and "Block connections without VPN" live. */
    @PluginMethod
    public void vpnSettings(PluginCall call) {
        try {
            getActivity().startActivity(new Intent(android.provider.Settings.ACTION_VPN_SETTINGS));
            call.resolve();
        } catch (Exception e) {
            call.reject(e.toString());
        }
    }

    @PluginMethod
    public void stop(PluginCall call) {
        if (TunnelService.running || starting != null) getContext().startService(new Intent(getContext(), TunnelService.class).setAction(TunnelService.STOP));
        call.resolve();
    }

    @PluginMethod
    public void status(PluginCall call) {
        call.resolve(new JSObject().put("running", TunnelService.running).put("since", TunnelService.since));
    }

    @PluginMethod
    public void metrics(PluginCall call) {
        pool.execute(() -> {
            try {
                call.resolve(new JSObject().put("result", vars()));
            } catch (Exception e) {
                call.reject("not ready");
            }
        });
    }

    /** Whether the phone is connected to any network, VPNs left out. */
    @PluginMethod
    public void online(PluginCall call) {
        android.net.ConnectivityManager m = getContext().getSystemService(android.net.ConnectivityManager.class);
        boolean on = false;
        for (android.net.Network n : m.getAllNetworks()) {
            android.net.NetworkCapabilities c = m.getNetworkCapabilities(n);
            on |= c != null && c.hasCapability(android.net.NetworkCapabilities.NET_CAPABILITY_INTERNET) && c.hasCapability(android.net.NetworkCapabilities.NET_CAPABILITY_NOT_VPN);
        }
        call.resolve(new JSObject().put("on", on));
    }

    @PluginMethod
    public void clipboard(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            ClipData d = ((ClipboardManager) getContext().getSystemService(Context.CLIPBOARD_SERVICE)).getPrimaryClip();
            call.resolve(new JSObject().put("text", d == null || d.getItemCount() == 0 ? "" : String.valueOf(d.getItemAt(0).coerceToText(getContext()))));
        });
    }

    /** This app itself is outside the VPN, so the speed test is sent through Xray's local port instead. */
    @PluginMethod
    public void testRoute(PluginCall call) {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.PROXY_OVERRIDE)) {
            if (Boolean.TRUE.equals(call.getBoolean("on"))) call.reject("unsupported"); else call.resolve();
            return;
        }
        ProxyController c = ProxyController.getInstance();
        if (Boolean.TRUE.equals(call.getBoolean("on")) && TunnelService.running)
            c.setProxyOverride(new ProxyConfig.Builder().addProxyRule("127.0.0.1:" + proxyPort).addBypassRule("localhost").build(), pool, call::resolve);
        else c.clearProxyOverride(pool, call::resolve);
    }

    @PluginMethod
    public void openUrl(PluginCall call) {
        String u = call.getString("url", "");
        if (u.startsWith("https://")) getActivity().startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(u)));
        call.resolve();
    }
}
