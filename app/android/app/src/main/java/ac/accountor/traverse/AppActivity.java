package ac.accountor.traverse;

import android.os.Bundle;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;

/** Its launcher entries are aliases in the manifest, one per icon. The first keeps the old name, so icons on home screens survive the update. */
public class AppActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle state) {
        registerPlugin(VpnPlugin.class);
        boolean tv = VpnPlugin.tv(this);
        if (tv) config = new com.getcapacitor.CapConfig.Builder(this).setBackgroundColor("#0b1a33").setZoomableWebView(false).setAppendedUserAgentString("AcclineTV").create(); // the page then has its layout for TVs
        super.onCreate(state);
        if (tv) getBridge().getWebView().requestFocus();
        int page = Updater.prefs(this).getInt("page", 0);
        if (page != 0) paint(this, getBridge().getWebView(), page);
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                VpnPlugin.back();
            }
        });
    }

    /** What a notification about an update says is in the app itself, too. */
    @Override
    public void onResume() { super.onResume(); Updater.quiet(this); }

    /** One color for everything around the page: the window, the space behind the system bars, and the empty web view. */
    static void paint(android.app.Activity a, android.view.View web, int color) {
        android.view.Window w = a.getWindow();
        w.setBackgroundDrawable(new android.graphics.drawable.ColorDrawable(color));
        if (android.os.Build.VERSION.SDK_INT < 35) {
            w.setStatusBarColor(color);
            w.setNavigationBarColor(color);
        }
        web.setBackgroundColor(color);
        if (web.getParent() instanceof android.view.View) ((android.view.View) web.getParent()).setBackgroundColor(color);
    }
}
