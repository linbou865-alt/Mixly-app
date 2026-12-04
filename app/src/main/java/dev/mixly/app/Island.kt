package dev.mixly.app

import android.animation.Animator
import android.animation.AnimatorListenerAdapter
import android.animation.ObjectAnimator
import android.animation.ValueAnimator
import android.content.ComponentCallbacks
import android.content.Context
import android.content.Intent
import android.content.res.ColorStateList
import android.content.res.Configuration
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Outline
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PixelFormat
import android.graphics.Rect
import android.graphics.RenderEffect
import android.graphics.Shader
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.text.TextUtils
import android.view.DisplayCutout
import android.view.GestureDetector
import android.view.Gravity
import android.view.HapticFeedbackConstants
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.view.ViewOutlineProvider
import android.view.WindowManager
import android.view.animation.DecelerateInterpolator
import android.view.animation.LinearInterpolator
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import org.json.JSONObject
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin

/** Equalizer kecil yang bergerak saat lagu diputar. Gaya: bars, dots, wave. */
internal class EqView(ctx: Context) : View(ctx) {
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = 0xFFC4E8A8.toInt()
        strokeCap = Paint.Cap.ROUND
        strokeJoin = Paint.Join.ROUND
    }
    private val path = Path()
    private var phase = 0f
    private var anim: ValueAnimator? = null

    var style: String = "bars"
        set(v) {
            field = v
            invalidate()
        }

    var active: Boolean = false
        set(v) {
            field = v
            if (v && isAttachedToWindow) start() else if (!v) stop()
            invalidate()
        }

    fun setColor(c: Int) {
        paint.color = c
        invalidate()
    }

    private fun start() {
        if (anim != null) return
        anim = ValueAnimator.ofFloat(0f, (2 * Math.PI).toFloat()).apply {
            duration = 900
            repeatCount = ValueAnimator.INFINITE
            interpolator = LinearInterpolator()
            addUpdateListener {
                phase = it.animatedValue as Float
                invalidate()
            }
            start()
        }
    }

    private fun stop() {
        anim?.cancel()
        anim = null
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        if (active) start()
    }

    override fun onDetachedFromWindow() {
        stop()
        super.onDetachedFromWindow()
    }

    override fun onDraw(canvas: Canvas) {
        val w = width.toFloat()
        val h = height.toFloat()
        when (style) {
            "dots" -> {
                paint.style = Paint.Style.FILL
                val n = 3
                val r = h * 0.14f
                for (i in 0 until n) {
                    val x = w * (i + 0.5f) / n
                    val dy = if (active) sin(phase + i * 1.6f) * h * 0.28f else 0f
                    canvas.drawCircle(x, h / 2 + dy, r, paint)
                }
            }
            "wave" -> {
                paint.style = Paint.Style.STROKE
                paint.strokeWidth = max(2f, h * 0.12f)
                val amp = h * (if (active) 0.3f else 0.08f)
                path.reset()
                var x = 0f
                var first = true
                while (x <= w) {
                    val y = h / 2 + amp * sin(x / w * 2f * Math.PI.toFloat() * 1.5f - phase)
                    if (first) {
                        path.moveTo(x, y)
                        first = false
                    } else {
                        path.lineTo(x, y)
                    }
                    x += 2f
                }
                canvas.drawPath(path, paint)
            }
            else -> {
                paint.style = Paint.Style.STROKE
                val n = 4
                val bw = w / (n * 2 - 1)
                paint.strokeWidth = bw
                for (i in 0 until n) {
                    val f = if (active) 0.3f + 0.7f * (0.5f + 0.5f * sin(phase + i * 1.3f)) else 0.3f
                    val bh = h * f
                    val x = bw / 2 + i * bw * 2
                    canvas.drawLine(x, h / 2 - bh / 2, x, h / 2 + bh / 2, paint)
                }
            }
        }
    }
}

/**
 * Dynamic Island: pil kecil di atas layar. Muncul saat lagu berganti dan app tidak terlihat.
 * Ketuk untuk membesar (sampul, tombol, progres). Geser ke atas untuk menutup.
 * Semua tampilan, isi, posisi, dan gerak bisa diatur dari Pengaturan > Dynamic Island dan widget.
 * Perlu izin "tampil di atas app lain".
 */
object Island {
    @Volatile
    var appVisible = false

    private const val PREFS = "mixly_prefs"
    private const val PAD_DP = 20f
    private val main = Handler(Looper.getMainLooper())

