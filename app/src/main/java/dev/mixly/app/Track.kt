package dev.mixly.app

import android.content.Context

/** Lagu yang sedang diputar. Dipakai notifikasi, Dynamic Island, dan widget. */
data class Track(
    val title: String,
    val artist: String,
    val playing: Boolean,
    val cover: String,
    val posMs: Long,
    val durMs: Long,
    val at: Long,
    val shuffle: Boolean = false,
    val liked: Boolean = false
) {
    companion object {
        val EMPTY = Track("", "", false, "", 0L, 0L, 0L)
    }
}

/** Simpan lagu terakhir supaya widget tetap punya isi walau proses mati. */
object NowPlaying {
    private const val FILE = "mixly_now"

    @Volatile
    var cur: Track = Track.EMPTY

    fun set(ctx: Context, t: Track) {
        cur = t
        ctx.getSharedPreferences(FILE, Context.MODE_PRIVATE).edit()
            .putString("title", t.title).putString("artist", t.artist).putString("cover", t.cover)
            .apply()
    }

    fun clear(ctx: Context) {
        cur = Track.EMPTY
        ctx.getSharedPreferences(FILE, Context.MODE_PRIVATE).edit().clear().apply()
    }

    fun read(ctx: Context): Track {
        if (cur.title.isNotEmpty()) return cur
        val p = ctx.getSharedPreferences(FILE, Context.MODE_PRIVATE)
        return Track(
            p.getString("title", "") ?: "", p.getString("artist", "") ?: "",
            false, p.getString("cover", "") ?: "", 0L, 0L, 0L
        )
    }
}
