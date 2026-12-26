package ac.accountor.traverse;

import java.io.ByteArrayOutputStream;
import java.io.DataInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.RandomAccessFile;
import java.security.MessageDigest;
import java.util.HashMap;
import java.util.Map;
import java.util.zip.GZIPInputStream;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Makes the new app file out of the installed one and what changed (scripts/patch.mjs). An APK is a zip, so its pieces are
 * the packed files inside; those that are the same are copied. The result is the release exactly, which its checksum proves.
 */
final class Patch {
    private Patch() { }

    /** The packed files inside an APK: checksum -> {place, length}. */
    static Map<String, long[]> pieces(File apk) throws Exception {
        Map<String, long[]> m = new HashMap<>();
        try (RandomAccessFile f = new RandomAccessFile(apk, "r")) {
            long e = f.length() - 22;
            while (e >= 0 && int4(f, e) != 0x06054b50L) e--;
            if (e < 0) throw new IOException("no zip");
            int n = int2(f, e + 10);
            byte[] dir = new byte[(int) int4(f, e + 12)];
            f.seek(int4(f, e + 16)); f.readFully(dir);
            byte[] b = new byte[1 << 17];
            for (int i = 0, at = 0; i < n; i++) {
                long size = u4(dir, at + 20), head = u4(dir, at + 42);
                if (size >= 2048) {
                    long from = head + 30 + int2(f, head + 26) + int2(f, head + 28);
                    MessageDigest h = MessageDigest.getInstance("SHA-256");
                    f.seek(from);
                    for (long left = size; left > 0; ) { int k = f.read(b, 0, (int) Math.min(b.length, left)); if (k < 0) throw new IOException("short"); h.update(b, 0, k); left -= k; }
                    m.put(Fetch.hex(h.digest()), new long[] {from, size});
                }
                at += 46 + u2(dir, at + 28) + u2(dir, at + 30) + u2(dir, at + 32);
            }
        }
        return m;
    }
    private static int u2(byte[] b, int i) { return (b[i] & 255) | (b[i + 1] & 255) << 8; }
    private static long u4(byte[] b, int i) { return u2(b, i) | (long) u2(b, i + 2) << 16; }
    private static int int2(RandomAccessFile f, long at) throws IOException { f.seek(at); int a = f.read(); return a | f.read() << 8; }
    private static long int4(RandomAccessFile f, long at) throws IOException { long a = int2(f, at); return a | (long) int2(f, at + 2) << 16; }

    static void apply(File patch, File old, File to, String sha) throws Exception {
        byte[] data;
        JSONObject head;
        try (DataInputStream in = new DataInputStream(new GZIPInputStream(new FileInputStream(patch), 1 << 16))) {
            byte[] h = new byte[8];
            in.readFully(h);
            if (h[0] != 'A' || h[1] != 'V' || h[2] != 'P' || h[3] != '1') throw new IOException("format");
            byte[] j = new byte[(int) Math.min(8 << 20, u4(h, 4))];
            in.readFully(j);
            head = new JSONObject(new String(j, "UTF-8"));
            ByteArrayOutputStream o = new ByteArrayOutputStream(4 << 20);
            byte[] b = new byte[1 << 16];
            for (int n; (n = in.read(b)) > 0; ) o.write(b, 0, n);
            data = o.toByteArray();
        }
        if (!head.getString("sha256").equals(sha)) throw new IOException("another release");
        Map<String, long[]> have = pieces(old);
        JSONArray l = head.getJSONArray("files");
        for (int i = 0; i < l.length(); i++) if (!l.getJSONObject(i).has("at") && !have.containsKey(l.getJSONObject(i).getString("h"))) throw new IOException("missing " + i);
        File tmp = new File(to.getPath() + ".tmp");
        MessageDigest all = MessageDigest.getInstance("SHA-256");
        try (RandomAccessFile f = new RandomAccessFile(old, "r"); FileOutputStream o = new FileOutputStream(tmp)) {
            byte[] b = new byte[1 << 17];
            for (int i = 0; i < l.length(); i++) {
                JSONObject x = l.getJSONObject(i);
                if (x.has("at")) { o.write(data, x.getInt("at"), x.getInt("s")); all.update(data, x.getInt("at"), x.getInt("s")); continue; }
                long[] p = have.get(x.getString("h"));
                f.seek(p[0]);
                for (long left = p[1]; left > 0; ) { int k = f.read(b, 0, (int) Math.min(b.length, left)); if (k < 0) throw new IOException("short"); o.write(b, 0, k); all.update(b, 0, k); left -= k; }
            }
            o.getFD().sync();
        }
        if (!Fetch.hex(all.digest()).equals(sha)) { tmp.delete(); throw new IOException("damaged"); }
        if (!tmp.renameTo(to)) throw new IOException("rename");
    }
}
