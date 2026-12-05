package dev.mixly.app

import android.net.Uri
import android.webkit.WebResourceResponse
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit

/**
 * YouTube Music lewat API internal (/youtubei/v1), cara yang sama dengan APK lama:
 *  - cari dan browse: client WEB_REMIX
 *  - ambil audio: client IOS_PRODUCER, lalu ANDROID_VR dan IOS kalau gagal
 *
 * Halaman web memanggil lewat fetch("/yt/...") ke host yang sama. MainActivity
 * mencegat permintaan itu dan menyerahkannya ke [handle]. Jadi tidak ada CORS.
 * Cara ini tidak resmi dan bisa rusak kapan saja kalau YouTube mengubah sesuatu.
 */
object YouTubeMusic {

    private const val WEB_VERSION = "1.20260707.12.00"
    private const val WEB_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:128.0) Gecko/20100101 Firefox/128.0"
    private const val MUSIC = "https://music.youtube.com/youtubei/v1/"
    private const val PLAYER = "https://youtubei.googleapis.com/youtubei/v1/player?prettyPrint=false"

    // Parameter filter hasil pencarian.
    private const val F_SONG = "EgWKAQIIAWoMEA4QChADEAQQCRAF"
    private const val F_ALBUM = "EgWKAQIYAWoMEA4QChADEAQQCRAF"
    private const val F_ARTIST = "EgWKAQIgAWoMEA4QChADEAQQCRAF"

    private val JSON = "application/json".toMediaType()

    private val http = OkHttpClient.Builder()
        .connectTimeout(10, TimeUnit.SECONDS)
        .readTimeout(25, TimeUnit.SECONDS)
        .followRedirects(true)
        .build()

    /** Satu client untuk ambil audio. */
    private class PlayerClient(
        val name: String,
        val id: Int,
        val version: String,
        val ua: String,
        val fields: Map<String, Any>,
    )

    private val playerClients = listOf(
        PlayerClient(
            "IOS_PRODUCER", 92, "0.147.945",
            "com.google.ios.youtubeproducer/0.147.945 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)",
            mapOf("deviceMake" to "Apple", "deviceModel" to "iPhone16,2", "osName" to "iPhone", "osVersion" to "18.3.2.22D82"),
        ),
        PlayerClient(
            "ANDROID_VR", 28, "1.60.19",
            "com.google.android.apps.youtube.vr.oculus/1.60.19 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip",
            mapOf(
                "deviceMake" to "Oculus", "deviceModel" to "Quest 3", "osName" to "Android",
                "osVersion" to "12L", "androidSdkVersion" to 32,
            ),
        ),
        PlayerClient(
            "IOS", 5, "20.10.4",
            "com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)",
            mapOf("deviceMake" to "Apple", "deviceModel" to "iPhone16,2", "osName" to "iPhone", "osVersion" to "18.3.2.22D82"),
        ),
    )

    private class Stream(val url: String, val ua: String, val mime: String, val clientIndex: Int, val expiresAt: Long, val label: String = "")

    private val streams = ConcurrentHashMap<String, Stream>()

    @Volatile private var visitorData: String? = null

    // ---------------------------------------------------------------- HTTP

    private fun post(url: String, body: JSONObject, headers: Map<String, String>): JSONObject {
        val rb = Request.Builder().url(url).post(body.toString().toRequestBody(JSON))
        headers.forEach { (k, v) -> rb.header(k, v) }
        http.newCall(rb.build()).execute().use { r ->
            val text = r.body?.string().orEmpty()
            if (!r.isSuccessful) throw IllegalStateException("YouTube HTTP ${r.code}")
            return JSONObject(text)
        }
    }

    private fun visitor(): String? {
        visitorData?.let { return it }
        return try {
            val body = JSONObject().put("context", webContext(null))
            val res = post(MUSIC + "visitor_id?prettyPrint=false", body, webHeaders(null))
            val v = str(res, "responseContext.visitorData")
            visitorData = v
            v
        } catch (_: Exception) {
            null
        }
    }

    private fun webContext(vd: String?): JSONObject {
        val client = JSONObject()
            .put("clientName", "WEB_REMIX")
            .put("clientVersion", WEB_VERSION)
            .put("hl", "id")
            .put("gl", "ID")
        if (vd != null) client.put("visitorData", vd)
        return JSONObject().put("client", client)
    }

    private fun webHeaders(vd: String?): Map<String, String> {
        val h = hashMapOf(
            "User-Agent" to WEB_UA,
            "Origin" to "https://music.youtube.com",
            "Referer" to "https://music.youtube.com/",
            "X-YouTube-Client-Name" to "67",
            "X-YouTube-Client-Version" to WEB_VERSION,
            "Accept-Language" to "id-ID,id;q=0.9,en;q=0.8",
        )
        if (vd != null) h["X-Goog-Visitor-Id"] = vd
        return h
    }

    private fun web(endpoint: String, extra: JSONObject): JSONObject {
        val vd = visitor()
        val body = JSONObject().put("context", webContext(vd))
        val keys = extra.keys()
        while (keys.hasNext()) {
            val k = keys.next()
            body.put(k, extra.get(k))
        }
        return post(MUSIC + endpoint + "?prettyPrint=false", body, webHeaders(vd))
    }

    // ---------------------------------------------------------------- JSON helpers

    /** Ambil nilai lewat jalur "a.b.0.c". Angka berarti indeks array. */
    private fun get(root: Any?, path: String): Any? {
        var c: Any? = root
        for (seg in path.split('.')) {
            val node = c
            c = when (node) {
                is JSONObject -> node.opt(seg)
                is JSONArray -> {
                    val n = seg.toIntOrNull()
                    if (n == null) null else node.opt(n)
                }
                else -> null
            }
            if (c == null || c == JSONObject.NULL) return null
        }
        return c
    }

    private fun str(root: Any?, path: String): String? = get(root, path) as? String

    /** Kumpulkan semua objek bernama [key] di mana pun di dalam [n]. */
    private fun collect(n: Any?, key: String, out: MutableList<JSONObject>) {
        when (n) {
            is JSONObject -> {
                val it = n.keys()
                while (it.hasNext()) {
                    val k = it.next()
                    val v = n.opt(k)
                    if (k == key && v is JSONObject) out.add(v) else collect(v, key, out)
                }
            }
            is JSONArray -> for (i in 0 until n.length()) collect(n.opt(i), key, out)
        }
    }

    private fun findArray(n: Any?, key: String): JSONArray? {
        when (n) {
            is JSONObject -> {
                val it = n.keys()
                while (it.hasNext()) {
                    val k = it.next()
                    val v = n.opt(k)
                    if (k == key && v is JSONArray) return v
                    val deep = findArray(v, key)
                    if (deep != null) return deep
                }
            }
            is JSONArray -> for (i in 0 until n.length()) {
                val deep = findArray(n.opt(i), key)
                if (deep != null) return deep
            }
        }
        return null
    }

    /** Semua "run" teks yang punya link browse berawalan [prefix] (UC = artis, MPRE = album). */
    private fun collectRuns(n: Any?, prefix: String, out: MutableList<JSONObject>) {
        when (n) {
            is JSONObject -> {
                val id = str(n, "navigationEndpoint.browseEndpoint.browseId")
                if (n.has("text") && id != null && id.startsWith(prefix)) out.add(n)
                val it = n.keys()
                while (it.hasNext()) collectRuns(n.opt(it.next()), prefix, out)
            }
            is JSONArray -> for (i in 0 until n.length()) collectRuns(n.opt(i), prefix, out)
        }
    }

    private fun runsOf(col: Any?): List<JSONObject> {
        val a = get(col, "musicResponsiveListItemFlexColumnRenderer.text.runs") as? JSONArray ?: return emptyList()
        val out = ArrayList<JSONObject>()
        for (i in 0 until a.length()) a.optJSONObject(i)?.let { out.add(it) }
        return out
    }

    private fun cover(n: Any?): String {
        val arr = findArray(n, "thumbnails") ?: return ""
        val u = arr.optJSONObject(arr.length() - 1)?.optString("url").orEmpty()
        return Regex("=w\\d+-h\\d+.*$").replace(u, "=w512-h512-l90-rj")
    }

    private val durRe = Regex("^\\d{1,2}(:\\d{2}){1,2}$")

    private fun parseDur(s: String): Int {
        var total = 0
        for (p in s.split(':')) total = total * 60 + (p.toIntOrNull() ?: 0)
        return total
    }

    private val typeWords = setOf("Song", "Lagu", "Video", "Single", "Album", "EP", "Artist", "Artis")

    // ---------------------------------------------------------------- parsing

    private fun songFromRow(row: JSONObject, fbArtist: String, fbCover: String, fbAlbum: String): JSONObject? {
        val vid = str(row, "playlistItemData.videoId")
            ?: str(row, "overlay.musicItemThumbnailOverlayRenderer.content.musicPlayButtonRenderer.playNavigationEndpoint.watchEndpoint.videoId")
            ?: return null
        val cols = row.optJSONArray("flexColumns") ?: return null
        val title = runsOf(cols.opt(0)).firstOrNull()?.optString("text").orEmpty()
        if (title.isBlank()) return null

        val runs = runsOf(cols.opt(1))
        val artists = ArrayList<String>()
        var artistId: String? = null
        var album: String? = null
        var albumId: String? = null
        var dur = 0
        val plain = ArrayList<String>()
        for (r in runs) {
            val text = r.optString("text")
            val bid = str(r, "navigationEndpoint.browseEndpoint.browseId")
            when {
                bid != null && bid.startsWith("UC") -> { artists.add(text); if (artistId == null) artistId = bid }
                bid != null && bid.startsWith("MPRE") -> { album = text; albumId = bid }
                durRe.matches(text) -> dur = parseDur(text)
                text.trim() != "•" && text.isNotBlank() && bid == null -> plain.add(text)
            }
        }
        if (dur == 0) {
            val fixed = str(row, "fixedColumns.0.musicResponsiveListItemFixedColumnRenderer.text.runs.0.text")
            if (fixed != null && durRe.matches(fixed)) dur = parseDur(fixed)
        }
        var artist = artists.joinToString(", ")
        if (artist.isEmpty() && plain.isNotEmpty()) {
            val list = if (plain.size > 1 && plain[0] in typeWords) plain.drop(1) else plain
            artist = list.firstOrNull { !durRe.matches(it) && !it.contains("x ") && !it.contains("kali") }.orEmpty()
        }
        if (artist.isEmpty()) artist = fbArtist
        val cv = cover(row).ifEmpty { fbCover }
        if (album == null && fbAlbum.isNotEmpty()) album = fbAlbum

        val o = JSONObject()
        o.put("id", "y$vid")
        o.put("title", title)
        o.put("artist", artist)
        o.put("cover", cv)
        if (artistId != null) o.put("artistId", "y:$artistId")
        if (albumId != null) o.put("albumId", "y:$albumId")
        if (album != null) o.put("album", album)
        if (dur > 0) o.put("dur", dur)
        return o
    }

    private fun songsFrom(res: JSONObject, fbArtist: String = "", fbCover: String = "", fbAlbum: String = "", max: Int = 60): JSONArray {
        val rows = ArrayList<JSONObject>()
        collect(res, "musicResponsiveListItemRenderer", rows)
        val seen = HashSet<String>()
        val out = JSONArray()
        for (row in rows) {
            val s = songFromRow(row, fbArtist, fbCover, fbAlbum) ?: continue
            if (!seen.add(s.getString("id"))) continue
            out.put(s)
            if (out.length() >= max) break
        }
        return out
    }

    // ---------------------------------------------------------------- API untuk halaman

    fun tracks(q: String): JSONArray {
        if (q.isBlank()) return trending()
        val res = web("search", JSONObject().put("query", q).put("params", F_SONG))
        return songsFrom(res, max = 30)
    }

    private fun trending(): JSONArray {
        try {
            val home = web("browse", JSONObject().put("browseId", "FEmusic_home"))
            val list = songsFrom(home, max = 30)
            if (list.length() >= 5) return list
        } catch (_: Exception) { /* pakai pencarian */ }
        val res = web("search", JSONObject().put("query", "lagu hits terbaru").put("params", F_SONG))
        return songsFrom(res, max = 30)
    }

    /** kind: "art" untuk artis, selain itu album. */
    fun entries(q: String, kind: String): JSONArray {
        val artist = kind == "art"
        val res = web("search", JSONObject().put("query", q).put("params", if (artist) F_ARTIST else F_ALBUM))
        val rows = ArrayList<JSONObject>()
        collect(res, "musicResponsiveListItemRenderer", rows)
        val out = JSONArray()
        val seen = HashSet<String>()
        for (row in rows) {
            val bid = str(row, "navigationEndpoint.browseEndpoint.browseId") ?: continue
            if (artist && !bid.startsWith("UC")) continue
            if (!artist && !bid.startsWith("MPRE")) continue
            if (!seen.add(bid)) continue
            val cols = row.optJSONArray("flexColumns") ?: continue
            val title = runsOf(cols.opt(0)).firstOrNull()?.optString("text").orEmpty()
            if (title.isBlank()) continue
            val sub = runsOf(cols.opt(1)).map { it.optString("text") }
            val parts = if (sub.size > 2 && sub[0] in typeWords) sub.drop(2) else sub
            out.put(
                JSONObject()
                    .put("id", "y:$bid")
                    .put("title", title)
                    .put("subtitle", parts.joinToString("").ifBlank { if (artist) "Artis" else "Album" })
                    .put("cover", cover(row)),
            )
            if (out.length() >= 20) break
        }
        return out
    }

    /** Album rilis baru (untuk bagian "Rilis baru" di Beranda). */
    fun newReleases(): JSONArray {
        val res = web("browse", JSONObject().put("browseId", "FEmusic_new_releases_albums"))
        val cards = ArrayList<JSONObject>()
        collect(res, "musicTwoRowItemRenderer", cards)
        val out = JSONArray()
        val seen = HashSet<String>()
        for (c in cards) {
            val bid = str(c, "navigationEndpoint.browseEndpoint.browseId") ?: continue
            if (!bid.startsWith("MPRE") || !seen.add(bid)) continue
            val title = str(c, "title.runs.0.text").orEmpty()
            if (title.isBlank()) continue
            val runs = (get(c, "subtitle.runs") as? JSONArray)?.let { a ->
                (0 until a.length()).map { a.optJSONObject(it)?.optString("text").orEmpty() }
            }.orEmpty()
            val parts = if (runs.size > 2 && runs[0] in typeWords) runs.drop(2) else runs
            out.put(
                JSONObject()
                    .put("id", "y:$bid")
                    .put("title", title)
                    .put("subtitle", parts.joinToString("").ifBlank { "Album" })
                    .put("cover", cover(c)),
            )
            if (out.length() >= 24) break
        }
        return out
    }

    /** kind: "artis" atau "album" (nama rute di halaman). [id] adalah browseId YouTube. */
    fun browse(kind: String, id: String): JSONObject {
        val res = web("browse", JSONObject().put("browseId", id))
        if (kind == "artis") {
            val headers = ArrayList<JSONObject>()
            collect(res, "musicImmersiveHeaderRenderer", headers)
            collect(res, "musicVisualHeaderRenderer", headers)
            val h = headers.firstOrNull()
            val name = str(h, "title.runs.0.text").orEmpty()
            val cv = cover(h)
            val sub = str(h, "subscriptionButton.subscribeButtonRenderer.subscriberCountText.runs.0.text").orEmpty()
            val songs = songsFrom(res, fbArtist = name, max = 50)

            val cards = ArrayList<JSONObject>()
            collect(res, "musicTwoRowItemRenderer", cards)
            val items = JSONArray()
            val seen = HashSet<String>()
            for (c in cards) {
                val bid = str(c, "navigationEndpoint.browseEndpoint.browseId") ?: continue
                if (!bid.startsWith("MPRE") || !seen.add(bid)) continue
                val sub2 = (get(c, "subtitle.runs") as? JSONArray)?.let { a ->
                    (0 until a.length()).map { a.optJSONObject(it)?.optString("text").orEmpty() }.lastOrNull().orEmpty()
                }.orEmpty()
                items.put(
                    JSONObject()
                        .put("id", "y:$bid")
                        .put("title", str(c, "title.runs.0.text").orEmpty())
                        .put("subtitle", sub2.ifBlank { "Album" })
                        .put("cover", cover(c)),
                )
            }
            val sections = JSONArray()
            if (items.length() > 0) {
                sections.put(JSONObject().put("kind", "album").put("title", "Album").put("items", items))
            }
            return JSONObject()
                .put("title", name)
                .put("subtitle", sub.ifBlank { "Artis" })
                .put("cover", cv)
                .put("songs", songs)
                .put("sections", sections)
        }

        // album atau playlist
        val headers = ArrayList<JSONObject>()
        collect(res, "musicResponsiveHeaderRenderer", headers)
        collect(res, "musicDetailHeaderRenderer", headers)
        val h = headers.firstOrNull()
        val title = str(h, "title.runs.0.text").orEmpty()
        val cv = cover(h)
        val artistRuns = ArrayList<JSONObject>()
        if (h != null) collectRuns(h, "UC", artistRuns)
        val artist = artistRuns.firstOrNull()?.optString("text").orEmpty()
        val subRuns = (get(h, "subtitle.runs") as? JSONArray)
        var year = ""
        if (subRuns != null) {
            for (i in 0 until subRuns.length()) {
                val t = subRuns.optJSONObject(i)?.optString("text").orEmpty()
                if (Regex("^(19|20)\\d{2}$").matches(t)) year = t
            }
        }
        val songs = songsFrom(res, fbArtist = artist, fbCover = cv, fbAlbum = title, max = 100)
        return JSONObject()
            .put("title", title)
            .put("artist", artist)
            .put("subtitle", year.ifBlank { "Album" })
            .put("cover", cv)
            .put("songs", songs)
            .put("sections", JSONArray())
    }

    // ---------------------------------------------------------------- ambil audio

    private fun playerRequest(videoId: String, c: PlayerClient): JSONObject {
        val client = JSONObject()
            .put("clientName", c.name)
            .put("clientVersion", c.version)
            .put("userAgent", c.ua)
            .put("hl", "en")
            .put("gl", "US")
        for ((k, v) in c.fields) client.put(k, v)
        return JSONObject()
            .put("context", JSONObject().put("client", client))
            .put("videoId", videoId)
            .put("contentCheckOk", true)
            .put("racyCheckOk", true)
            .put("playbackContext", JSONObject().put("contentPlaybackContext", JSONObject().put("html5Preference", "HTML5_PREF_WANTS")))
    }

    /** Pilih audio terbaik yang punya URL langsung. Utamakan mp4 (AAC) karena paling aman di WebView. */
    private fun pickAudio(res: JSONObject): Triple<String, String, String>? {
        val sd = res.optJSONObject("streamingData") ?: return null
        val fmts = ArrayList<JSONObject>()
        for (key in listOf("adaptiveFormats", "formats")) {
            val a = sd.optJSONArray(key) ?: continue
            for (i in 0 until a.length()) a.optJSONObject(i)?.let { fmts.add(it) }
        }
        val audio = fmts.filter { it.optString("mimeType").startsWith("audio/") && it.optString("url").isNotEmpty() }
        val best = audio.filter { it.optString("mimeType").startsWith("audio/mp4") }.maxByOrNull { it.optInt("bitrate") }
            ?: audio.maxByOrNull { it.optInt("bitrate") }
        if (best != null) {
            val full = best.optString("mimeType")
            val codec = when {
                full.contains("opus") -> "Opus"
                full.contains("mp4a") -> "AAC"
                full.contains("vorbis") -> "Vorbis"
                else -> full.substringAfter('/').substringBefore(';').uppercase()
            }
            val kbps = (best.optInt("averageBitrate").takeIf { it > 0 } ?: best.optInt("bitrate")) / 1000
            return Triple(best.getString("url"), full.substringBefore(';'), if (kbps > 0) "$codec · $kbps kbps" else codec)
        }
        return null
    }

    private fun resolve(videoId: String, startAt: Int): Stream {
        var lastError = "tidak ada audio"
        for (i in startAt until playerClients.size) {
            val c = playerClients[i]
            try {
                val headers = hashMapOf(
                    "User-Agent" to c.ua,
                    "X-YouTube-Client-Name" to c.id.toString(),
                    "X-YouTube-Client-Version" to c.version,
                )
                val res = post(PLAYER, playerRequest(videoId, c), headers)
                val status = str(res, "playabilityStatus.status")
                if (status != null && status != "OK") {
                    lastError = (str(res, "playabilityStatus.reason") ?: status)
                    continue
                }
                val pick = pickAudio(res)
                if (pick == null) { lastError = "${c.name}: tidak ada URL audio"; continue }
                val secs = res.optJSONObject("streamingData")?.optString("expiresInSeconds")?.toLongOrNull() ?: 3600L
                return Stream(pick.first, c.ua, pick.second, i, System.currentTimeMillis() + (secs - 120).coerceAtLeast(60) * 1000, pick.third)
            } catch (e: Exception) {
                lastError = "${c.name}: ${e.message}"
            }
        }
        throw IllegalStateException("Gagal ambil audio ($lastError)")
    }

    private fun streamInfo(videoId: String): Stream {
        streams[videoId]?.let { if (it.expiresAt > System.currentTimeMillis()) return it }
        val s = resolve(videoId, 0)
        streams[videoId] = s
        if (streams.size > 200) streams.keys.firstOrNull()?.let { streams.remove(it) }
        return s
    }

    private fun open(s: Stream, range: String?): Response {
        val req = Request.Builder()
            .url(s.url)
            .header("User-Agent", s.ua)
            .header("Range", range ?: "bytes=0-")
            .build()
        return http.newCall(req).execute()
    }

    private fun stream(videoId: String, range: String?): WebResourceResponse {
        require(Regex("[A-Za-z0-9_-]{11}").matches(videoId)) { "id lagu salah" }
        var s = streamInfo(videoId)
        var resp = open(s, range)
        if (resp.code == 403 || resp.code == 410 || resp.code == 404) {
            // URL basi atau ditolak. Buang cache, coba client berikutnya.
            resp.close()
            streams.remove(videoId)
            val next = if (s.clientIndex + 1 < playerClients.size) s.clientIndex + 1 else 0
            s = resolve(videoId, next)
            streams[videoId] = s
            resp = open(s, range)
        }
        val body = resp.body
        if (body == null || (resp.code != 200 && resp.code != 206)) {
            val code = resp.code
            resp.close()
            return fail(502, "Server audio balas $code")
        }
        val headers = HashMap<String, String>()
        headers["Access-Control-Allow-Origin"] = "*"
        headers["Accept-Ranges"] = "bytes"
        var code = resp.code
        val cr = resp.header("Content-Range")
        if (range == null && code == 206 && cr != null) {
            // Halaman tidak minta range, jadi balas 200 dengan panjang penuh.
            code = 200
            cr.substringAfter('/').toLongOrNull()?.let { headers["Content-Length"] = it.toString() }
        } else {
            if (cr != null) headers["Content-Range"] = cr
            resp.header("Content-Length")?.let { headers["Content-Length"] = it }
        }
        val mime = (resp.header("Content-Type") ?: s.mime).substringBefore(';')
        return WebResourceResponse(mime, null, code, if (code == 206) "Partial Content" else "OK", headers, body.byteStream())
    }


    // ---------------------------------------------------------------- impor playlist publik (Spotify, Apple Music)

    private fun fetchText(url: String): String {
        val req = Request.Builder().url(url)
            .header("User-Agent", "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36")
            .header("Accept-Language", "en-US,en;q=0.9")
            .build()
        http.newCall(req).execute().use { r ->
            check(r.code == 200) { "Halaman balas ${r.code}. Pastikan playlist-nya publik." }
            return r.body?.string().orEmpty()
        }
    }

    /** Cari objek pertama yang punya salah satu kunci. */
    private fun findObj(node: Any?, vararg keys: String): JSONObject? {
        when (node) {
            is JSONObject -> {
                if (keys.any { node.has(it) && node.opt(it) is JSONArray }) return node
                for (k in node.keys()) findObj(node.opt(k), *keys)?.let { return it }
            }
            is JSONArray -> for (i in 0 until node.length()) findObj(node.opt(i), *keys)?.let { return it }
        }
        return null
    }

    private fun clean(t: String) = t.replace('\u00a0', ' ').replace("&amp;", "&").trim()

    fun importList(link: String): JSONObject {
        val bad = "Tautan tidak dikenali. Gunakan tautan playlist atau album publik."
        val u = Uri.parse(link.trim())
        val host = (u.host ?: "").lowercase().removePrefix("www.")
        val rows = JSONArray()
        var name = ""
        fun add(title: String, artist: String) {
            if (title.isNotBlank() && rows.length() < 200) rows.put(JSONObject().put("title", clean(title)).put("artist", clean(artist)))
        }
        when (host) {
            "open.spotify.com" -> {
                val seg = u.pathSegments.filter { !it.startsWith("intl-") }
                val i = seg.indexOfFirst { it == "playlist" || it == "album" }
                require(i >= 0 && i + 1 < seg.size && Regex("[A-Za-z0-9]{10,30}").matches(seg[i + 1])) { bad }
                val html = fetchText("https://open.spotify.com/embed/${seg[i]}/${seg[i + 1]}")
                val m = Regex("<script id=\"__NEXT_DATA__\"[^>]*>(.*?)</script>", RegexOption.DOT_MATCHES_ALL).find(html)
                    ?: error("Halaman Spotify tidak bisa dibaca.")
                val ent = findObj(JSONObject(m.groupValues[1]), "trackList") ?: error("Lagu tidak ditemukan. Pastikan playlist-nya publik.")
                name = ent.optString("name").ifEmpty { ent.optString("title") }
                val a = ent.getJSONArray("trackList")
                for (k in 0 until a.length()) a.optJSONObject(k)?.let { add(it.optString("title"), it.optString("subtitle")) }
            }
            "music.apple.com" -> {
                require(u.pathSegments.any { it == "playlist" || it == "album" }) { bad }
                val html = fetchText(link.trim())
                for (m in Regex("<script type=\"application/ld\\+json\"[^>]*>(.*?)</script>", RegexOption.DOT_MATCHES_ALL).findAll(html)) {
                    val root = try { JSONObject(m.groupValues[1]) } catch (e: Exception) { continue }
                    val obj = findObj(root, "track", "tracks") ?: continue
                    name = obj.optString("name")
                    val a = obj.optJSONArray("track") ?: obj.optJSONArray("tracks") ?: continue
                    for (k in 0 until a.length()) {
                        val t = a.optJSONObject(k) ?: continue
                        val by = t.opt("byArtist")
                        val artist = when (by) {
                            is JSONObject -> by.optString("name")
                            is JSONArray -> (0 until by.length()).joinToString(", ") { by.optJSONObject(it)?.optString("name").orEmpty() }
                            else -> obj.optJSONObject("byArtist")?.optString("name").orEmpty()
                        }
                        add(t.optString("name"), artist)
                    }
                    if (rows.length() > 0) break
                }
            }
            else -> throw IllegalArgumentException(bad)
        }
        check(rows.length() > 0) { "Tidak ada lagu yang bisa dibaca. Pastikan playlist-nya publik." }
        return JSONObject().put("name", clean(name)).put("tracks", rows)
    }

    // ---------------------------------------------------------------- lirik multi-sumber (referensi: Mixly-main v1)

    private data class LyricLine(val t: Long, val text: String)
    private data class LyricResult(val lines: List<LyricLine>, val synced: Boolean, val source: String)

    private fun lrcMs(mm: String, ss: String, frac: String?): Long {
        val base = mm.toLongOrNull()?.times(60000)?.plus((ss.toLongOrNull() ?: 0L) * 1000) ?: return 0L
        val f = (frac ?: "").trim()
        val add = when (f.length) {
            0 -> 0L
            1 -> (f.toLongOrNull() ?: 0L) * 100L
            2 -> (f.toLongOrNull() ?: 0L) * 10L
            else -> (f.take(3).toLongOrNull() ?: 0L)
        }
        return base + add
    }

    private fun parseLrc(text: String): List<LyricLine> {
        val stamp = Regex("""\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?]""")
        val meta = Regex("""^\[(ti|ar|al|by|offset|re|ve|length):""", RegexOption.IGNORE_CASE)
        val out = ArrayList<LyricLine>()
        for (raw in text.lineSequence()) {
            val line = raw.trim()
            if (line.isEmpty() || meta.containsMatchIn(line)) continue
            val stamps = stamp.findAll(line).toList()
            if (stamps.isEmpty()) continue
            val body = line.substring(stamps.last().range.last + 1).trim()
            for (m in stamps) {
                out.add(LyricLine(lrcMs(m.groupValues[1], m.groupValues[2], m.groupValues[3].ifBlank { null }), body))
            }
        }
        return out.sortedBy { it.t }.filter { it.text.isNotBlank() || out.size > 1 }
    }

    private fun lyricsFromLrcLib(title: String, artist: String, durationSec: Int): LyricResult? {
        fun pick(obj: JSONObject): LyricResult? {
            val synced = obj.optString("syncedLyrics").orEmpty()
            val plain = obj.optString("plainLyrics").orEmpty()
            val lines = if (synced.isNotBlank()) parseLrc(synced) else emptyList()
            if (lines.isNotEmpty()) return LyricResult(lines, true, "LRCLIB")
            if (plain.isNotBlank()) return LyricResult(plain.lines().map { LyricLine(0, it.trim()) }.filter { it.text.isNotBlank() }, false, "LRCLIB")
            return null
        }
        try {
            val getUrl = "https://lrclib.net/api/get?" + listOf(
                "track_name" to title,
                "artist_name" to artist,
                "duration" to durationSec.coerceAtLeast(0).toString(),
            ).joinToString("&") { (k, v) -> "$k=${Uri.encode(v)}" }
            val getReq = Request.Builder().url(getUrl).header("User-Agent", "Mixly/1.0 (https://github.com/mixly)").build()
            http.newCall(getReq).execute().use { r ->
                if (r.isSuccessful) {
                    val body = r.body?.string().orEmpty()
                    if (body.isNotBlank()) pick(JSONObject(body))?.let { return it }
                }
            }
        } catch (_: Exception) { }
        try {
            val q = Uri.encode("$artist $title".trim())
            val req = Request.Builder().url("https://lrclib.net/api/search?q=$q").header("User-Agent", "Mixly/1.0 (https://github.com/mixly)").build()
            http.newCall(req).execute().use { r ->
                if (!r.isSuccessful) return null
                val arr = JSONArray(r.body?.string().orEmpty())
                var best: LyricResult? = null
                for (i in 0 until arr.length()) {
                    val o = arr.optJSONObject(i) ?: continue
                    val res = pick(o) ?: continue
                    if (res.synced) return res
                    if (best == null) best = res
                }
                return best
            }
        } catch (_: Exception) { }
        return null
    }

    private fun lyricsFromKuGou(title: String, artist: String, durationSec: Int): LyricResult? {
        try {
            val keyword = Uri.encode(listOf(title, artist).filter { it.isNotBlank() }.joinToString(" - "))
            val searchUrl = "http://lyrics.kugou.com/search?ver=1&man=yes&client=pc&keyword=$keyword&duration=${durationSec * 1000}"
            val req = Request.Builder().url(searchUrl).header("User-Agent", WEB_UA).build()
            val body = http.newCall(req).execute().use { it.body?.string().orEmpty() }
            val candidates = JSONObject(body).optJSONArray("candidates") ?: return null
            if (candidates.length() == 0) return null
            // pick closest duration
            var pick: JSONObject? = null
            var bestDiff = Int.MAX_VALUE
            for (i in 0 until minOf(candidates.length(), 8)) {
                val c = candidates.optJSONObject(i) ?: continue
                val dur = c.optInt("duration", 0) / 1000
                val diff = if (durationSec > 0 && dur > 0) kotlin.math.abs(dur - durationSec) else 999
                if (pick == null || diff < bestDiff) { pick = c; bestDiff = diff }
                if (diff <= 4) break
            }
            val chosen = pick ?: candidates.optJSONObject(0) ?: return null
            val id = chosen.optLong("id").takeIf { it > 0 }?.toString() ?: return null
            val accesskey = chosen.optString("accesskey").orEmpty().ifBlank { return null }
            val dlUrl = "http://lyrics.kugou.com/download?ver=1&client=pc&id=$id&accesskey=${Uri.encode(accesskey)}&fmt=lrc&charset=utf8"
            val dlReq = Request.Builder().url(dlUrl).header("User-Agent", WEB_UA).build()
            val dlBody = http.newCall(dlReq).execute().use { it.body?.string().orEmpty() }
            val content = JSONObject(dlBody).optString("content").orEmpty()
            if (content.isBlank()) return null
            val decoded = String(android.util.Base64.decode(content, android.util.Base64.DEFAULT), Charsets.UTF_8)
            val lines = parseLrc(decoded)
            if (lines.isNotEmpty()) return LyricResult(lines, true, "KuGou")
        } catch (_: Exception) { }
        return null
    }

    private fun lyricsFromGenius(title: String, artist: String): LyricResult? {
        fun norm(s: String) = s.lowercase().replace(Regex("""\([^)]*\)|\[[^\]]*]"""), " ")
            .replace(Regex("""[^a-z0-9\s]"""), " ").replace(Regex("""\s+"""), " ").trim()
        try {
            val q = Uri.encode("$artist $title".trim())
            val req = Request.Builder().url("https://genius.com/api/search/multi?q=$q")
                .header("User-Agent", WEB_UA).header("Accept", "application/json").build()
            val body = http.newCall(req).execute().use { it.body?.string().orEmpty() }
            val sections = JSONObject(body).optJSONObject("response")?.optJSONArray("sections") ?: return null
            val wantTitle = norm(title)
            val wantArtist = norm(artist)
            var url: String? = null
            for (i in 0 until sections.length()) {
                val sec = sections.optJSONObject(i) ?: continue
                val hits = sec.optJSONArray("hits") ?: continue
                for (j in 0 until hits.length()) {
                    val res = hits.optJSONObject(j)?.optJSONObject("result") ?: continue
                    val rTitle = norm(res.optString("title"))
                    val rArtist = norm(res.optJSONObject("primary_artist")?.optString("name").orEmpty())
                    val titleOk = rTitle.isNotBlank() && (rTitle == wantTitle || wantTitle.contains(rTitle) || rTitle.contains(wantTitle))
                    val artistOk = wantArtist.isBlank() || rArtist.contains(wantArtist.split(" ").firstOrNull().orEmpty()) || wantArtist.contains(rArtist.split(" ").firstOrNull().orEmpty())
                    if (titleOk && artistOk) { url = res.optString("url").ifBlank { null }; if (url != null) break }
                }
                if (url != null) break
            }
            if (url == null) return null
            val pageReq = Request.Builder().url(url).header("User-Agent", WEB_UA).build()
            val html = http.newCall(pageReq).execute().use { it.body?.string().orEmpty() }
            if (html.isBlank()) return null
            val blocks = Regex("""<div[^>]*data-lyrics-container="true"[^>]*>(.*?)</div>""", RegexOption.DOT_MATCHES_ALL)
                .findAll(html).map { it.groupValues[1] }.joinToString("\n")
            if (blocks.isBlank()) return null
            val text = blocks
                .replace(Regex("""<br\s*/?>"""), "\n")
                .replace(Regex("""<[^>]+>"""), "")
                .replace("&amp;", "&").replace("&quot;", "\"").replace("&#x27;", "'").replace("&lt;", "<").replace("&gt;", ">").replace("&nbsp;", " ")
                .lines()
                .map { it.trim() }
                .filter { it.isNotBlank() }
                .filterNot { it.startsWith("[") && it.endsWith("]") && it.length < 80 } // section headers kept? actually nice to keep; comment says keep
            // keep section headers but clean junk
            val cleaned = blocks
                .replace(Regex("""<br\s*/?>"""), "\n")
                .replace(Regex("""<[^>]+>"""), "")
                .replace("&amp;", "&").replace("&quot;", "\"").replace("&#x27;", "'").replace("&lt;", "<").replace("&gt;", ">").replace("&nbsp;", " ").replace("&#39;", "'")
                .lines().map { it.trim() }.filter { it.isNotEmpty() }
                .filterNot { it.matches(Regex("""^\d*Contributor.*""")) || it.contains("Read More") || it.startsWith("You might also like") }
            if (cleaned.isEmpty()) return null
            return LyricResult(cleaned.map { LyricLine(0, it) }, false, "Genius")
        } catch (_: Exception) { }
        return null
    }

    private fun ytText(node: Any?): String = when (node) {
        is JSONObject -> {
            val runs = node.optJSONArray("runs")
            if (runs != null) (0 until runs.length()).joinToString("") { runs.optJSONObject(it)?.optString("text").orEmpty() }
            else node.optString("text", node.optString("simpleText", ""))
        }
        is JSONArray -> (0 until node.length()).joinToString("") { ytText(node.opt(it)) }
        else -> ""
    }

    private fun browseMobile(browseId: String, params: String?): JSONObject {
        val ctx = JSONObject().put("client", JSONObject()
            .put("clientName", "ANDROID_MUSIC")
            .put("clientVersion", "7.21.50")
            .put("androidSdkVersion", 31)
            .put("hl", "id").put("gl", "ID")
            .put("visitorData", visitor() ?: ""))
        val body = JSONObject().put("context", ctx).put("browseId", browseId)
        if (!params.isNullOrBlank()) body.put("params", params)
        val req = Request.Builder().url("https://music.youtube.com/youtubei/v1/browse?prettyPrint=false")
            .post(body.toString().toRequestBody(JSON))
            .header("User-Agent", "com.google.android.apps.youtube.music/7.21.50 (Linux; U; Android 12) gzip")
            .header("X-YouTube-Client-Name", "21")
            .header("X-YouTube-Client-Version", "7.21.50")
            .header("Origin", "https://music.youtube.com")
            .build()
        http.newCall(req).execute().use { r ->
            val text = r.body?.string().orEmpty()
            if (!r.isSuccessful) throw IllegalStateException("YouTube HTTP ${r.code}")
            return JSONObject(text)
        }
    }

    private fun lyricsFromYouTubeMusic(videoId: String): LyricResult? {
        if (!Regex("""[A-Za-z0-9_-]{11}""").matches(videoId)) return null
        try {
            val next = web("next", JSONObject().put("videoId", videoId).put("enablePersistentPlaylistPanel", false).put("isAudioOnly", true))
            val tabs = ArrayList<JSONObject>()
            collect(next, "tabRenderer", tabs)
            var browseId: String? = null
            var params: String? = null
            // Prefer tab explicitly named Lyrics, else fallback to second tab's browseEndpoint.
            for (tab in tabs) {
                val label = ytText(tab.opt("title")).ifBlank { ytText(tab.opt("tabTitle")) }
                val ep = get(tab, "endpoint.browseEndpoint") as? JSONObject
                    ?: get(tab, "tabEndpoint.browseEndpoint") as? JSONObject
                    ?: get(tab, "content.musicQueueRenderer.content.playlistPanelRenderer.header.musicQueueHeaderRenderer") // not right
                val endpoint = tab.optJSONObject("endpoint")?.optJSONObject("browseEndpoint")
                    ?: tab.optJSONObject("tabRenderer")?.optJSONObject("endpoint")?.optJSONObject("browseEndpoint")
            }
            // Robust scan for browseEndpoint with lyrics-looking tab title or MPLYT id
            fun scanForLyricsEndpoint(node: Any?): Pair<String, String?>? {
                when (node) {
                    is JSONObject -> {
                        val titleText = ytText(node.opt("title")).lowercase()
                        val ep = (node.optJSONObject("endpoint") ?: node.optJSONObject("navigationEndpoint"))?.optJSONObject("browseEndpoint")
                        if (ep != null) {
                            val bid = ep.optString("browseId")
                            if (bid.startsWith("MPLYt") || titleText == "lyrics" || titleText == "lirik") {
                                return bid to ep.optString("params").ifBlank { null }
                            }
                        }
                        for (k in node.keys()) { scanForLyricsEndpoint(node.opt(k))?.let { return it } }
                    }
                    is JSONArray -> { for (i in 0 until node.length()) scanForLyricsEndpoint(node.opt(i))?.let { return it } }
                }
                return null
            }
            // also check tabRenderer list specifically
            var endpointPair: Pair<String, String?>? = null
            for (tab in tabs) {
                val titleText = ytText(tab.opt("title")).lowercase()
                val ep = tab.optJSONObject("endpoint")?.optJSONObject("browseEndpoint")
                if (ep != null) {
                    val bid = ep.optString("browseId")
                    if (bid.startsWith("MPLYt") || titleText.contains("lyric") || titleText.contains("lirik")) {
                        endpointPair = bid to ep.optString("params").ifBlank { null }; break
                    }
                }
            }
            if (endpointPair == null) {
                // fallback: second tabRenderer with browse endpoint
                val eps = tabs.mapNotNull { it.optJSONObject("endpoint")?.optJSONObject("browseEndpoint") }
                val ep = eps.getOrNull(1) ?: eps.firstOrNull { it.optString("browseId").startsWith("MPLYt") }
                if (ep != null) endpointPair = ep.optString("browseId") to ep.optString("params").ifBlank { null }
            }
            if (endpointPair == null) endpointPair = scanForLyricsEndpoint(next)
            val (bid, bparams) = endpointPair ?: return null
            if (bid.isBlank()) return null

            val page = try { browseMobile(bid, bparams) } catch (_: Exception) { web("browse", JSONObject().put("browseId", bid).apply { if (!bparams.isNullOrBlank()) put("params", bparams) }) }

            // timed lyrics (mobile): timedLyricsData array
            fun findTimed(node: Any?): JSONArray? {
                when (node) {
                    is JSONObject -> {
                        val arr = node.optJSONArray("timedLyricsData")
                        if (arr != null) return arr
                        for (k in node.keys()) { findTimed(node.opt(k))?.let { return it } }
                    }
                    is JSONArray -> for (i in 0 until node.length()) { findTimed(node.opt(i))?.let { return it } }
                }
                return null
            }
            val timed = findTimed(page)
            if (timed != null && timed.length() > 0) {
                val lines = ArrayList<LyricLine>()
                for (i in 0 until timed.length()) {
                    val o = timed.optJSONObject(i) ?: continue
                    val text = o.optString("lyricLine").trim()
                    if (text.isEmpty()) continue
                    val cue = o.optJSONObject("cueRange") ?: continue
                    val start = cue.optString("startTimeMilliseconds").toLongOrNull() ?: continue
                    val end = cue.optString("endTimeMilliseconds").toLongOrNull()
                    lines.add(LyricLine(start, text))
                    // end currently unused but parsed for future word-sync
                }
                if (lines.isNotEmpty()) return LyricResult(lines.sortedBy { it.t }, true, "YouTube Music")
            }

            // plain lyrics (description shelf / runs)
            val shelves = ArrayList<JSONObject>()
            collect(page, "musicDescriptionShelfRenderer", shelves)
            val shelf = shelves.firstOrNull()
            if (shelf != null) {
                val desc = shelf.optJSONObject("description")
                val text = ytText(desc).trim()
                if (text.isNotBlank()) {
                    val lines = text.lines().map { it.trim() }.filter { it.isNotEmpty() }.map { LyricLine(0, it) }
                    if (lines.isNotEmpty()) return LyricResult(lines, false, "YouTube Music")
                }
            }
        } catch (_: Exception) { }
        return null
    }

    private fun fetchLyrics(title: String, artist: String, durationSec: Int, videoId: String?): JSONObject {
        val errors = ArrayList<String>()
        fun trySource(name: String, block: () -> LyricResult?): LyricResult? = try { block() } catch (e: Exception) { errors.add("$name: ${e.message ?: "error"}"); null }

        val candidates = ArrayList<LyricResult>()
        // Priority similar to v1 spirit: YT Music (exact video) -> LRCLIB -> KuGou -> Genius
        if (!videoId.isNullOrBlank()) trySource("YouTube Music") { lyricsFromYouTubeMusic(videoId) }?.let { candidates.add(it) }
        trySource("LRCLIB") { lyricsFromLrcLib(title, artist, durationSec) }?.let { candidates.add(it) }
        // prefer synced candidate early
        val syncedNow = candidates.firstOrNull { it.synced }
        if (syncedNow != null) return lyricJson(syncedNow)
        trySource("KuGou") { lyricsFromKuGou(title, artist, durationSec) }?.let { candidates.add(it) }
        val synced2 = candidates.firstOrNull { it.synced }
        if (synced2 != null) return lyricJson(synced2)
        trySource("Genius") { lyricsFromGenius(title, artist) }?.let { candidates.add(it) }

        val best = candidates.firstOrNull { it.synced } ?: candidates.firstOrNull()
        if (best != null) return lyricJson(best)
        return JSONObject().put("found", false).put("error", errors.firstOrNull() ?: "Lirik tidak ditemukan")
    }

    private fun lyricJson(r: LyricResult): JSONObject {
        val arr = JSONArray()
        for (l in r.lines) arr.put(JSONObject().put("t", l.t).put("text", l.text))
        return JSONObject()
            .put("found", true)
            .put("synced", r.synced)
            .put("source", r.source)
            .put("lines", arr)
    }

    // ---------------------------------------------------------------- pintu masuk dari MainActivity

    private fun json(text: String): WebResourceResponse = WebResourceResponse(
        "application/json", "utf-8", 200, "OK",
        mapOf("Access-Control-Allow-Origin" to "*", "Cache-Control" to "no-store"),
        ByteArrayInputStream(text.toByteArray(Charsets.UTF_8)),
    )

    private fun fail(code: Int, msg: String): WebResourceResponse = WebResourceResponse(
        "application/json", "utf-8", code, "Error",
        mapOf("Access-Control-Allow-Origin" to "*", "Cache-Control" to "no-store"),
        ByteArrayInputStream(JSONObject().put("error", msg).toString().toByteArray(Charsets.UTF_8)),
    )

    /** Dipanggil di thread latar WebView. Boleh blokir. */
    fun handle(uri: Uri, rangeHeader: String?): WebResourceResponse {
        val path = uri.path.orEmpty()
        return try {
            when {
                path == "/yt/import" -> json(importList(uri.getQueryParameter("url").orEmpty()).toString())
                path == "/yt/new" -> json(newReleases().toString())
                path == "/yt/tracks" -> json(tracks(uri.getQueryParameter("q").orEmpty()).toString())
                path == "/yt/entries" -> json(entries(uri.getQueryParameter("q").orEmpty(), uri.getQueryParameter("kind").orEmpty()).toString())
                path == "/yt/browse" -> json(browse(uri.getQueryParameter("kind").orEmpty(), uri.getQueryParameter("id").orEmpty()).toString())
                path == "/yt/lyrics" -> json(fetchLyrics(
                    uri.getQueryParameter("title").orEmpty(),
                    uri.getQueryParameter("artist").orEmpty(),
                    uri.getQueryParameter("duration")?.toIntOrNull() ?: 0,
                    uri.getQueryParameter("videoId"),
                ).toString())
                path.startsWith("/yt/stream/") -> stream(path.removePrefix("/yt/stream/"), rangeHeader)
                path.startsWith("/yt/info/") -> {
                    val id = path.removePrefix("/yt/info/")
                    require(Regex("[A-Za-z0-9_-]{11}").matches(id)) { "id lagu salah" }
                    json(JSONObject().put("label", streamInfo(id).label).toString())
                }
                else -> fail(404, "tidak ada")
            }
        } catch (e: Exception) {
            fail(502, e.message ?: e.javaClass.simpleName)
        }
    }
}
