package com.loupgarou.narrator;

import android.app.Activity;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.view.WindowManager;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.IOException;
import java.util.Map;

/** Shows the narrator's page, which is bundled in the app, on the whole screen. */
public class NarratorActivity extends Activity {
    /** Reserved by Android for apps' own files: never reaches the network. */
    private static final String HOST = "appassets.androidplatform.net";

    private static final Map<String, String> TYPES = Map.of(
        "html", "text/html",
        "js", "text/javascript",
        "json", "application/json",
        "glb", "model/gltf-binary",
        "jpg", "image/jpeg",
        "mp3", "audio/mpeg");

    private WebView page;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        WebView.setWebContentsDebuggingEnabled(true);

        page = new WebView(this);
        page.setBackgroundColor(Color.BLACK);
        page.setSystemUiVisibility(
            View.SYSTEM_UI_FLAG_FULLSCREEN
                | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
        WebSettings settings = page.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        page.setWebViewClient(new BundledFiles());
        setContentView(page);
        page.requestFocus();
        page.loadUrl("https://" + HOST + "/index.html");
    }

    /** Back leaves the game first, then the app. */
    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        page.evaluateJavascript("window.goBack ? goBack() : false", handled -> {
            if (!"true".equals(handled)) finish();
        });
    }

    @Override
    protected void onPause() {
        super.onPause();
        page.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        page.onResume();
    }

    @Override
    protected void onDestroy() {
        page.destroy();
        super.onDestroy();
    }

    private class BundledFiles extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri url = request.getUrl();

            if (!HOST.equals(url.getHost())) return null;
            String path = url.getPath().substring(1);
            String type = TYPES.get(path.substring(path.lastIndexOf('.') + 1));

            try {
                return new WebResourceResponse(type, null, getAssets().open(path));
            } catch (IOException missing) {
                return new WebResourceResponse(
                    "text/plain", null, 404, "Not Found", Map.of(), null);
            }
        }
    }
}
