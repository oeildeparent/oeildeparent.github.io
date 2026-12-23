package bf.procampus.oeildeparent;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.view.KeyEvent;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import androidx.webkit.WebViewAssetLoader;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileReader;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Œil de Parent pour Android TV (et tablettes) : l'application web complète est embarquée
 * dans le fichier APK et s'ouvre sans internet. Les progrès restent dans l'appareil.
 */
public class MainActivity extends Activity implements TextToSpeech.OnInitListener {

    private static final String HOME = "https://appassets.androidplatform.net/assets/www/index.html";
    private static final int REQ_FILE = 11, REQ_PERM = 12;

    private WebView web;
    private WebViewAssetLoader loader;
    private TextToSpeech tts;
    private volatile boolean ttsReady = false;
    private volatile String lastId = "";
    private ValueCallback<Uri[]> fileCallback;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        loader = new WebViewAssetLoader.Builder()
                .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
                .build();

        web = new WebView(this);
        setContentView(web);
        web.setFocusable(true);
        web.setFocusableInTouchMode(true);

        WebSettings ws = web.getSettings();
        ws.setJavaScriptEnabled(true);
        ws.setDomStorageEnabled(true);
        ws.setDatabaseEnabled(true);
        ws.setMediaPlaybackRequiresUserGesture(false);
        ws.setAllowFileAccess(false);
        ws.setUserAgentString(ws.getUserAgentString() + " OeilDeParentTV/1.0");

        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
                return loader.shouldInterceptRequest(req.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                Uri u = req.getUrl();
                if ("appassets.androidplatform.net".equals(u.getHost())) return false;
                try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (ActivityNotFoundException ignored) { }
                return true;   // les liens externes (WhatsApp…) ne remplacent jamais l'application
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = cb;
                try {
                    Intent i = new Intent(Intent.ACTION_GET_CONTENT);
                    i.addCategory(Intent.CATEGORY_OPENABLE);
                    i.setType("*/*");
                    startActivityForResult(Intent.createChooser(i, "Choisir le fichier"), REQ_FILE);
                    return true;
                } catch (Exception e) {
                    fileCallback = null;
                    return false;
                }
            }
        });

        web.addJavascriptInterface(new Bridge(), "AndroidTTS");
        tts = new TextToSpeech(this, this);

        if (state != null) web.restoreState(state);
        else web.loadUrl(HOME);
    }

    // ---------- Voix de Madame Kaboré : moteur vocal Android ----------
    @Override
    public void onInit(int status) {
        if (status != TextToSpeech.SUCCESS) return;
        int r = tts.setLanguage(Locale.FRANCE);
        if (r < 0) r = tts.setLanguage(Locale.FRENCH);
        ttsReady = r >= 0;
        tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
            @Override public void onStart(String id) { if (id.endsWith(":0")) js("window.__ttsStart&&__ttsStart()"); }
            @Override public void onDone(String id) { if (id.equals(lastId)) js("window.__ttsEnd&&__ttsEnd()"); }
            @Override public void onError(String id) { js("window.__ttsEnd&&__ttsEnd()"); }
        });
    }

    private void js(final String code) {
        runOnUiThread(() -> { if (web != null) web.evaluateJavascript(code, null); });
    }

    private class Bridge {
        @JavascriptInterface
        public boolean speak(String text, float rate) {
            if (!ttsReady || text == null) return false;
            tts.stop();
            tts.setSpeechRate(rate > 0 ? rate : 0.95f);
            List<String> parts = cut(text, 3000);
            long n = System.nanoTime();
            lastId = n + ":" + (parts.size() - 1);
            for (int i = 0; i < parts.size(); i++) tts.speak(parts.get(i), TextToSpeech.QUEUE_ADD, null, n + ":" + i);
            return true;
        }

        @JavascriptInterface
        public void stop() { if (tts != null) tts.stop(); }

        @JavascriptInterface
        public boolean isSpeaking() { return tts != null && tts.isSpeaking(); }

        /** Cherche un code d'activation dans les fichiers .txt d'une clé USB ou de la mémoire de l'appareil. */
        @JavascriptInterface
        public String readUsbCode() {
            if (Build.VERSION.SDK_INT >= 23 && checkSelfPermission(Manifest.permission.READ_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
                runOnUiThread(() -> requestPermissions(new String[]{Manifest.permission.READ_EXTERNAL_STORAGE}, REQ_PERM));
                return "PERMISSION";
            }
            List<File> roots = new ArrayList<>();
            File storage = new File("/storage");
            File[] vols = storage.listFiles();
            if (vols != null) for (File f : vols) roots.add(f);
            File mnt = new File("/mnt/media_rw");
            File[] m2 = mnt.listFiles();
            if (m2 != null) for (File f : m2) roots.add(f);
            roots.add(Environment.getExternalStorageDirectory());
            Pattern p = Pattern.compile("[A-Za-z0-9_-]{60,}");
            for (File root : roots) {
                String c = scan(root, p, 0);
                if (c != null) return c;
            }
            return "";
        }
    }

    private static List<String> cut(String t, int max) {
        List<String> out = new ArrayList<>();
        while (t.length() > max) {
            int k = t.lastIndexOf(". ", max);
            if (k < max / 2) k = t.lastIndexOf(' ', max);
            if (k <= 0) k = max;
            out.add(t.substring(0, k + 1));
            t = t.substring(k + 1);
        }
        if (!t.trim().isEmpty()) out.add(t);
        return out;
    }

    private static String scan(File dir, Pattern p, int depth) {
        if (dir == null || depth > 2) return null;
        File[] list = dir.listFiles();
        if (list == null) return null;
        for (File f : list) {
            if (f.isFile() && f.getName().toLowerCase(Locale.ROOT).endsWith(".txt") && f.length() < 20000) {
                try (BufferedReader r = new BufferedReader(new FileReader(f))) {
                    StringBuilder sb = new StringBuilder(); String line;
                    while ((line = r.readLine()) != null) sb.append(line).append(' ');
                    Matcher m = p.matcher(sb);
                    if (m.find()) return m.group();
                } catch (Exception ignored) { }
            }
        }
        for (File f : list) {
            if (f.isDirectory() && !f.getName().startsWith(".") && !"Android".equals(f.getName())) {
                String c = scan(f, p, depth + 1);
                if (c != null) return c;
            }
        }
        return null;
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] perms, int[] res) {
        if (code == REQ_PERM) js("window.__usbPerm&&__usbPerm(" + (res.length > 0 && res[0] == PackageManager.PERMISSION_GRANTED) + ")");
    }

    @Override
    protected void onActivityResult(int code, int result, Intent data) {
        if (code == REQ_FILE && fileCallback != null) {
            Uri u = (result == RESULT_OK && data != null) ? data.getData() : null;
            fileCallback.onReceiveValue(u != null ? new Uri[]{u} : null);
            fileCallback = null;
            return;
        }
        super.onActivityResult(code, result, data);
    }

    // ---------- Touche Retour de la télécommande ----------
    @Override
    public void onBackPressed() {
        web.evaluateJavascript(
            "(function(){var s=document.querySelector('.share-sheet');if(s){s.remove();return 'ok';}" +
            "var h=location.hash;if(!h||/^#\\/?(matieres|bienvenue|accueil)?$/.test(h))return 'exit';history.back();return 'ok';})()",
            v -> { if ("\"exit\"".equals(v)) finish(); });
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent e) {
        // Le bouton central des télécommandes (DPAD_CENTER) agit comme « OK / Entrée »
        if (e.getKeyCode() == KeyEvent.KEYCODE_DPAD_CENTER) {
            KeyEvent enter = new KeyEvent(e.getDownTime(), e.getEventTime(), e.getAction(), KeyEvent.KEYCODE_ENTER, e.getRepeatCount(), e.getMetaState());
            return super.dispatchKeyEvent(enter);
        }
        return super.dispatchKeyEvent(e);
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    protected void onPause() {
        super.onPause();
        if (tts != null) tts.stop();
    }

    @Override
    protected void onDestroy() {
        if (tts != null) tts.shutdown();
        if (web != null) web.destroy();
        super.onDestroy();
    }
}