    // ---- daftar pengaturan dan nilai awal. Tipe nilai awal menentukan tipe simpanan. ----

    private val DEF: Map<String, Any> = linkedMapOf<String, Any>(
        // angka
        "size" to 100, "pill_w" to 190, "pill_h" to 36, "pill_r" to 18,
        "card_w" to 340, "card_r" to 28, "opacity" to 100, "text_size" to 100,
        "border_w" to 0, "glow_int" to 60,
        "distance" to 8, "x" to 0, "cam_gap" to 28, "land_distance" to 8, "land_x" to 0,
        "auto_close" to 5,
        // pilihan
        "style" to "solid", "accent" to "#C4E8A8", "text" to "#FFFFFF", "border" to "#FFFFFF",
        "glow_color" to "#C4E8A8", "eq_color" to "",
        "pill_content" to "title", "cover_shape" to "rounded", "cover_size" to "m",
        "eq_style" to "bars", "pos_mode" to "top", "tap" to "expand", "long_press" to "none",
        // nyala / mati
        "glow" to false, "shine" to true, "cover_blur" to false,
        "show_artist" to true, "show_progress" to true, "show_buttons" to true, "show_lyrics" to false,
        "spin" to false, "haptics" to true
    )

    private fun prefs(c: Context) = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    private fun gi(c: Context, k: String): Int = prefs(c).getInt("isl_$k", DEF[k] as Int)

    private fun gb(c: Context, k: String): Boolean = prefs(c).getBoolean("isl_$k", DEF[k] as Boolean)

    private fun gs(c: Context, k: String): String =
        prefs(c).getString("isl_$k", DEF[k] as String) ?: (DEF[k] as String)

    private fun color(c: Context, k: String, fallback: Int): Int =
        try {
            Color.parseColor(gs(c, k))
        } catch (_: Exception) {
            fallback
        }

    fun enabled(c: Context): Boolean = prefs(c).getBoolean("island", true)

    fun mode(c: Context): String = if (prefs(c).getString("island_mode", "brief") == "always") "always" else "brief"

    fun canOverlay(c: Context): Boolean = Settings.canDrawOverlays(c)

    fun setEnabled(c: Context, on: Boolean) {
        prefs(c).edit().putBoolean("island", on).apply()
        val a = c.applicationContext
        main.post { evaluate(a, true) }
    }

    fun setMode(c: Context, m: String) {
        prefs(c).edit().putString("island_mode", if (m == "always") "always" else "brief").apply()
        val a = c.applicationContext
        main.post {
            if (added) touchTimer(a)
        }
    }

    /** Semua pengaturan sebagai JSON, dibaca halaman Pengaturan. */
    fun cfgJson(c: Context): String {
        val o = JSONObject()
        for ((k, d) in DEF) {
            when (d) {
                is Int -> o.put(k, gi(c, k))
                is Boolean -> o.put(k, gb(c, k))
                else -> o.put(k, gs(c, k))
            }
        }
        o.put("enabled", enabled(c))
        o.put("mode", mode(c))
        o.put("perm", canOverlay(c))
        return o.toString()
    }

    /** Ubah satu pengaturan. Nilai selalu datang sebagai teks dari JavaScript. */
    fun setOpt(c: Context, key: String, value: String) {
        val d = DEF[key] ?: return
        val e = prefs(c).edit()
        when (d) {
            is Int -> e.putInt("isl_$key", value.toIntOrNull() ?: d)
            is Boolean -> e.putBoolean("isl_$key", value == "1" || value == "true")
            else -> e.putString("isl_$key", value)
        }
        e.apply()
        rebuild(c)
    }

    /** Kembalikan semua pengaturan tampilan ke awal. Nyala/mati dan lama tampil tidak berubah. */
    fun reset(c: Context) {
        val e = prefs(c).edit()
        for (k in DEF.keys) e.remove("isl_$k")
        e.apply()
        rebuild(c)
    }

    fun needsLyric(c: Context): Boolean =
        enabled(c) && (gs(c, "pill_content") == "lyric" || gb(c, "show_lyrics"))

    // ---- keadaan ----

