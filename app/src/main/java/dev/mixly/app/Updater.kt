package dev.mixly.app

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONObject
import java.util.concurrent.TimeUnit

/**
 * Cek update dari server sendiri (repo GitHub privat, jadi tidak bisa lewat Releases).
 *
 * Server (Wispbyte, https://mixly.wisp.uno) menyajikan:
 *   GET /update.json  -> {"versionCode":12,"versionName":"1.0.12","apk":"/Mixly.apk","sha256":"...","notes":"..."}
 *   GET /Mixly.apk    -> APK
 *
 * Android hanya mau menimpa app kalau APK baru ditandatangani key yang sama,
 * jadi APK palsu dari server tidak bisa menimpa app ini.
 */
object Updater {
    const val BASE = "https://mixly.wisp.uno"
    private const val INFO_URL = "$BASE/update.json"
    const val PAGE_URL = "$BASE/?auto=1"

    private val http = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(60, TimeUnit.SECONDS)
        .build()

    data class Info(
        val code: Long,
        val name: String,
        val apkUrl: String,
        val sha256: String,
        val notes: String,
    )

    @Volatile private var pending: Info? = null

    fun currentCode(ctx: Context): Long {
        val p = ctx.packageManager.getPackageInfo(ctx.packageName, 0)
        return if (Build.VERSION.SDK_INT >= 28) p.longVersionCode else @Suppress("DEPRECATION") p.versionCode.toLong()
    }

    fun currentName(ctx: Context): String =
        ctx.packageManager.getPackageInfo(ctx.packageName, 0).versionName ?: ""

    /** Balik event JSON ke halaman lewat window.mixlyUpdate(...). */
    private fun emit(o: JSONObject) {
        MainActivity.js("window.mixlyUpdate&&window.mixlyUpdate(${JSONObject.quote(o.toString())})")
    }

    private fun ev(state: String, block: JSONObject.() -> Unit = {}) =
        emit(JSONObject().put("state", state).apply(block))

    /** Ambil info versi terbaru dari server. Blocking, panggil dari thread background. */
    fun fetchInfo(): Info {
        val req = Request.Builder().url(INFO_URL).header("Cache-Control", "no-cache").build()
        http.newCall(req).execute().use { r ->
            if (!r.isSuccessful) throw IllegalStateException("Server balas ${r.code}")
            val j = JSONObject(r.body?.string().orEmpty())
            return Info(
                code = j.getLong("versionCode"),
                name = j.optString("versionName", ""),
                apkUrl = resolve(j.optString("apk", "/Mixly.apk")),
                sha256 = j.optString("sha256", "").lowercase(),
                notes = j.optString("notes", ""),
            )
        }
    }

    fun check(ctx: Context) {
        val app = ctx.applicationContext
        Thread {
            try {
                val info = fetchInfo()
                if (info.code > currentCode(app)) {
                    pending = info
                    ev("available") {
                        put("name", info.name); put("code", info.code); put("notes", info.notes)
                    }
                } else {
                    pending = null
                    UpdateJob.clear(app)
                    ev("none") { put("name", currentName(app)) }
                }
            } catch (e: Exception) {
                ev("error") { put("msg", e.message ?: "Gagal cek update") }
            }
        }.start()
    }

    /** APK harus dari server sendiri, lewat https. */
    private fun resolve(apk: String): String {
        val u = if (apk.startsWith("http")) apk else BASE + (if (apk.startsWith("/")) apk else "/$apk")
        val host = Uri.parse(u).host
        require(u.startsWith("https://") && host == Uri.parse(BASE).host) { "URL APK tidak dipercaya" }
        return u
    }

    /** Buka halaman web. Halaman itu langsung mulai mengunduh APK (?auto=1). */
    fun openPage(ctx: Context) {
        ctx.startActivity(
            Intent(Intent.ACTION_VIEW, Uri.parse(PAGE_URL)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        )
    }
}
