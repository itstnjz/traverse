package ac.accountor.traverse;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URLDecoder;
import java.security.SecureRandom;
import java.util.Collections;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Signing in on a TV with a phone: a tiny page in the home network, at an address with a secret word that only the TV's screen
 * shows. It takes one text, the subscription link, and is open only while the sign-in page is.
 */
class PhoneSign {
    interface Taker { void take(String text); }

    private ServerSocket door;
    private String url = "", host = "";
    private ExecutorService pool;

    /** The address of the page, or "" without a home network. The same one for as long as the network stays the same. */
    synchronized String start(Taker t) throws Exception {
        InetAddress me = home();
        if (me == null) { stop(); return ""; }
        if (door != null && !door.isClosed() && me.getHostAddress().equals(host)) return url;
        stop();
        host = me.getHostAddress();
        StringBuilder w = new StringBuilder();
        SecureRandom r = new SecureRandom();
        for (int i = 0; i < 6; i++) w.append("abcdefghjkmnpqrstuvwxyz23456789".charAt(r.nextInt(31)));
        ServerSocket d = null;
        for (int p : new int[] {8090, 8181, 0}) try { d = new ServerSocket(p, 8, me); break; } catch (Exception ignored) { }
        if (d == null) return "";
        door = d;
        url = "http://" + host + ":" + d.getLocalPort() + "/" + w;
        pool = Executors.newFixedThreadPool(4);
        ServerSocket mine = d;
        ExecutorService p = pool;
        String path = "/" + w;
        new Thread(() -> {
            while (!mine.isClosed()) try { Socket s = mine.accept(); p.execute(() -> answer(s, path, t)); } catch (Exception e) { if (mine.isClosed()) return; }
        }, "phone-sign").start();
        return url;
    }

    synchronized void stop() {
        if (door != null) try { door.close(); } catch (Exception ignored) { }
        if (pool != null) pool.shutdown();
        door = null; pool = null; url = ""; host = "";
    }

    /** This TV's address in the home network. */
    static InetAddress home() throws Exception {
        InetAddress best = null;
        for (NetworkInterface n : Collections.list(NetworkInterface.getNetworkInterfaces())) {
            if (!n.isUp() || n.isLoopback() || n.isPointToPoint() || n.getName().startsWith("tun")) continue;
            for (InetAddress a : Collections.list(n.getInetAddresses())) if (a instanceof Inet4Address && a.isSiteLocalAddress() && (best == null || n.getName().startsWith("eth") || n.getName().startsWith("wlan"))) best = a;
        }
        return best;
    }

    private static String line(InputStream in) throws Exception {
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        for (int c; (c = in.read()) >= 0 && c != '\n'; ) { if (c != '\r') b.write(c); if (b.size() > 8192) throw new Exception("long"); }
        return b.toString("UTF-8");
    }

    private static void answer(Socket s, String path, Taker t) {
        try (Socket x = s) {
            x.setSoTimeout(8000);
            InputStream in = new BufferedInputStream(x.getInputStream());
            String[] ask = line(in).split(" ");
            int size = 0; boolean fa = false;
            for (String h; !(h = line(in)).isEmpty(); ) {
                String l = h.toLowerCase(Locale.ROOT);
                if (l.startsWith("content-length:")) size = Integer.parseInt(l.substring(15).trim());
                if (l.startsWith("accept-language:")) fa = l.substring(16).trim().startsWith("fa");
            }
            if (ask.length < 2 || !ask[1].equals(path)) { send(x, "404 Not Found", "", "text/plain"); return; }
            if (!ask[0].equals("POST")) { send(x, "200 OK", page(fa, false), "text/html"); return; }
            if (size < 0 || size > 65536) { send(x, "413 Too Large", "", "text/plain"); return; }
            byte[] b = new byte[size];
            for (int n = 0, k; n < size; n += k) if ((k = in.read(b, n, size - n)) < 0) throw new Exception("short");
            String body = new String(b, "UTF-8"), text = body.startsWith("link=") ? URLDecoder.decode(body.substring(5), "UTF-8").trim() : "";
            if (text.isEmpty()) { send(x, "200 OK", page(fa, false), "text/html"); return; }
            send(x, "200 OK", page(fa, true), "text/html");
            t.take(text);
        } catch (Exception ignored) { }
    }

    private static void send(Socket s, String code, String body, String type) throws Exception {
        byte[] b = body.getBytes("UTF-8");
        s.getOutputStream().write(("HTTP/1.1 " + code + "\r\nContent-Type: " + type + "; charset=utf-8\r\nContent-Length: " + b.length + "\r\nCache-Control: no-store\r\nReferrer-Policy: no-referrer\r\nConnection: close\r\n\r\n").getBytes("UTF-8"));
        s.getOutputStream().write(b);
        s.getOutputStream().flush();
    }

    static String page(boolean fa, boolean done) {
        String css = "*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;font:17px/1.6 system-ui,sans-serif;background:linear-gradient(#dcebfa,#eaf3ee);color:#0b1f3a}main{width:100%;max-width:420px}h1{font-size:27px;line-height:1.25;margin:0 0 6px;letter-spacing:-.02em}[dir=rtl] h1{letter-spacing:0}p{margin:0 0 18px;color:#4a5b73}textarea{width:100%;height:112px;border:0;border-radius:20px;padding:15px;font:16px/1.4 system-ui;direction:ltr;background:#fff;color:inherit;box-shadow:0 2px 14px #1a3a661f;resize:none}button{width:100%;margin-top:14px;border:0;border-radius:28px;padding:16px;font:600 17px system-ui,sans-serif;background:#1f6feb;color:#fff}@media(prefers-color-scheme:dark){body{background:linear-gradient(#12274a,#0c0e12);color:#f2f6fc}p{color:#a5b4ca}textarea{background:#ffffff1a}}";
        String h = fa ? (done ? "انجام شد" : "ورود در تلویزیون") : (done ? "Done" : "Sign in on your TV");
        String p = fa ? (done ? "لینک به تلویزیون رسید. حالا به تلویزیون نگاه کنید." : "لینک اشتراک AcclineVPN را اینجا بچسبانید تا به تلویزیون برسد.") : (done ? "Your TV has the link. Look at the TV now." : "Paste your AcclineVPN subscription link here. It goes straight to your TV.");
        return "<!doctype html><html lang=" + (fa ? "fa dir=rtl" : "en") + "><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'><title>AcclineVPN</title><style>" + css + "</style><main><h1>" + h + "</h1><p>" + p + "</p>"
            + (done ? "" : "<form method=post><textarea name=link placeholder='https://' autocomplete=off autocapitalize=off spellcheck=false required autofocus></textarea><button>" + (fa ? "ارسال به تلویزیون" : "Send to TV") + "</button></form>") + "</main></html>";
    }
}