    private class Cfg(c: Context) {
        val f = gi(c, "size") / 100f
        val tf = f * gi(c, "text_size") / 100f
        val posMode = gs(c, "pos_mode")
        val camera = posMode == "camera"
        val content = gs(c, "pill_content")
        val coverShape = gs(c, "cover_shape")
        val coverSize = gs(c, "cover_size")
        val eqStyle = gs(c, "eq_style")
        val style = gs(c, "style")
        val tap = gs(c, "tap")
        val longPress = gs(c, "long_press")
        val showArtist = gb(c, "show_artist")
        val showProgress = gb(c, "show_progress")
        val showButtons = gb(c, "show_buttons")
        val showLyrics = gb(c, "show_lyrics")
        val spin = gb(c, "spin")
        val haptics = gb(c, "haptics")
        val coverBlur = gb(c, "cover_blur")
        val shine = gb(c, "shine")
        val glow = gb(c, "glow")
        val glowInt = gi(c, "glow_int")
        val borderW = gi(c, "border_w")
        val opacity = gi(c, "opacity")
        val accent = color(c, "accent", 0xFFC4E8A8.toInt())
        val textCol = color(c, "text", Color.WHITE)
        val subCol = (textCol and 0x00FFFFFF) or 0xB3000000.toInt()
        val borderCol = color(c, "border", Color.WHITE)
        val glowCol = color(c, "glow_color", 0xFFC4E8A8.toInt())
        val eqCol = if (gs(c, "eq_color").isEmpty()) accent else color(c, "eq_color", accent)
        val gap = if (camera) (dp(c, gi(c, "cam_gap").toFloat()) * f).toInt() else 0

        val coverP = (dp(c, when (coverSize) { "s" -> 20f; "l" -> 28f; else -> 24f }) * f).toInt()
        val coverC = (dp(c, when (coverSize) { "s" -> 48f; "l" -> 68f; else -> 56f }) * f).toInt()
        val compH = (dp(c, gi(c, "pill_h").toFloat()) * f).toInt()
        val compW = max(
            (dp(c, gi(c, "pill_w").toFloat()) * f).toInt(),
            if (camera) gap + (dp(c, 150f) * f).toInt() else 0
        )
        val expW = min(
            (dp(c, gi(c, "card_w").toFloat()) * f).toInt(),
            c.resources.displayMetrics.widthPixels - dp(c, 24f)
        )
        val expH: Int = run {
            val textsH = ((22 + (if (showArtist) 17 else 0) + (if (showLyrics) 16 else 0)) * tf * c.resources.displayMetrics.density).toInt()
            var h = dp(c, 22f) + max(coverC, textsH)
            if (showProgress) h += dp(c, 16f)
            if (showButtons) h += dp(c, 46f)
            h
        }
        val pillR = min(dp(c, gi(c, "pill_r").toFloat()) * f, compH / 2f)
        val cardR = min(dp(c, gi(c, "card_r").toFloat()) * f, expH / 2f)
    }

    private class Ui(
        val cfg: Cfg,
        val host: FrameLayout,
        val card: FrameLayout,
        val bg: GradientDrawable,
        val compact: LinearLayout,
        val full: LinearLayout,
        val cCover: ImageView,
        val cTitle: TextView,
        val eq: EqView,
        val eCover: ImageView,
        val eTitle: TextView,
        val eArtist: TextView,
        val eLyric: TextView,
        val bgCover: ImageView,
        val play: ImageView,
        val bar: ProgressBar
    ) {
        var coverUrl = ""
        var spin: List<ObjectAnimator> = emptyList()
    }

    private var ui: Ui? = null
    private var added = false
    private var expanded = false
    private var track = Track.EMPTY
    private var shown = Track.EMPTY
    private var anim: ValueAnimator? = null
    private var appCtx: Context? = null
    private var curLp: WindowManager.LayoutParams? = null
    private var cbSet = false

    @Volatile
    private var lyric = ""
    private var previewing = false
    private var previewExpand = false

    // ---- dipanggil dari luar ----

    fun onTrack(c: Context, t: Track, changed: Boolean) {
        val a = c.applicationContext
        main.post {
            if (track.title != t.title) lyric = ""
            track = t
            evaluate(a, changed)
        }
    }

    fun setLyric(c: Context, line: String) {
        main.post {
            if (lyric == line) return@post
            lyric = line
            val u = ui ?: return@post
            u.cTitle.text = pillText(u.cfg, shown)
            u.eLyric.text = lyricNow()
        }
    }

    fun onAppVisible(c: Context, visible: Boolean) {
        appVisible = visible
        val a = c.applicationContext
        main.post {
            if (visible) {
                if (!previewing) removeNow()
            } else {
                evaluate(a, track.playing)
            }
        }
    }

