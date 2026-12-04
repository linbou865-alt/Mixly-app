package dev.mixly.app

import android.animation.Animator
import android.animation.AnimatorListenerAdapter
import android.animation.ValueAnimator
import android.content.Context
import android.content.Intent
import android.content.res.ColorStateList
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Outline
import android.graphics.Paint
import android.graphics.PixelFormat
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.text.TextUtils
import android.view.GestureDetector
import android.view.Gravity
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
import kotlin.math.sin

/** Batang equalizer kecil yang bergerak saat lagu diputar. */
internal class EqView(ctx: Context) : View(ctx) {
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = 0xFFC4E8A8.toInt()
        strokeCap = Paint.Cap.ROUND
    }
    private var phase = 0f
    private var anim: ValueAnimator? = null

    var active: Boolean = false
        set(v) {
            field = v
            if (v && isAttachedToWindow) start() else if (!v) stop()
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
        val n = 4
        val w = width.toFloat()
        val h = height.toFloat()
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

/**
 * Dynamic Island: pil kecil di atas layar. Muncul saat lagu berganti dan app tidak terlihat.
 * Ketuk untuk membesar (sampul, tombol, progres). Geser ke atas untuk menutup.
 * Perlu izin "tampil di atas app lain".
 */
object Island {
    @Volatile
    var appVisible = false

    private const val PREFS = "mixly_prefs"
    private val main = Handler(Looper.getMainLooper())

    private class Ui(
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
        val play: ImageView,
        val bar: ProgressBar
    ) {
        var coverUrl = ""
    }

    private var ui: Ui? = null
    private var added = false
    private var expanded = false
    private var track = Track.EMPTY
    private var anim: ValueAnimator? = null
    private var appCtx: Context? = null

    // ---- pengaturan (disimpan di SharedPreferences) ----

    private fun prefs(c: Context) = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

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

    // ---- dipanggil dari luar ----

    fun onTrack(c: Context, t: Track, changed: Boolean) {
        val a = c.applicationContext
        main.post {
            track = t
            evaluate(a, changed)
        }
    }

    fun onAppVisible(c: Context, visible: Boolean) {
        appVisible = visible
        val a = c.applicationContext
        main.post {
            if (visible) removeNow() else evaluate(a, track.playing)
        }
    }

    fun hideNow() {
        main.post { removeNow() }
    }

    // ---- inti ----

    private fun evaluate(c: Context, changed: Boolean) {
        appCtx = c
        val t = track
        if (!enabled(c) || !Settings.canDrawOverlays(c) || appVisible || t.title.isEmpty()) {
            removeNow()
            return
        }
        var u = ui
        if (u == null) {
            u = build(c)
            ui = u
        }
        bind(u, t)
        if (!added) {
            add(c, u)
            touchTimer(c)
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
        if (expanded) {
            setExpanded(c, false)
            touchTimer(c)
        } else if (mode(c) != "always") {
            fadeOut()
        }
    }

    private fun touchTimer(c: Context) {
        main.removeCallbacks(autoRun)
        if (expanded) main.postDelayed(autoRun, 6000)
        else if (mode(c) != "always") main.postDelayed(autoRun, 4500)
    }

    private fun bind(u: Ui, t: Track) {
        u.cTitle.text = t.title
        u.eTitle.text = t.title
        u.eArtist.text = t.artist
        u.eq.active = t.playing
        u.play.setImageResource(if (t.playing) android.R.drawable.ic_media_pause else android.R.drawable.ic_media_play)
        if (u.coverUrl != t.cover) {
            u.coverUrl = t.cover
            u.cCover.setImageDrawable(null)
            u.eCover.setImageDrawable(null)
            val url = t.cover
            CoverLoader.get(url, 160) { b ->
                if (b != null && u.coverUrl == url) {
                    u.cCover.setImageBitmap(b)
                    u.eCover.setImageBitmap(b)
                }
            }
        }
        updateProgress(u)
    }

    private fun updateProgress(u: Ui) {
        val t = track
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
        lp.y = dp(c, 8f)
        if (Build.VERSION.SDK_INT >= 28) {
            lp.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
        }
        resetCard(c, u)
        try {
            wm.addView(u.host, lp)
        } catch (_: Exception) {
            return
        }
        added = true
        u.host.alpha = 0f
        u.host.translationY = -dp(c, 12f).toFloat()
        u.host.animate().alpha(1f).translationY(0f).setDuration(220).start()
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

    private fun compW(c: Context) = dp(c, 190f)

    private fun compH(c: Context) = dp(c, 36f)

    private fun expW(c: Context) = minOf(dp(c, 340f), c.resources.displayMetrics.widthPixels - dp(c, 24f))

    private fun expH(c: Context) = dp(c, 146f)

    private fun lerp(a: Float, b: Float, f: Float) = a + (b - a) * f

    private fun resetCard(c: Context, u: Ui) {
        val lp = u.card.layoutParams
        lp.width = compW(c)
        lp.height = compH(c)
        u.card.layoutParams = lp
        u.bg.cornerRadius = dp(c, 18f).toFloat()
        u.compact.visibility = View.VISIBLE
        u.compact.alpha = 1f
        u.full.visibility = View.GONE
        u.full.alpha = 0f
    }

    private fun setExpanded(c: Context, on: Boolean) {
        val u = ui ?: return
        if (on == expanded) return
        expanded = on
        main.removeCallbacks(tick)
        if (on) main.post(tick)
        anim?.cancel()
        val lp = u.card.layoutParams
        val fromW = lp.width.toFloat()
        val fromH = lp.height.toFloat()
        val toW = (if (on) expW(c) else compW(c)).toFloat()
        val toH = (if (on) expH(c) else compH(c)).toFloat()
        val fromR = u.bg.cornerRadius
        val toR = dp(c, if (on) 28f else 18f).toFloat()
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

    // ---- tampilan ----

    private fun coverView(c: Context, radiusDp: Float): ImageView {
        val iv = ImageView(c)
        iv.scaleType = ImageView.ScaleType.CENTER_CROP
        iv.setBackgroundColor(0xFF2A2A2A.toInt())
        val r = dp(c, radiusDp).toFloat()
        iv.clipToOutline = true
        iv.outlineProvider = object : ViewOutlineProvider() {
            override fun getOutline(view: View, outline: Outline) {
                outline.setRoundRect(0, 0, view.width, view.height, r)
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
        val bg = GradientDrawable()
        bg.setColor(Color.BLACK)
        bg.cornerRadius = dp(c, 18f).toFloat()

        val card = FrameLayout(c)
        card.background = bg
        val host = FrameLayout(c)
        host.addView(card, FrameLayout.LayoutParams(compW(c), compH(c)))

        // bentuk kecil
        val cCover = coverView(c, 12f)
        val cTitle = label(c, 13f, Color.WHITE, false)
        val eq = EqView(c)
        val compact = LinearLayout(c)
        compact.orientation = LinearLayout.HORIZONTAL
        compact.gravity = Gravity.CENTER_VERTICAL
        compact.setPadding(dp(c, 6f), 0, dp(c, 14f), 0)
        compact.addView(cCover, LinearLayout.LayoutParams(dp(c, 24f), dp(c, 24f)))
        val tl = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        tl.leftMargin = dp(c, 8f)
        tl.rightMargin = dp(c, 8f)
        compact.addView(cTitle, tl)
        compact.addView(eq, LinearLayout.LayoutParams(dp(c, 18f), dp(c, 16f)))
        card.addView(compact, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))

        // bentuk besar
        val eCover = coverView(c, 14f)
        val eTitle = label(c, 16f, Color.WHITE, true)
        val eArtist = label(c, 13f, 0xB3FFFFFF.toInt(), false)
        val texts = LinearLayout(c)
        texts.orientation = LinearLayout.VERTICAL
        texts.gravity = Gravity.CENTER_VERTICAL
        texts.addView(eTitle)
        texts.addView(eArtist)
        val info = LinearLayout(c)
        info.orientation = LinearLayout.HORIZONTAL
        info.gravity = Gravity.CENTER_VERTICAL
        info.addView(eCover, LinearLayout.LayoutParams(dp(c, 56f), dp(c, 56f)))
        val il = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        il.leftMargin = dp(c, 12f)
        info.addView(texts, il)
        info.setOnClickListener { openApp(c) }

        val bar = ProgressBar(c, null, android.R.attr.progressBarStyleHorizontal)
        bar.max = 1000
        bar.progressTintList = ColorStateList.valueOf(0xFFC4E8A8.toInt())
        bar.progressBackgroundTintList = ColorStateList.valueOf(0x33FFFFFF)

        val prev = controlButton(c, android.R.drawable.ic_media_previous, "step(-1)")
        val play = controlButton(c, android.R.drawable.ic_media_play, "toggle()")
        val next = controlButton(c, android.R.drawable.ic_media_next, "step(1)")
        val controls = LinearLayout(c)
        controls.orientation = LinearLayout.HORIZONTAL
        controls.gravity = Gravity.CENTER
        controls.addView(prev, LinearLayout.LayoutParams(dp(c, 52f), dp(c, 40f)))
        controls.addView(play, LinearLayout.LayoutParams(dp(c, 64f), dp(c, 40f)))
        controls.addView(next, LinearLayout.LayoutParams(dp(c, 52f), dp(c, 40f)))

        val full = LinearLayout(c)
        full.orientation = LinearLayout.VERTICAL
        full.setPadding(dp(c, 16f), dp(c, 14f), dp(c, 16f), dp(c, 8f))
        full.visibility = View.GONE
        full.alpha = 0f
        full.addView(info, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        val bl = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(c, 4f))
        bl.topMargin = dp(c, 12f)
        full.addView(bar, bl)
        val cl = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
        cl.topMargin = dp(c, 6f)
        full.addView(controls, cl)
        card.addView(full, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))

        // ketuk = buka/tutup, geser ke atas = hilang
        val gd = GestureDetector(c, object : GestureDetector.SimpleOnGestureListener() {
            override fun onDown(e: MotionEvent): Boolean = true

            override fun onSingleTapUp(e: MotionEvent): Boolean {
                setExpanded(c, !expanded)
                touchTimer(c)
                return true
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

        return Ui(host, card, bg, compact, full, cCover, cTitle, eq, eCover, eTitle, eArtist, play, bar)
    }

    private fun controlButton(c: Context, res: Int, js: String): ImageView {
        val b = ImageView(c)
        b.setImageResource(res)
        b.setColorFilter(Color.WHITE)
        b.setPadding(dp(c, 10f), dp(c, 8f), dp(c, 10f), dp(c, 8f))
        b.setOnClickListener {
            MainActivity.js(js)
            touchTimer(c)
        }
        return b
    }
}
