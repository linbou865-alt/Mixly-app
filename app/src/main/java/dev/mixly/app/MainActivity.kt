package dev.mixly.app

import android.Manifest
import android.annotation.SuppressLint
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.view.ViewGroup
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.WebViewAssetLoader
import java.lang.ref.WeakReference
import android.app.Activity

class MainActivity : Activity() {

    private lateinit var web: WebView
    private lateinit var images: ImageCache

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        UpdateJob.schedule(applicationContext)

        WindowCompat.setDecorFitsSystemWindows(window, false)
        val root = FrameLayout(this).apply { setBackgroundColor(Color.parseColor("#0A0A0A")) }
        setContentView(root)
        WindowCompat.getInsetsController(window, root).apply {
            isAppearanceLightStatusBars = false
            isAppearanceLightNavigationBars = false
        }
        // Android 15 memaksa tampil sampai tepi layar. Beri jarak sebesar bar sistem.
        ViewCompat.setOnApplyWindowInsetsListener(root) { v, insets ->
            val bars = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime()
            )
            v.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            WindowInsetsCompat.CONSUMED
        }

        images = ImageCache(this)
        Thread { images.trim() }.start()

        val loader = WebViewAssetLoader.Builder()
            .setDomain(HOST)
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()

        web = WebView(this).apply {
            layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
            setBackgroundColor(Color.parseColor("#0A0A0A"))
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.mediaPlaybackRequiresUserGesture = false
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            addJavascriptInterface(Bridge(), "Android")
            webViewClient = object : WebViewClient() {
                override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
                    // /yt/... = YouTube Music (cari, browse, stream audio). Jalan di thread latar.
                    if (request.url.host == HOST && request.url.path.orEmpty().startsWith("/yt/")) {
                        return YouTubeMusic.handle(request.url, request.requestHeaders["Range"])
                    }
                    loader.shouldInterceptRequest(request.url)?.let { return it }
                    val accept = request.requestHeaders["Accept"].orEmpty()
                    if (request.method == "GET" && request.url.scheme == "https" && accept.contains("image/")) {
                        return images.load(request.url.toString())
                    }
                    return null
                }

                override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                    if (request.url.host == HOST) return false
                    try {
                        startActivity(Intent(Intent.ACTION_VIEW, request.url))
                    } catch (_: Exception) { /* tidak ada browser */ }
                    return true
                }
            }
        }
        root.addView(web)
        current = WeakReference(web)

        if (Build.VERSION.SDK_INT >= 33 &&
            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 1)
        }

        if (savedInstanceState != null) web.restoreState(savedInstanceState)
        else web.loadUrl("https://$HOST/assets/web/index.html")
    }

    override fun onStart() {
        super.onStart()
        Island.onAppVisible(applicationContext, true)
    }

    override fun onStop() {
        super.onStop()
        Island.onAppVisible(applicationContext, false)
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        web.saveState(outState)
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        // Tanya web dulu: tutup lirik/antrean/layar penuh/menu sebelum keluar app.
        web.evaluateJavascript("(window.mixlyBack ? window.mixlyBack() : false)") { handled ->
            if (handled != "true") {
                if (web.canGoBack()) web.goBack() else moveTaskToBack(true)
            }
        }
    }

    // Sengaja TIDAK panggil web.onPause(), supaya musik jalan saat layar mati.

    override fun onDestroy() {
        if (isFinishing) {
            Island.hideNow()
            stopService(Intent(this, PlaybackService::class.java))
            current = null
            web.destroy()
        }
        super.onDestroy()
    }

    /** Dipanggil dari JavaScript (web/android-bridge.js). */
    inner class Bridge {
        @JavascriptInterface
        fun state(title: String, artist: String, playing: Boolean) {
            PlaybackService.update(applicationContext, title, artist, playing)
        }

        /** Versi lengkap: sampul + posisi, untuk Dynamic Island dan widget. */
        @JavascriptInterface
        fun stateFull(title: String, artist: String, playing: Boolean, cover: String, posMs: Double, durMs: Double) {
            PlaybackService.update(
                applicationContext,
                Track(title, artist, playing, cover, posMs.toLong(), durMs.toLong(), System.currentTimeMillis())
            )
        }

        /** Seperti stateFull, plus status acak dan suka untuk tombol di lock screen. */
        @JavascriptInterface
        fun stateMedia(
            title: String, artist: String, playing: Boolean, cover: String,
            posMs: Double, durMs: Double, shuffle: Boolean, liked: Boolean
        ) {
            PlaybackService.update(
                applicationContext,
                Track(title, artist, playing, cover, posMs.toLong(), durMs.toLong(), System.currentTimeMillis(), shuffle, liked)
            )
        }

        @JavascriptInterface
        fun canOverlay(): Boolean = Island.canOverlay(applicationContext)

        @JavascriptInterface
        fun openOverlaySettings() {
            runOnUiThread {
                try {
                    startActivity(
                        Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:$packageName"))
                    )
                } catch (_: Exception) { /* tidak ada layar izin */ }
            }
        }

        @JavascriptInterface
        fun islandEnabled(): Boolean = Island.enabled(applicationContext)

        @JavascriptInterface
        fun setIsland(on: Boolean) = Island.setEnabled(applicationContext, on)

        @JavascriptInterface
        fun islandMode(): String = Island.mode(applicationContext)

        @JavascriptInterface
        fun setIslandMode(mode: String) = Island.setMode(applicationContext, mode)

        /** Semua pengaturan Dynamic Island sebagai JSON. */
        @JavascriptInterface
        fun islandCfg(): String = Island.cfgJson(applicationContext)

        /** Ubah satu pengaturan Dynamic Island. Nilai dikirim sebagai teks. */
        @JavascriptInterface
        fun setIslandOpt(key: String, value: String) = Island.setOpt(applicationContext, key, value)

        @JavascriptInterface
        fun resetIsland() = Island.reset(applicationContext)

        /** Tampilkan island sebentar untuk mencoba pengaturan (expanded = kartu besar). */
        @JavascriptInterface
        fun islandPreview(expanded: Boolean) = Island.preview(applicationContext, expanded)

        /** Baris lirik yang sedang jalan, untuk island. */
        @JavascriptInterface
        fun islandLyric(line: String) = Island.setLyric(applicationContext, line)

        @JavascriptInterface
        fun islandNeedsLyric(): Boolean = Island.needsLyric(applicationContext)

        /** Minta peluncur memasang widget. Balik false kalau peluncur tidak mendukung. */
        @JavascriptInterface
        fun widgetPin(): Boolean {
            return try {
                val m = AppWidgetManager.getInstance(this@MainActivity)
                if (!m.isRequestPinAppWidgetSupported) return false
                runOnUiThread { m.requestPinAppWidget(ComponentName(this@MainActivity, MixlyWidget::class.java), null, null) }
                true
            } catch (_: Exception) {
                false
            }
        }

        @JavascriptInterface
        fun nativeVersion(): String = Native.nativeVersion()

        /** Versi app terpasang, JSON: {"code":12,"name":"1.0.12"}. */
        @JavascriptInterface
        fun appVersion(): String =
            org.json.JSONObject()
                .put("code", Updater.currentCode(applicationContext))
                .put("name", Updater.currentName(applicationContext))
                .toString()

        /** Cek https://mixly.wisp.uno/update.json. Hasil lewat window.mixlyUpdate(). */
        @JavascriptInterface
        fun checkUpdate() = Updater.check(applicationContext)

        /** Buka mixly.wisp.uno di browser, unduhan APK langsung mulai. */
        @JavascriptInterface
        fun startUpdate() = Updater.openPage(applicationContext)
    }

    companion object {
        const val HOST = "appassets.androidplatform.net"
        private var current: WeakReference<WebView>? = null

        /** Jalankan JS di halaman, dipakai tombol notifikasi. */
        fun js(code: String) {
            val w = current?.get() ?: return
            w.post { w.evaluateJavascript(code, null) }
        }
    }
}
