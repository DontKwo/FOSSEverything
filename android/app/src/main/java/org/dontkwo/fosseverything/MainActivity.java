package org.dontkwo.fosseverything;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.annotation.Nullable;
import androidx.appcompat.app.AppCompatActivity;
import androidx.webkit.WebViewAssetLoader;
import java.io.IOException;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.List;

public class MainActivity extends AppCompatActivity {
    private static final String APP_ORIGIN = "https://appassets.androidplatform.net";
    private WebView webView;
    private WebViewAssetLoader assetLoader;
    private ValueCallback<Uri[]> pendingFileCallback;
    private ActivityResultLauncher<Intent> filePickerLauncher;
    private ActivityResultLauncher<Intent> fileSaveLauncher;
    private byte[] pendingSaveBytes;

    private final class FossAndroidBridge {
        @JavascriptInterface
        public void saveFile(String filename, String base64Data) {
            if (base64Data == null || base64Data.isEmpty()) {
                return;
            }
            byte[] decoded;
            try {
                decoded = Base64.decode(base64Data, Base64.DEFAULT);
            } catch (IllegalArgumentException ignored) {
                return;
            }
            String cleanName = (filename == null || filename.trim().isEmpty()) ? "foss_export.bin" : filename.trim();
            runOnUiThread(() -> {
                pendingSaveBytes = decoded;
                Intent saveIntent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                saveIntent.addCategory(Intent.CATEGORY_OPENABLE);
                saveIntent.setType("*/*");
                saveIntent.putExtra(Intent.EXTRA_TITLE, cleanName);
                try {
                    fileSaveLauncher.launch(saveIntent);
                } catch (ActivityNotFoundException ignored) {
                    pendingSaveBytes = null;
                }
            });
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(@Nullable Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        filePickerLauncher = registerForActivityResult(
            new ActivityResultContracts.StartActivityForResult(),
            result -> {
                if (pendingFileCallback == null) {
                    return;
                }
                Uri[] uris = null;
                Intent data = result.getData();
                if (result.getResultCode() == Activity.RESULT_OK && data != null) {
                    ClipData clip = data.getClipData();
                    if (clip != null && clip.getItemCount() > 0) {
                        List<Uri> picked = new ArrayList<>();
                        for (int i = 0; i < clip.getItemCount(); i++) {
                            picked.add(clip.getItemAt(i).getUri());
                        }
                        uris = picked.toArray(new Uri[0]);
                    } else if (data.getData() != null) {
                        uris = new Uri[]{ data.getData() };
                    }
                }
                pendingFileCallback.onReceiveValue(uris);
                pendingFileCallback = null;
            }
        );

        fileSaveLauncher = registerForActivityResult(
            new ActivityResultContracts.StartActivityForResult(),
            result -> {
                byte[] bytes = pendingSaveBytes;
                pendingSaveBytes = null;
                Intent data = result.getData();
                if (result.getResultCode() != Activity.RESULT_OK || data == null || data.getData() == null || bytes == null) {
                    return;
                }
                Uri outUri = data.getData();
                try (OutputStream out = getContentResolver().openOutputStream(outUri)) {
                    if (out != null) {
                        out.write(bytes);
                        out.flush();
                    }
                } catch (IOException ignored) {
                    // User save target closed or unreachable.
                }
            }
        );

        webView = new WebView(this);
        webView.setOverScrollMode(WebView.OVER_SCROLL_ALWAYS);
        webView.addJavascriptInterface(new FossAndroidBridge(), "FOSSAndroid");
        setContentView(webView);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true);

        assetLoader = new WebViewAssetLoader.Builder()
            .setDomain("appassets.androidplatform.net")
            .addPathHandler("/", new WebViewAssetLoader.AssetsPathHandler(this))
            .build();

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(
                WebView view,
                ValueCallback<Uri[]> filePathCallback,
                FileChooserParams fileChooserParams
            ) {
                if (pendingFileCallback != null) {
                    pendingFileCallback.onReceiveValue(null);
                }
                pendingFileCallback = filePathCallback;
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("*/*");
                intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                filePickerLauncher.launch(Intent.createChooser(intent, "Select file"));
                return true;
            }
        });

        webView.setWebViewClient(new WebViewClient() {
            @Nullable
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return assetLoader.shouldInterceptRequest(request.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String url = uri.toString();
                if (url.startsWith(APP_ORIGIN + "/")) {
                    return false;
                }
                if (!request.isForMainFrame()) {
                    return true;
                }
                String scheme = uri.getScheme();
                if ("https".equalsIgnoreCase(scheme)) {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, uri));
                    } catch (ActivityNotFoundException ignored) {
                        // Ignore when no browser handler is installed.
                    }
                }
                return true;
            }
        });
        webView.loadUrl(APP_ORIGIN + "/index.html");
    }
}
