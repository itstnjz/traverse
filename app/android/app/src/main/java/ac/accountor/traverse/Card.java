package ac.accountor.traverse;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.os.Build;
import android.util.Base64;
import android.view.View;
import android.widget.RemoteViews;
import androidx.core.app.NotificationCompat;
import java.util.Locale;
import org.json.JSONObject;

/** The notification: flag, place, address, speeds and a disconnect button, in the colors that the person chose. */
public class Card extends BroadcastReceiver {
    static final String OFF = "ac.accountor.traverse.OFF";
    static volatile JSONObject data = new JSONObject();
    static volatile double down, up;
    static volatile long ping;
    private static String flagText = "";
    private static Bitmap flag;

    static boolean wanted(Context c) { return Updater.prefs(c).getBoolean("note", true); }

    /** Takes over what the app shows. Everything in it is optional, so a notification can always be built. */
    static void set(Context c, String json) throws Exception {
        JSONObject d = new JSONObject(json);
        data = d;
        ping = d.optLong("ms");
        Updater.prefs(c).edit().putBoolean("note", d.optBoolean("note", true)).putBoolean("alert", d.optBoolean("alert", true)).apply();
    }

    static boolean warns(Context c) { return Updater.prefs(c).getBoolean("alert", true); }
    private static volatile String told = "";

    /**
     * Says once that the connection was interrupted, with a sound: "drop" while another route is looked for, "net" without
     * internet, "end" when the VPN stopped by itself. An empty kind takes it back.
     */
    static synchronized void warn(Context c, String kind) {
        if (kind.equals(told)) return;
        told = kind;
        JSONObject w = data.optJSONObject("words");
        if (kind.isEmpty() || !warns(c)) { alert(c, "", ""); return; }
        String title = w == null ? "" : w.optString(kind), text = w == null ? "" : w.optString(kind + "2");
        alert(c, title.isEmpty() ? c.getString(R.string.dropped) : title, text);
    }

