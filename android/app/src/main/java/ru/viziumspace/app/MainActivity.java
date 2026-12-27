package ru.viziumspace.app;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // Enable edge-to-edge before the WebView is created so the system bar insets
        // (including the bottom navigation bar) reach the WebView.
        EdgeToEdge.enable(this);
        super.onCreate(savedInstanceState);
    }
}
