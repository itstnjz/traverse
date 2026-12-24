package ac.accountor.traverse;

import android.content.ComponentName;
import android.content.Context;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageManager;

/** Chooses which of the launcher entries in the manifest is on. Each has the icon of one palette. */
final class Icons {
    private Icons() { }

    static void want(Context c, String k) {
        if (k != null && k.matches("[a-z]{2,12}")) Updater.prefs(c).edit().putString("icon", k).apply();
    }

    static synchronized void apply(Context c) {
        String k = Updater.prefs(c).getString("icon", "sky"), base = AppActivity.class.getPackage().getName() + ".", first = base + "MainActivity", name = "sky".equals(k) ? first : base + "Icon_" + k;
        PackageManager m = c.getPackageManager();
        try {
            ActivityInfo[] all = m.getPackageInfo(c.getPackageName(), PackageManager.GET_ACTIVITIES | PackageManager.MATCH_DISABLED_COMPONENTS).activities;
            boolean known = false;
            for (ActivityInfo a : all) known |= a.name.equals(name);
            if (!known) name = first;
            put(c, m, name, true, name.equals(first)); // the new one first, so there is never a moment without any
            for (ActivityInfo a : all) if (!a.name.equals(name) && (a.name.equals(first) || a.name.startsWith(base + "Icon_"))) put(c, m, a.name, false, a.name.equals(first));
        } catch (PackageManager.NameNotFoundException | RuntimeException ignored) { }
    }

    private static void put(Context c, PackageManager m, String name, boolean on, boolean byDefault) {
        ComponentName n = new ComponentName(c, name);
        int s = m.getComponentEnabledSetting(n);
        boolean now = s == PackageManager.COMPONENT_ENABLED_STATE_DEFAULT ? byDefault : s == PackageManager.COMPONENT_ENABLED_STATE_ENABLED;
        if (now != on) m.setComponentEnabledSetting(n, on ? PackageManager.COMPONENT_ENABLED_STATE_ENABLED : PackageManager.COMPONENT_ENABLED_STATE_DISABLED, PackageManager.DONT_KILL_APP);
    }
}
