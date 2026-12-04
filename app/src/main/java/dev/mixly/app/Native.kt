package dev.mixly.app

/**
 * Jembatan ke pustaka Rust (rust/src/lib.rs).
 * Kalau .so gagal dimuat, pakai cadangan Kotlin supaya app tidak crash.
 */
object Native {
    val loaded: Boolean = try {
        System.loadLibrary("mixly_native")
        true
    } catch (_: UnsatisfiedLinkError) {
        false
    }

    private external fun cacheKey(url: String): String?
    private external fun pruneCache(dir: String, maxBytes: Long): Long
    private external fun version(): String?

    /** Kunci file cache dari URL (FNV-1a 64 bit, hex). */
    fun keyFor(url: String): String =
        (if (loaded) cacheKey(url) else null) ?: fallbackKey(url)

    /** Hapus file tertua sampai ukuran folder <= maxBytes. Balik: byte yang dibuang. */
    fun prune(dir: String, maxBytes: Long): Long =
        if (loaded) pruneCache(dir, maxBytes) else 0L

    fun nativeVersion(): String = (if (loaded) version() else null) ?: "kotlin-fallback"

    private fun fallbackKey(url: String): String {
        var h = -0x340d631b7bdddcdbL // 0xcbf29ce484222325
        for (b in url.toByteArray()) {
            h = h xor (b.toLong() and 0xff)
            h *= 0x100000001b3L
        }
        return java.lang.Long.toHexString(h).padStart(16, '0')
    }
}