    fun hideNow() {
        main.post {
            previewing = false
            removeNow()
        }
    }

    /** Tampilkan island sebentar untuk mencoba pengaturan, walau app sedang terbuka. */
    fun preview(c: Context, expand: Boolean) {
        val a = c.applicationContext
        main.post {
            if (!enabled(a) || !Settings.canDrawOverlays(a)) return@post
            previewing = true
            previewExpand = expand
            main.removeCallbacks(endPreview)
            removeNow()
            ui = null
            evaluate(a, true)
            main.postDelayed(endPreview, 8000)
        }
    }

    private val endPreview = Runnable {
        previewing = false
        removeNow()
        ui = null
        val a = appCtx
        if (a != null && !appVisible) evaluate(a, false)
    }

    private fun rebuild(c: Context) {
        val a = c.applicationContext
        main.post {
            if (previewing) return@post
            removeNow()
            ui = null
            if (!appVisible) evaluate(a, false)
        }
    }

    // ---- inti ----

    private fun sample() = Track("Judul lagu", "Nama artis", true, "", 62000L, 210000L, System.currentTimeMillis())

    private fun lyricNow(): String =
        if (lyric.isEmpty() && previewing) "Baris lirik muncul di sini" else lyric

    private fun pillText(cfg: Cfg, t: Track): String = when (cfg.content) {
        "artist" -> t.artist.ifEmpty { t.title }
        "both" -> if (t.artist.isEmpty()) t.title else t.title + " \u2022 " + t.artist
        "lyric" -> lyricNow().ifEmpty { t.title }
        else -> t.title
    }

    private fun ensureCallbacks(c: Context) {
        if (cbSet) return
        cbSet = true
        c.registerComponentCallbacks(object : ComponentCallbacks {
            override fun onConfigurationChanged(newConfig: Configuration) {
                main.post {
                    val a = appCtx ?: return@post
                    if (added) {
                        removeNow()
                        ui = null
                        evaluate(a, false)
                    }
                }
            }

            @Deprecated("Deprecated in Java")
            override fun onLowMemory() {
            }
        })
    }

    private fun evaluate(c: Context, changed: Boolean) {
        appCtx = c
        ensureCallbacks(c)
        val t = if (track.title.isEmpty() && previewing) sample() else track
        if (!enabled(c) || !Settings.canDrawOverlays(c) || (appVisible && !previewing) || t.title.isEmpty()) {
            removeNow()
            return
        }
        shown = t
        var u = ui
        if (u == null) {
            u = build(c)
            ui = u
        }
        bind(u, t)
        if (!added) {
            add(c, u)
            touchTimer(c)
            if (previewing && previewExpand) main.post { setExpanded(c, true) }
        } else if (changed) {
            touchTimer(c)
        }
    }

    private val autoRun = Runnable { auto() }

    private val tick = object : Runnable {
        override fun run() {
            val u = ui
            if (u != null && added && expanded) {
                updateProgress(u)
                main.postDelayed(this, 500)
            }
        }
    }

    private fun auto() {
        val c = appCtx ?: return
        if (previewing) return
        if (expanded) {
            setExpanded(c, false)
            touchTimer(c)
        } else if (mode(c) != "always") {
            fadeOut()
        }
    }

    private fun touchTimer(c: Context) {
        main.removeCallbacks(autoRun)
        if (previewing) return
        val sec = gi(c, "auto_close").coerceIn(2, 30)
        if (expanded) main.postDelayed(autoRun, (sec + 2) * 1000L)
        else if (mode(c) != "always") main.postDelayed(autoRun, sec * 1000L)
    }

    private fun bind(u: Ui, t: Track) {
        val cfg = u.cfg
        u.cTitle.text = pillText(cfg, t)
        u.eTitle.text = t.title
        u.eArtist.text = t.artist
        u.eLyric.text = lyricNow()
        u.eq.active = t.playing
        u.play.setImageResource(if (t.playing) android.R.drawable.ic_media_pause else android.R.drawable.ic_media_play)
        setSpin(u, cfg.spin && t.playing)
        if (u.coverUrl != t.cover) {
            u.coverUrl = t.cover
            u.cCover.setImageDrawable(null)
            u.eCover.setImageDrawable(null)
            u.bgCover.setImageDrawable(null)
            val url = t.cover
            if (url.isNotEmpty()) {
                CoverLoader.get(url, 160) { b ->
                    if (b != null && u.coverUrl == url) {
                        u.cCover.setImageBitmap(b)
                        u.eCover.setImageBitmap(b)
                        u.bgCover.setImageBitmap(b)
                    }
                }
            }
        }
        updateProgress(u)
    }

