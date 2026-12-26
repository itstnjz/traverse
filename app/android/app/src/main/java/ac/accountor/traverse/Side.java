package ac.accountor.traverse;

import android.content.Context;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;

/** The small program for TUIC, AnyTLS and Mieru (see app/side). It runs next to Xray and ends with it. */
final class Side {
    private static Process now;

    /** Starts it for these servers and waits until its doors are open. An empty list only ends the last one. */
    static synchronized void start(Context c, JSONArray list) throws Exception {
        stop();
        if (list == null || list.length() == 0) return;
        File conf = new File(c.getNoBackupFilesDir(), "side.json");
        try (FileOutputStream o = new FileOutputStream(conf)) { o.write(list.toString().getBytes("UTF-8")); }
        Process p = new ProcessBuilder(c.getApplicationInfo().nativeLibraryDir + "/libside.so", conf.getPath()).redirectErrorStream(true).start();
        now = p;
        StringBuilder said = new StringBuilder();
        java.util.concurrent.CountDownLatch up = new java.util.concurrent.CountDownLatch(1);
        Thread t = new Thread(() -> { // what it says is read to the end, or it would stand still one day
            try (InputStream in = p.getInputStream()) {
                byte[] b = new byte[2048];
                for (int n; (n = in.read(b)) > 0; ) {
                    synchronized (said) { said.append(new String(b, 0, n, "UTF-8")); if (said.length() > 2000) said.delete(0, said.length() - 600); }
                    up.countDown();
                }
            } catch (Exception ignored) { }
            up.countDown();
        }, "side");
        t.setDaemon(true);
        t.start();
        boolean spoke = up.await(6, TimeUnit.SECONDS);
        conf.delete();
        String s; synchronized (said) { s = said.toString().trim(); }
        if (!spoke || !s.startsWith("ready")) { stop(); throw new IllegalStateException(s.isEmpty() ? "The program for this protocol did not start" : s); }
    }

    static synchronized boolean dead() { if (now == null) return false; try { now.exitValue(); return true; } catch (IllegalThreadStateException e) { return false; } }

    static synchronized void stop() { if (now != null) now.destroy(); now = null; }
}
