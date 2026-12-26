package ac.accountor.traverse;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.RandomAccessFile;
import java.net.HttpURLConnection;
import java.security.MessageDigest;
import java.util.ArrayDeque;
import java.util.BitSet;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Downloads one file in pieces, several at a time and from every source at once. Pieces that arrived are kept: when the
 * connection drops the download waits, and it goes on from there, also after the app was closed.
 */
final class Fetch {
    static final int PIECE = 1 << 19, PART = 80 << 20, LANES = 6;

    static final class Source {
        final String url;
        final boolean vpn;
        double rate = -1;
        int bad, gone;
        long until;
        Source(String url, boolean vpn) { this.url = url; this.vpn = vpn; }
    }
    interface Open { HttpURLConnection open(String url, boolean vpn, String range) throws IOException; }
    interface Say { void now(int percent, boolean paused); }
    interface Go { boolean on(); }
    static final class Gone extends IOException { Gone(String m) { super(m); } }

    private final long size;
    private final int count;
    private final String name, sha;
    private final JSONArray parts;
    private final File to, part, map;
    private final List<Source> sources;
    private final Open net;
    private final Say say;
    private final Go go;
    private final BitSet have = new BitSet();
    private final ArrayDeque<Integer> todo = new ArrayDeque<>();
    private long got, flying, kept;
    private int shown = -1;
    private boolean paused, over, one;

    Fetch(JSONObject f, File to, List<Source> sources, Open net, Say say, Go go) throws Exception {
        size = f.getLong("size"); name = f.getString("name"); sha = f.getString("sha256"); parts = f.getJSONArray("parts");
        this.to = to; part = new File(to.getPath() + ".part"); map = new File(to.getPath() + ".map");
        this.sources = sources; this.net = net; this.say = say; this.go = go;
        count = (int) ((size + PIECE - 1) / PIECE);
    }

    static String hash(File f) throws Exception {
        MessageDigest h = MessageDigest.getInstance("SHA-256");
        byte[] b = new byte[1 << 17];
        try (InputStream in = new FileInputStream(f)) { for (int n; (n = in.read(b)) > 0; ) h.update(b, 0, n); }
        return hex(h.digest());
    }
    static String hex(byte[] b) {
        StringBuilder s = new StringBuilder(b.length * 2);
        for (byte x : b) s.append(Character.forDigit((x >> 4) & 15, 16)).append(Character.forDigit(x & 15, 16));
        return s.toString();
    }

    /** True when the complete file is there, false when it was told to stop. Throws Gone when no source has it any more. */
    boolean run() throws Exception {
        if (to.length() == size && hash(to).equals(sha)) return true;
        for (int round = 0; ; round++) {
            have.clear(); todo.clear(); got = flying = 0; over = false;
            one = round > 0; // the pieces did not fit together, so a source had another file of that name: now only the first, which offered this release
            if (part.length() == size && map.exists()) try (FileInputStream i = new FileInputStream(map)) {
                byte[] b = new byte[(int) map.length()];
                int n = 0;
                for (int k; n < b.length && (k = i.read(b, n, b.length - n)) > 0; ) n += k;
                have.or(BitSet.valueOf(b));
                have.clear(count, Math.max(count, have.length()));
            } catch (Exception e) { have.clear(); }
            for (int i = 0; i < count; i++) if (have.get(i)) got += length(i); else todo.add(i);
            try (RandomAccessFile o = new RandomAccessFile(part, "rw")) {
                o.setLength(size);
                tell();
                Thread[] l = new Thread[Math.max(1, Math.min(LANES, todo.size()))];
                for (int i = 0; i < l.length; i++) { int lane = i; l[i] = new Thread(() -> lane(o, lane), "update-" + i); l[i].start(); }
                for (Thread t : l) t.join();
                keep(o);
            }
            if (!go.on()) return false;
            if (!todo.isEmpty()) throw new Gone("gone");
            if (hash(part).equals(sha)) { map.delete(); if (!part.renameTo(to)) throw new IOException("rename"); say.now(100, false); return true; }
            part.delete(); map.delete();
            if (round > 0) throw new IOException("damaged");
        }
    }