    private fun setSpin(u: Ui, on: Boolean) {
        if (on) {
            if (u.spin.isEmpty()) {
                u.spin = listOf(u.cCover, u.eCover).map { v ->
                    ObjectAnimator.ofFloat(v, View.ROTATION, 0f, 360f).apply {
                        duration = 9000
                        repeatCount = ValueAnimator.INFINITE
                        interpolator = LinearInterpolator()
                        start()
                    }
                }
            }
        } else {
            u.spin.forEach { it.cancel() }
            u.spin = emptyList()
            u.cCover.rotation = 0f
            u.eCover.rotation = 0f
        }
    }

    private fun updateProgress(u: Ui) {
        val t = shown
        if (t.durMs <= 0L) {
            u.bar.progress = 0
            return
        }
        val pos = t.posMs + (if (t.playing) System.currentTimeMillis() - t.at else 0L)
        u.bar.progress = (pos.coerceIn(0L, t.durMs) * 1000L / t.durMs).toInt()
    }

    // ---- jendela ----

    private fun add(c: Context, u: Ui) {
        val wm = c.getSystemService(Context.WINDOW_SERVICE) as WindowManager
        val lp = WindowManager.LayoutParams(
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL or
                WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or
                WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
            PixelFormat.TRANSLUCENT
        )
        lp.gravity = Gravity.TOP or Gravity.CENTER_HORIZONTAL
        if (Build.VERSION.SDK_INT >= 28) {
            lp.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
        }
        place(c, u, lp)
        resetCard(c, u)
        try {
            wm.addView(u.host, lp)
        } catch (_: Exception) {
            return
        }
        curLp = lp
        added = true
        u.host.alpha = 0f
        u.host.translationY = -dp(c, 12f).toFloat()
        u.host.animate().alpha(1f).translationY(0f).setDuration(220).start()
        if (u.cfg.camera) u.host.post { placeCamera(c, u, wm, lp) }
    }

    /** Posisi dasar: tengah atas, atau geser sendiri (mode manual). */
    private fun place(c: Context, u: Ui, lp: WindowManager.LayoutParams) {
        val land = c.resources.configuration.orientation == Configuration.ORIENTATION_LANDSCAPE
        val pad = dp(c, PAD_DP)
        lp.x = if (u.cfg.posMode == "manual") dp(c, gi(c, if (land) "land_x" else "x").toFloat()) else 0
        lp.y = dp(c, gi(c, if (land) "land_distance" else "distance").toFloat()) - pad
    }

    /** Mode kamera: pil sejajar lubang kamera. Kalau kamera tidak ketemu, tetap di tengah atas. */
    private fun placeCamera(c: Context, u: Ui, wm: WindowManager, lp: WindowManager.LayoutParams) {
        if (!added || ui !== u) return
        if (c.resources.configuration.orientation == Configuration.ORIENTATION_LANDSCAPE) return
        val r = cutoutRect(c, u.host, wm) ?: return
        lp.x = r.centerX() - c.resources.displayMetrics.widthPixels / 2
        lp.y = r.centerY() - u.cfg.compH / 2 - dp(c, PAD_DP)
        try {
            wm.updateViewLayout(u.host, lp)
        } catch (_: Exception) {
            // jendela sudah lepas
        }
    }

    private fun cutoutRect(c: Context, host: View, wm: WindowManager): Rect? {
        return try {
            var cut: DisplayCutout? = null
            if (Build.VERSION.SDK_INT >= 30) cut = wm.currentWindowMetrics.windowInsets.displayCutout
            if (cut == null && Build.VERSION.SDK_INT >= 28) cut = host.rootWindowInsets?.displayCutout
            val r = cut?.boundingRects?.minByOrNull { it.top }
            if (r != null && r.top < c.resources.displayMetrics.heightPixels / 4) r else null
        } catch (_: Exception) {
            null
        }
    }

    private fun fadeOut() {
        val u = ui ?: return
        val c = appCtx ?: return
        if (!added) return
        u.host.animate().alpha(0f).translationY(-dp(c, 10f).toFloat()).setDuration(180)
            .withEndAction { removeNow() }.start()
    }

