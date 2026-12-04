package dev.mixly.app

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.FileProvider
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONObject
import java.io.File
import java.security.MessageDigest
import java.util.concurrent.TimeUnit

/**
 * Cek dan pasang update dari server sendiri (repo GitHub privat, jadi tidak bisa lewat Releases).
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
    @Volatile private var busy = false
    @Volatile private var waitPerm = false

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

    fun check(ctx: Context) {
        val app = ctx.applicationContext
        Thread {
            try {
                val req = Request.Builder().url(INFO_URL).header("Cache-Control", "no-cache").build()
                http.newCall(req).execute().use { r ->
                    if (!r.isSuccessful) { ev("error") { put("msg", "Server balas ${r.code}") }; return@Thread }
                    val j = JSONObject(r.body?.string().orEmpty())
                    val info = Info(
                        code = j.getLong("versionCode"),
                        name = j.optString("versionName", ""),
                        apkUrl = resolve(j.optString("apk", "/Mixly.apk")),
                        sha256 = j.optString("sha256", "").lowercase(),
                        notes = j.optString("notes", ""),
                    )
                    if (info.code > currentCode(app)) {
                        pending = info
                        ev("available") {
                            put("name", info.name); put("code", info.code); put("notes", info.notes)
                        }
                    } else {
                        pending = null
                        ev("none") { put("name", currentName(app)) }
                    }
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

    fun download(ctx: Context) {
        val info = pending ?: run { ev("error") { put("msg", "Cek update dulu") }; return }
        if (busy) return
        busy = true
        val app = ctx.applicationContext
        Thread {
            try {
                val dir = File(app.cacheDir, "update").apply { mkdirs(); listFiles()?.forEach { it.delete() } }
                val out = File(dir, "Mixly.apk")
                val md = MessageDigest.getInstance("SHA-256")
                http.newCall(Request.Builder().url(info.apkUrl).build()).execute().use { r ->
                    if (!r.isSuccessful) throw IllegalStateException("Unduh gagal (${r.code})")
                    val body = r.body ?: throw IllegalStateException("Respons kosong")
                    val total = body.contentLength()
                    var done = 0L
                    var lastPct = -1
                    body.byteStream().use { inp ->
                        out.outputStream().use { os ->
                            val buf = ByteArray(64 * 1024)
                            while (true) {
                                val n = inp.read(buf)
                                if (n < 0) break
                                os.write(buf, 0, n); md.update(buf, 0, n); done += n
                                if (total > 0) {
                                    val pct = (done * 100 / total).toInt()
                                    if (pct != lastPct) { lastPct = pct; ev("downloading") { put("pct", pct) } }
                                }
                            }
                        }
                    }
                }
                val hex = md.digest().joinToString("") { "%02x".format(it) }
                if (info.sha256.isNotEmpty() && hex != info.sha256) {
                    out.delete()
                    throw IllegalStateException("Checksum APK tidak cocok")
                }
                ev("ready")
                install(app, out)
            } catch (e: Exception) {
                ev("error") { put("msg", e.message ?: "Unduh gagal") }
            } finally {
                busy = false
            }
        }.start()
    }

    private fun install(ctx: Context, apk: File) {
        // Android 8+: izin "pasang app tidak dikenal" per app.
        if (Build.VERSION.SDK_INT >= 26 && !ctx.packageManager.canRequestPackageInstalls()) {
            waitPerm = true
            ev("need_permission")
            ctx.startActivity(
                Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${ctx.packageName}"))
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            )
            return
        }
        val uri = FileProvider.getUriForFile(ctx, "${ctx.packageName}.fileprovider", apk)
        ctx.startActivity(
            Intent(Intent.ACTION_VIEW)
                .setDataAndType(uri, "application/vnd.android.package-archive")
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
        )
    }

    /** Dipanggil lagi setelah user beri izin dan kembali ke app. */
    fun retryInstall(ctx: Context) {
        if (!waitPerm) return
        val f = File(ctx.cacheDir, "update/Mixly.apk")
        if (f.exists() && Build.VERSION.SDK_INT >= 26 && ctx.packageManager.canRequestPackageInstalls()) { waitPerm = false; install(ctx, f) }
    }
}