    private boolean mine(Source s) { return !one || s.url.equals(sources.get(0).url); }
    private int length(int i) { return (int) Math.min(PIECE, size - (long) i * PIECE); }
    private synchronized void tell() {
        int p = (int) Math.min(99, (got + flying) * 100 / size);
        if (p == shown && !paused) return;
        shown = p; say.now(p, paused);
    }
    private synchronized void keep(RandomAccessFile o) {
        try {
            o.getFD().sync();
            File n = new File(map.getPath() + ".new");
            try (FileOutputStream w = new FileOutputStream(n)) { w.write(have.toByteArray()); }
            n.renameTo(map);
        } catch (IOException ignored) { }
        kept = System.currentTimeMillis();
    }

    /** The quickest source so far; now and then another one gets a try. */
    private synchronized Source choose(int lane) {
        long now = System.currentTimeMillis();
        Source best = null, fresh = null;
        int open = 0, k = 0;
        for (Source s : sources) if (s.until < now && mine(s)) {
            open++;
            if (s.rate < 0) { if (fresh == null || (++k) % 2 == lane % 2) fresh = s; }
            else if (best == null || s.rate > best.rate) best = s;
        }
        if (open == 0) return null;
        if (fresh != null && (best == null || lane % 2 == 1)) return fresh;
        if (Math.random() < 0.06) for (Source s : sources) if (s.until < now && s != best && mine(s)) return s;
        return best != null ? best : fresh;
    }

    private void lane(RandomAccessFile o, int lane) {
        while (go.on()) {
            Source s = choose(lane);
            int i;
            synchronized (this) {
                if (todo.isEmpty() || over) return;
                if (s == null) {
                    boolean all = true;
                    for (Source x : sources) all &= x.gone > 2 || !mine(x);
                    if (all) { over = true; return; }
                    if (!paused) { paused = true; tell(); }
                }
                i = s == null ? -1 : todo.poll();
            }
            if (s == null) { try { Thread.sleep(400 + lane * 30L); } catch (InterruptedException e) { return; } continue; }
            long t = System.nanoTime();
            try {
                byte[] b = piece(s, i);
                synchronized (this) {
                    o.seek((long) i * PIECE); o.write(b);
                    have.set(i); got += b.length; flying -= b.length;
                    double v = b.length / Math.max(1e6, System.nanoTime() - t);
                    s.rate = s.rate < 0 ? v : s.rate * 0.7 + v * 0.3;
                    s.bad = s.gone = 0;
                    if (paused) { paused = false; tell(); }
                    if (System.currentTimeMillis() - kept > 1500) keep(o);
                }
            } catch (Exception e) {
                synchronized (this) {
                    todo.addFirst(i);
                    s.bad++;
                    if (e instanceof Gone) s.gone++;
                    s.rate = Math.max(0, s.rate) / 2;
                    s.until = System.currentTimeMillis() + (e instanceof Gone ? 4000 : new int[] {1500, 3000, 6000, 10000}[Math.min(3, s.bad - 1)]);
                }
            }
        }
    }

    private byte[] piece(Source s, int i) throws Exception {
        int n = length(i), k = 0;
        long from = (long) i * PIECE;
        boolean github = s.url.startsWith("https://raw.githubusercontent.com/"), many = github && parts.length() > 1; // it holds large files in parts
        long at = many ? from % PART : from;
        HttpURLConnection c = null;
        byte[] b = new byte[n];
        try {
            c = net.open(s.url + (github ? parts.getString(many ? (int) (from / PART) : 0) : name), s.vpn, "bytes=" + at + "-" + (at + n - 1));
            int code = c.getResponseCode();
            if (code != 206 && !(code == 200 && size == n && !many)) { if (code < 500 && code != 429) throw new Gone("status " + code); throw new IOException("status " + code); }
            int told = c.getContentLength();
            if (told >= 0 && told != n) throw new Gone("length");
            String range = c.getHeaderField("Content-Range");
            int slash = range == null ? -1 : range.lastIndexOf('/');
            if (slash > 0 && range.substring(slash + 1).matches("\\d+") && Long.parseLong(range.substring(slash + 1)) != (many ? Math.min(PART, size - from / PART * PART) : size)) throw new Gone("another release");
            try (InputStream in = c.getInputStream()) {
                for (int r; k < n && (r = in.read(b, k, n - k)) > 0; ) {
                    k += r;
                    synchronized (this) { flying += r; }
                    tell();
                    if (!go.on()) throw new IOException("stopped");
                }
            }
            if (k != n) throw new IOException("cut off");
            return b;
        } catch (Exception e) {
            synchronized (this) { flying -= k; }
            throw e;
        } finally { if (c != null && k != n) c.disconnect(); }
    }
}
