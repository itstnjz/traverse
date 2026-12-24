package ac.accountor.traverse;

import android.os.Bundle;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;

/** Its launcher entries are aliases in the manifest, one per icon. The first keeps the old name, so icons on home screens survive the update. */
public class AppActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle state) {
        registerPlugin(VpnPlugin.class);
        super.onCreate(state);
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                VpnPlugin.back();
            }
        });
    }
}
