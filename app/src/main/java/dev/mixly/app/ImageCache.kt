package dev.mixly.app

import android.content.Context
import android.webkit.WebResourceResponse
import java.io.File
import java.io.FileInputStream
import java.net.HttpURLConnection
import java.net.URL

/** Cache cover lagu di disk. Kunci dan pembersihan dikerjakan Rust. */
class ImageCache(ctx: Context) {
    private val dir = File(ctx.cacheDir, "img").apply { mkdirs() }

    fun trim() {
        Native.prune(dir.absolutePath, MAX_BYTES)
    }

    /** Balik null kalau gagal, biar WebView ambil sendiri. */
    fun load(url: String): WebResourceResponse? {
        return try {
            val key = Native.keyFor(url)
            val body = File(dir, key)
            val meta = File(dir, "$key.m")
            if (!body.exists() || !meta.exists()) {
                if (!download(url, body, meta)) return null
            } else {
                body.setLastModified(System.currentTimeMillis()) // tandai baru dipakai
            }
            WebResourceResponse(meta.readText(), null, 200, "OK", HEADERS, FileInputStream(body))
        } catch (_: Exception) {
            null
        }
    }

    private fun download(url: String, body: File, meta: File): Boolean {
        val c = URL(url).openConnection() as HttpURLConnection
        try {
            c.connectTimeout = 8_000
            c.readTimeout = 15_000
            c.instanceFollowRedirects = true
            if (c.responseCode != 200) return false
            val type = c.contentType?.substringBefore(';')?.trim().orEmpty()
            if (!type.startsWith("image/")) return false
            val tmp = File(body.parentFile, body.name + ".tmp")
            var total = 0L
            c.inputStream.use { input ->
                tmp.outputStream().use { out ->
                    val buf = ByteArray(16 * 1024)
                    while (true) {
                        val n = input.read(buf)
                        if (n < 0) break
                        total += n
                        if (total > MAX_ONE) { tmp.delete(); return false }
                        out.write(buf, 0, n)
                    }
                }
            }
            if (!tmp.renameTo(body)) { tmp.delete(); return false }
            meta.writeText(type)
            return true
        } finally {
            c.disconnect()
        }
    }

    companion object {
        private const val MAX_BYTES = 200L * 1024 * 1024
        private const val MAX_ONE = 8L * 1024 * 1024
        private val HEADERS = mapOf("Access-Control-Allow-Origin" to "*")
    }
}
