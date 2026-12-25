package ac.accountor.traverse;

import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInstaller;

/** Hears from Android how an update is going, and that it is done. */
public class UpdateReceiver extends BroadcastReceiver {
    static final String STATUS = "ac.accountor.traverse.UPDATE";

    @Override
    @SuppressWarnings("deprecation")
    public void onReceive(Context c, Intent i) {
        if (Intent.ACTION_MY_PACKAGE_REPLACED.equals(i.getAction())) {
            try { Updater.note(c, c.getString(R.string.update_done, Updater.installed(c)), c.getString(R.string.update_open), Updater.open(c)); } catch (Exception ignored) { }
            return;
        }
        if (!STATUS.equals(i.getAction())) return;
        int s = i.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        if (s == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            Intent ask = i.getParcelableExtra(Intent.EXTRA_INTENT);
            if (ask == null) return;
            ask.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            if (Updater.visible()) try { c.startActivity(ask); return; } catch (Exception ignored) { }
            Updater.note(c, c.getString(R.string.update_title, Updater.version), c.getString(R.string.update_ready), PendingIntent.getActivity(c, 3, ask, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
        } else if (s == PackageInstaller.STATUS_FAILURE_ABORTED) Updater.ended(null);
        else if (s != PackageInstaller.STATUS_SUCCESS) Updater.ended(s == PackageInstaller.STATUS_FAILURE_CONFLICT || s == PackageInstaller.STATUS_FAILURE_INCOMPATIBLE
            ? "This version was installed with an older key. Remove AcclineVPN once and install it again from your subscription page." : s == PackageInstaller.STATUS_FAILURE_STORAGE ? "Your phone has too little free space for the update." : "The update could not be installed. Try again.");
    }
}
