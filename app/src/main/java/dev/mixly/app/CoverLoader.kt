package dev.mixly.app

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.BitmapShader
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Shader
import android.os.Handler
import android.os.Looper
import android.util.LruCache
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

/** Ambil sampul kecil untuk Dynamic Island dan widget. Hasil dibalik ke thread utama. */
object CoverLoader {
    private val cache = LruCache<String, Bitmap>(24)
    private val pool = Executors.newFixedThreadPool(2)
    private val main = Handler(Looper.getMainLooper())

    fun get(url: String, size: Int, cb: (Bitmap?) -> Unit) {
        if (!url.startsWith("https://")) {
            main.post { cb(null) }
            return
        }
        val key = "$url@$size"
        val hit = cache.get(key)
        if (hit != null) {
            main.post { cb(hit) }
            return
        }
        pool.execute {
            val bmp = try {
                download(url, size)
            } catch (_: Exception) {
                null
            }
            if (bmp != null) cache.put(key, bmp)
            main.post { cb(bmp) }
        }
    }

    private fun download(url: String, size: Int): Bitmap? {
        val c = URL(url).openConnection() as HttpURLConnection
        try {
            c.connectTimeout = 8_000
            c.readTimeout = 12_000
            c.instanceFollowRedirects = true
            if (c.responseCode !in 200..299) return null
            val bytes = c.inputStream.use { it.readBytes() }
            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
            var sample = 1
            while (bounds.outWidth / (sample * 2) >= size && bounds.outHeight / (sample * 2) >= size) sample *= 2
            val opts = BitmapFactory.Options().apply { inSampleSize = sample }
            val full = BitmapFactory.decodeByteArray(bytes, 0, bytes.size, opts) ?: return null
            val side = minOf(full.width, full.height)
            val sq = Bitmap.createBitmap(full, (full.width - side) / 2, (full.height - side) / 2, side, side)
            return Bitmap.createScaledBitmap(sq, size, size, true)
        } finally {
            c.disconnect()
        }
    }

    /** Sudut membulat. RemoteViews (widget) tidak bisa memotong gambar sendiri. */
    fun rounded(b: Bitmap, r: Float): Bitmap {
        val out = Bitmap.createBitmap(b.width, b.height, Bitmap.Config.ARGB_8888)
        val paint = Paint(Paint.ANTI_ALIAS_FLAG)
        paint.shader = BitmapShader(b, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP)
        Canvas(out).drawRoundRect(RectF(0f, 0f, b.width.toFloat(), b.height.toFloat()), r, r, paint)
        return out
    }
}