    static void alert(Context c, String title, String text) {
        NotificationManager m = c.getSystemService(NotificationManager.class);
        try {
            if (title.isEmpty()) { m.cancel(5); return; }
            if (Build.VERSION.SDK_INT >= 26) m.createNotificationChannel(new NotificationChannel("alerts", c.getString(R.string.alerts), NotificationManager.IMPORTANCE_HIGH));
            PendingIntent open = PendingIntent.getActivity(c, 0, new Intent(c, AppActivity.class), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
            m.notify(5, new NotificationCompat.Builder(c, "alerts").setSmallIcon(R.drawable.ic_stat).setContentTitle(title).setContentText(text).setStyle(new NotificationCompat.BigTextStyle().bigText(text)).setColor(color(data.optJSONObject("colors") == null ? new JSONObject() : data.optJSONObject("colors"), "accent", Color.rgb(31, 143, 251))).setPriority(NotificationCompat.PRIORITY_HIGH).setDefaults(NotificationCompat.DEFAULT_ALL).setAutoCancel(true).setContentIntent(open).build());
        } catch (RuntimeException ignored) { }
    }

    private static int color(JSONObject o, String k, int other) {
        try { return Color.parseColor(o.getString(k)); } catch (Exception e) { return other; }
    }

    private static synchronized Bitmap flag(JSONObject d) {
        String s = d.optString("flag");
        if (!s.equals(flagText)) {
            flagText = s;
            byte[] b = Base64.decode(s, Base64.DEFAULT);
            flag = s.isEmpty() ? null : BitmapFactory.decodeByteArray(b, 0, b.length);
        }
        return flag;
    }

    private static String speed(double v) { return String.format(Locale.US, v >= 100 ? "%.0f Mbps" : "%.1f Mbps", v); }

    static Notification build(Context c, boolean tunnel, String fallback) {
        NotificationManager m = c.getSystemService(NotificationManager.class);
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel h = new NotificationChannel("vpn", "VPN", NotificationManager.IMPORTANCE_LOW);
            h.setShowBadge(false);
            m.createNotificationChannel(h);
        }
        int f = PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT;
        PendingIntent open = PendingIntent.getActivity(c, 0, new Intent(c, AppActivity.class), f);
        PendingIntent stop = tunnel ? PendingIntent.getService(c, 1, new Intent(c, TunnelService.class).setAction(TunnelService.STOP), f) : PendingIntent.getBroadcast(c, 4, new Intent(c, Card.class).setAction(OFF), f);
        JSONObject d = data, k = d.optJSONObject("colors"), w = d.optJSONObject("words");
        NotificationCompat.Builder b = new NotificationCompat.Builder(c, "vpn").setSmallIcon(R.drawable.ic_stat).setOngoing(tunnel).setShowWhen(false).setOnlyAlertOnce(true).setSilent(true).setContentIntent(open).setCategory(NotificationCompat.CATEGORY_SERVICE);
        if (k == null || w == null) return b.setContentTitle("AcclineVPN").setContentText(fallback).addAction(0, c.getString(R.string.disconnect), stop).build();
        boolean on = "on".equals(d.optString("st")), stats = on && tunnel;
        String title = d.optString("title"), ip = d.optString("ip"), who = on ? d.optString("proto") : w.optString("state"), addr = ip.isEmpty() ? who : who + ": \u2066" + ip + "\u2069";
        int ink = color(k, "ink", Color.WHITE), mute = color(k, "mute", Color.LTGRAY), accent = color(k, "accent", Color.CYAN), dir = "fa".equals(d.optString("lang")) ? View.LAYOUT_DIRECTION_RTL : View.LAYOUT_DIRECTION_LTR;
        RemoteViews big = new RemoteViews(c.getPackageName(), R.layout.note_big), small = new RemoteViews(c.getPackageName(), R.layout.note_small);
        for (RemoteViews v : new RemoteViews[] {big, small}) {
            v.setInt(R.id.root, "setLayoutDirection", dir);
            v.setTextViewText(R.id.title, title);
            Bitmap i = flag(d);
            v.setViewVisibility(R.id.flag, i == null ? View.GONE : View.VISIBLE);
            if (i != null) v.setImageViewBitmap(R.id.flag, i);
        }
        small.setTextViewText(R.id.addr, stats ? "\u2066\u2193 " + speed(down) + "   \u2191 " + speed(up) + "\u2069" : addr);
        big.setInt(R.id.fill, "setColorFilter", color(k, "card", Color.BLACK));
        big.setInt(R.id.act_fill, "setColorFilter", color(k, "deep", Color.WHITE));
        big.setTextColor(R.id.act_text, color(k, "on", Color.BLACK));
        big.setTextViewText(R.id.act_text, w.optString("act"));
        big.setTextColor(R.id.title, ink);
        big.setTextColor(R.id.addr, mute);
        big.setTextViewText(R.id.addr, addr);
        int[][] ids = {{R.id.down_k, R.id.down}, {R.id.up_k, R.id.up}, {R.id.ping_k, R.id.ping}};
        String[] names = {w.optString("down"), w.optString("up"), w.optString("ping")}, values = {stats ? speed(down) : "\u2013", stats ? speed(up) : "\u2013", ping > 0 ? ping + " ms" : "\u2013"};
        for (int i = 0; i < 3; i++) {
            big.setTextViewText(ids[i][0], names[i]);
            big.setTextColor(ids[i][0], mute);
            big.setTextViewText(ids[i][1], "\u2066" + values[i] + "\u2069");
            big.setTextColor(ids[i][1], ink);
        }
        big.setOnClickPendingIntent(R.id.act, stop);
        return b.setSubText(w.optString("safe")).setContentTitle(title).setContentText(addr).setCustomContentView(small).setCustomBigContentView(big).setStyle(new NotificationCompat.DecoratedCustomViewStyle()).setColor(accent).build();
    }

    static void post(Context c, boolean tunnel, String fallback) {
        try { c.getSystemService(NotificationManager.class).notify(1, build(c, tunnel, fallback)); } catch (RuntimeException ignored) { }
    }

    /** The button while Android's own IKEv2 is on. The app ends it properly if it is running. */
    @Override
    public void onReceive(Context c, Intent i) {
        if (!OFF.equals(i.getAction())) return;
        c.getSystemService(NotificationManager.class).cancel(1);
        Runnable r = VpnPlugin.act;
        if (r != null) r.run();
        else if (Build.VERSION.SDK_INT >= 30) {
            PendingResult p = goAsync();
            IkeService.set(c.getApplicationContext(), false);
            new Thread(() -> { try { Ikev2.stop(c.getApplicationContext()); } finally { p.finish(); } }).start();
        }
    }
}
