package ac.accountor.traverse;

import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.os.IBinder;
import android.os.RemoteException;
import java.io.File;

/**
 * Lives in a small process of its own while the VPN is on. Android can end an app at any moment, for example together with
 * Google Play services, and it does not start a VPN again by itself. This notices it and does.
 */
public class Keeper extends Service {
    static final String LIFE = "life";

    /** What the VPN was started with. It exists for as long as the person wants the VPN to be on. */
    static File kept(Context c) { return new File(c.getNoBackupFilesDir(), "tunnel.json"); }

    @Override public IBinder onBind(Intent i) {
        IBinder life = i.getExtras() == null ? null : i.getExtras().getBinder(LIFE);
        try { if (life != null) life.linkToDeath(this::back, 0); } catch (RemoteException e) { back(); }
        return new android.os.Binder();
    }

    private void back() {
        if (!kept(this).exists()) return;
        Intent i = new Intent(this, TunnelService.class).setAction(TunnelService.START).putExtra("back", true);
        try { androidx.core.content.ContextCompat.startForegroundService(this, i); } catch (RuntimeException ignored) { /* the phone allows no start now; the app shows that the VPN is off */ }
    }
}