    private fun removeNow() {
        main.removeCallbacks(autoRun)
        main.removeCallbacks(tick)
        anim?.cancel()
        anim = null
        val u = ui ?: return
        u.host.animate().cancel()
        setSpin(u, false)
        if (added) {
            try {
                val wm = u.host.context.getSystemService(Context.WINDOW_SERVICE) as WindowManager
                wm.removeView(u.host)
            } catch (_: Exception) {
                // sudah lepas
            }
            added = false
        }
        expanded = false
    }

    // ---- ukuran dan animasi ----

    private fun dp(c: Context, v: Float): Int = (v * c.resources.displayMetrics.density + 0.5f).toInt()

    private fun lerp(a: Float, b: Float, f: Float) = a + (b - a) * f

    private fun resetCard(c: Context, u: Ui) {
        val lp = u.card.layoutParams
        lp.width = u.cfg.compW
        lp.height = u.cfg.compH
        u.card.layoutParams = lp
        u.bg.cornerRadius = u.cfg.pillR
        u.compact.visibility = View.VISIBLE
        u.compact.alpha = 1f
        u.full.visibility = View.GONE
        u.full.alpha = 0f
        u.card.invalidateOutline()
    }

    private fun setExpanded(c: Context, on: Boolean) {
        val u = ui ?: return
        if (!added || on == expanded) return
        expanded = on
        main.removeCallbacks(tick)
        if (on) main.post(tick)
        anim?.cancel()
        val cfg = u.cfg
        val lp = u.card.layoutParams
        val fromW = lp.width.toFloat()
        val fromH = lp.height.toFloat()
        val toW = (if (on) cfg.expW else cfg.compW).toFloat()
        val toH = (if (on) cfg.expH else cfg.compH).toFloat()
        val fromR = u.bg.cornerRadius
        val toR = if (on) cfg.cardR else cfg.pillR
        val fromE = u.full.alpha
        val toE = if (on) 1f else 0f
        u.compact.visibility = View.VISIBLE
        u.full.visibility = View.VISIBLE
        val a = ValueAnimator.ofFloat(0f, 1f)
        a.duration = 280
        a.interpolator = DecelerateInterpolator()
        a.addUpdateListener {
            val f = it.animatedValue as Float
            val p = u.card.layoutParams
            p.width = lerp(fromW, toW, f).toInt()
            p.height = lerp(fromH, toH, f).toInt()
            u.card.layoutParams = p
            u.bg.cornerRadius = lerp(fromR, toR, f)
            u.card.invalidateOutline()
            val e = lerp(fromE, toE, f)
            u.full.alpha = e
            u.compact.alpha = 1f - e
        }
        a.addListener(object : AnimatorListenerAdapter() {
            override fun onAnimationEnd(animation: Animator) {
                if (expanded) u.compact.visibility = View.GONE else u.full.visibility = View.GONE
            }
        })
        anim = a
        a.start()
        touchTimer(c)
    }

    private fun openApp(c: Context) {
        try {
            c.startActivity(
                Intent(c, MainActivity::class.java)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
            )
        } catch (_: Exception) {
            // abaikan
        }
    }

    private fun buzz(u: Ui) {
        if (u.cfg.haptics) u.card.performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY)
    }

    /** Jalankan aksi ketuk atau tekan lama. */
    private fun act(c: Context, what: String) {
        when (what) {
            "expand" -> setExpanded(c, !expanded)
            "open" -> openApp(c)
            "toggle" -> MainActivity.js("toggle()")
            "next" -> MainActivity.js("step(1)")
            "prev" -> MainActivity.js("step(-1)")
            "hide" -> fadeOut()
        }
    }

    // ---- tampilan ----

    private fun coverView(c: Context, shape: String, sizePx: Int): ImageView {
        val iv = ImageView(c)
        iv.scaleType = ImageView.ScaleType.CENTER_CROP
        iv.setBackgroundColor(0xFF2A2A2A.toInt())
        iv.clipToOutline = true
        iv.outlineProvider = object : ViewOutlineProvider() {
            override fun getOutline(view: View, outline: Outline) {
                val w = view.width
                val h = view.height
                val r = when (shape) {
                    "circle" -> min(w, h) / 2f
                    "square" -> dp(c, 2f).toFloat()
                    else -> sizePx * 0.28f
                }
                outline.setRoundRect(0, 0, w, h, r)
            }
        }
        return iv
    }

    private fun label(c: Context, sp: Float, color: Int, bold: Boolean): TextView {
        val t = TextView(c)
        t.setTextColor(color)
        t.textSize = sp
        t.maxLines = 1
        t.ellipsize = TextUtils.TruncateAt.END
        if (bold) t.typeface = Typeface.DEFAULT_BOLD
        return t
    }

    private fun build(c: Context): Ui {
        val cfg = Cfg(c)
        val pad = dp(c, PAD_DP)

        val bg = GradientDrawable()
        bg.setColor(if (cfg.style == "glass") 0xD9121218.toInt() else Color.BLACK)
        bg.cornerRadius = cfg.pillR
        bg.alpha = (cfg.opacity.coerceIn(30, 100) * 255 / 100)
        if (cfg.borderW > 0) bg.setStroke(max(1, dp(c, cfg.borderW.toFloat())), cfg.borderCol)
        else if (cfg.style == "glass") bg.setStroke(dp(c, 1f), 0x33FFFFFF)

        val card = FrameLayout(c)
        card.background = bg
        card.clipToOutline = true
        card.outlineProvider = object : ViewOutlineProvider() {
            override fun getOutline(view: View, outline: Outline) {
                outline.setRoundRect(0, 0, view.width, view.height, bg.cornerRadius)
            }
        }
        if (cfg.glow && Build.VERSION.SDK_INT >= 28) {
            card.elevation = dp(c, 2f + cfg.glowInt.coerceIn(0, 100) * 0.18f).toFloat()
            card.outlineSpotShadowColor = cfg.glowCol
            card.outlineAmbientShadowColor = cfg.glowCol
        }

        val host = FrameLayout(c)
        host.clipChildren = false
        host.clipToPadding = false
        host.setPadding(pad, pad, pad, pad)
        host.addView(card, FrameLayout.LayoutParams(cfg.compW, cfg.compH))

        // latar sampul (blur) dan kilau kaca, di bawah isi
        val bgCover = ImageView(c)
        bgCover.scaleType = ImageView.ScaleType.CENTER_CROP
        bgCover.alpha = if (Build.VERSION.SDK_INT >= 31) 0.5f else 0.25f
        if (Build.VERSION.SDK_INT >= 31) {
            bgCover.setRenderEffect(RenderEffect.createBlurEffect(40f, 40f, Shader.TileMode.CLAMP))
        }
        bgCover.visibility = if (cfg.coverBlur) View.VISIBLE else View.GONE
        card.addView(bgCover, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))

        if (cfg.style == "glass" && cfg.shine) {
            val shine = View(c)
            shine.background = GradientDrawable(
                GradientDrawable.Orientation.TOP_BOTTOM,
                intArrayOf(0x40FFFFFF, 0x00FFFFFF)
            )
            card.addView(shine, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        }

        // bentuk kecil
        val cCover = coverView(c, cfg.coverShape, cfg.coverP)
        val cTitle = label(c, 13f * cfg.tf, cfg.textCol, false)
        val eq = EqView(c)
        eq.style = cfg.eqStyle
        eq.setColor(cfg.eqCol)
        eq.visibility = if (cfg.eqStyle == "off") View.GONE else View.VISIBLE

        val left = LinearLayout(c)
        left.orientation = LinearLayout.HORIZONTAL
        left.gravity = Gravity.CENTER_VERTICAL
        left.addView(cCover, LinearLayout.LayoutParams(min(cfg.coverP, cfg.compH - dp(c, 6f)), min(cfg.coverP, cfg.compH - dp(c, 6f))))
        val tl = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        tl.leftMargin = dp(c, 8f)
        tl.rightMargin = dp(c, 8f)
        left.addView(cTitle, tl)

        val compact = LinearLayout(c)
        compact.orientation = LinearLayout.HORIZONTAL
        compact.gravity = Gravity.CENTER_VERTICAL
        compact.setPadding(dp(c, 6f), 0, dp(c, 14f), 0)
        compact.addView(left, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT, 1f))
        val eqW = (dp(c, 18f) * cfg.f).toInt()
        val eqH = (dp(c, 16f) * cfg.f).toInt()
        if (cfg.gap > 0) {
            compact.addView(View(c), LinearLayout.LayoutParams(cfg.gap, 1))
            val right = LinearLayout(c)
            right.orientation = LinearLayout.HORIZONTAL
            right.gravity = Gravity.END or Gravity.CENTER_VERTICAL
            right.addView(eq, LinearLayout.LayoutParams(eqW, eqH))
            compact.addView(right, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT, 1f))
        } else {
            compact.addView(eq, LinearLayout.LayoutParams(eqW, eqH))
        }
        card.addView(compact, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))

        // bentuk besar
        val eCover = coverView(c, cfg.coverShape, cfg.coverC)
        val eTitle = label(c, 16f * cfg.tf, cfg.textCol, true)
        val eArtist = label(c, 13f * cfg.tf, cfg.subCol, false)
        val eLyric = label(c, 12f * cfg.tf, cfg.accent, false)
        val texts = LinearLayout(c)
        texts.orientation = LinearLayout.VERTICAL
        texts.gravity = Gravity.CENTER_VERTICAL
        texts.addView(eTitle)
        if (cfg.showArtist) texts.addView(eArtist)
        if (cfg.showLyrics) texts.addView(eLyric)
        val info = LinearLayout(c)
        info.orientation = LinearLayout.HORIZONTAL
        info.gravity = Gravity.CENTER_VERTICAL
        info.addView(eCover, LinearLayout.LayoutParams(cfg.coverC, cfg.coverC))
        val il = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        il.leftMargin = dp(c, 12f)
        info.addView(texts, il)
        info.setOnClickListener { openApp(c) }

        val bar = ProgressBar(c, null, android.R.attr.progressBarStyleHorizontal)
        bar.max = 1000
        bar.progressTintList = ColorStateList.valueOf(cfg.accent)
        bar.progressBackgroundTintList = ColorStateList.valueOf(0x33FFFFFF)

        val full = LinearLayout(c)
        full.orientation = LinearLayout.VERTICAL
        full.setPadding(dp(c, 16f), dp(c, 14f), dp(c, 16f), dp(c, 8f))
        full.visibility = View.GONE
        full.alpha = 0f
        full.addView(info, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        if (cfg.showProgress) {
            val bl = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(c, 4f))
            bl.topMargin = dp(c, 12f)
            full.addView(bar, bl)
        }

        var ui0: Ui? = null
        val prev = controlButton(c, cfg, android.R.drawable.ic_media_previous, "step(-1)") { ui0 }
        val playBtn = controlButton(c, cfg, android.R.drawable.ic_media_play, "toggle()") { ui0 }
        val next = controlButton(c, cfg, android.R.drawable.ic_media_next, "step(1)") { ui0 }
        if (cfg.showButtons) {
            val controls = LinearLayout(c)
            controls.orientation = LinearLayout.HORIZONTAL
            controls.gravity = Gravity.CENTER
            controls.addView(prev, LinearLayout.LayoutParams(dp(c, 52f), dp(c, 40f)))
            controls.addView(playBtn, LinearLayout.LayoutParams(dp(c, 64f), dp(c, 40f)))
            controls.addView(next, LinearLayout.LayoutParams(dp(c, 52f), dp(c, 40f)))
            val cl = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
            cl.topMargin = dp(c, 6f)
            full.addView(controls, cl)
        }
        card.addView(full, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))

        // ketuk, tekan lama, geser ke atas = hilang
        val gd = GestureDetector(c, object : GestureDetector.SimpleOnGestureListener() {
            override fun onDown(e: MotionEvent): Boolean = true

            override fun onSingleTapUp(e: MotionEvent): Boolean {
                ui0?.let { buzz(it) }
                act(c, cfg.tap)
                touchTimer(c)
                return true
            }

            override fun onLongPress(e: MotionEvent) {
                if (cfg.longPress == "none") return
                ui0?.let { buzz(it) }
                act(c, cfg.longPress)
                touchTimer(c)
            }

            override fun onFling(e1: MotionEvent?, e2: MotionEvent, velocityX: Float, velocityY: Float): Boolean {
                if (velocityY < -600f) {
                    fadeOut()
                    return true
                }
                return false
            }
        })
        card.setOnTouchListener { _, ev -> gd.onTouchEvent(ev) }

        val u = Ui(cfg, host, card, bg, compact, full, cCover, cTitle, eq, eCover, eTitle, eArtist, eLyric, bgCover, playBtn, bar)
        ui0 = u
        return u
    }

    private fun controlButton(c: Context, cfg: Cfg, res: Int, js: String, ui: () -> Ui?): ImageView {
        val b = ImageView(c)
        b.setImageResource(res)
        b.setColorFilter(cfg.textCol)
        b.setPadding(dp(c, 10f), dp(c, 8f), dp(c, 10f), dp(c, 8f))
        b.setOnClickListener {
            ui()?.let { buzz(it) }
            MainActivity.js(js)
            touchTimer(c)
        }
        return b
    }
}
