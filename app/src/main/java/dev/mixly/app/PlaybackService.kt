package dev.mixly.app

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Bitmap
import android.graphics.drawable.Icon
import android.media.MediaMetadata
import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.os.Build
import android.os.Bundle
import android.os.IBinder
import android.os.SystemClock
import androidx.core.app.ServiceCompat

/**
 * Service foreground. Tugasnya: jaga proses tetap hidup, tampilkan notifikasi, dan pasang
 * MediaSession supaya lock screen / panel media sistem dapat sampul, progress bar (bisa digeser),
 * prev / play / next, plus tombol acak dan suka. Suara tetap keluar dari WebView.
 */
class PlaybackService : Service() {

    private var session: MediaSession? = null
    private var track: Track = Track.EMPTY
    private var cover: Bitmap? = null
    private var coverUrl = ""

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        instance = this
        val ch = NotificationChannel(CHANNEL, getString(R.string.channel_playback), NotificationManager.IMPORTANCE_LOW)
        getSystemService(NotificationManager::class.java).createNotificationChannel(ch)

        session = MediaSession(this, "Mixly").apply {
            setCallback(object : MediaSession.Callback() {
                override fun onPlay() { if (!track.playing) MainActivity.js("toggle()") }
                override fun onPause() { if (track.playing) MainActivity.js("toggle()") }
                override fun onSkipToNext() = MainActivity.js("step(1)")
                override fun onSkipToPrevious() = MainActivity.js("step(-1)")
                override fun onSeekTo(pos: Long) = MainActivity.js("mixlySeek(${pos.coerceAtLeast(0L)})")
                override fun onCustomAction(action: String, extras: Bundle?) {
                    when (action) {
                        ACT_SHUFFLE -> MainActivity.js("mixlyShuffle()")
                        ACT_LIKE -> MainActivity.js("mixlyLike()")
                    }
                }
            })
            isActive = true
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACT_PREV -> MainActivity.js("step(-1)")
            ACT_TOGGLE -> MainActivity.js("toggle()")
            ACT_NEXT -> MainActivity.js("step(1)")
            ACT_SHUFFLE -> MainActivity.js("mixlyShuffle()")
            ACT_LIKE -> MainActivity.js("mixlyLike()")
            else -> {
                track = pending
                try {
                    ServiceCompat.startForeground(
                        this, ID, build(),
                        if (Build.VERSION.SDK_INT >= 29) ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK else 0
                    )
                    syncSession()
                } catch (_: Exception) {
                    stopSelf()
                }
            }
        }
        return START_NOT_STICKY
    }

    override fun onDestroy() {
        if (instance === this) instance = null
        session?.apply { isActive = false; release() }
        session = null
        Island.hideNow()
        NowPlaying.clear(this)
        MixlyWidget.push(this, Track.EMPTY)
        super.onDestroy()
    }

    private fun applyTrack(t: Track) {
        track = t
        syncSession()
        getSystemService(NotificationManager::class.java).notify(ID, build())
    }

    /** Isi metadata (judul, artis, sampul, durasi) dan status putar (posisi, tombol) ke MediaSession. */
    private fun syncSession() {
        val s = session ?: return
        val t = track

        if (t.cover != coverUrl) {
            coverUrl = t.cover
            cover = null
            if (coverUrl.isNotEmpty()) {
                val asked = coverUrl
                CoverLoader.get(asked, 512) { bmp ->
                    if (bmp != null && asked == coverUrl && instance === this) {
                        cover = bmp
                        syncSession()
                        getSystemService(NotificationManager::class.java).notify(ID, build())
                    }
                }
            }
        }

        val md = MediaMetadata.Builder()
            .putString(MediaMetadata.METADATA_KEY_TITLE, t.title)
            .putString(MediaMetadata.METADATA_KEY_ARTIST, t.artist)
            .putLong(MediaMetadata.METADATA_KEY_DURATION, if (t.durMs > 0) t.durMs else -1L)
        cover?.let { md.putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, it) }
        s.setMetadata(md.build())

        val state = when {
            t.title.isEmpty() -> PlaybackState.STATE_NONE
            t.playing -> PlaybackState.STATE_PLAYING
            else -> PlaybackState.STATE_PAUSED
        }
        val actions = PlaybackState.ACTION_PLAY or PlaybackState.ACTION_PAUSE or PlaybackState.ACTION_PLAY_PAUSE or
            PlaybackState.ACTION_SKIP_TO_NEXT or PlaybackState.ACTION_SKIP_TO_PREVIOUS or PlaybackState.ACTION_SEEK_TO
        val ps = PlaybackState.Builder()
            .setActions(actions)
            .setState(state, t.posMs, if (t.playing) 1f else 0f, SystemClock.elapsedRealtime())
            .addCustomAction(
                PlaybackState.CustomAction.Builder(
                    ACT_SHUFFLE, getString(R.string.act_shuffle),
                    if (t.shuffle) R.drawable.ic_ms_shuffle_on else R.drawable.ic_ms_shuffle
                ).build()
            )
            .addCustomAction(
                PlaybackState.CustomAction.Builder(
                    ACT_LIKE, getString(R.string.act_like),
                    if (t.liked) R.drawable.ic_ms_heart_on else R.drawable.ic_ms_heart
                ).build()
            )
            .build()
        s.setPlaybackState(ps)
    }

    private fun action(icon: Int, label: Int, act: String): Notification.Action {
        val pi = PendingIntent.getService(
            this, act.hashCode(),
            Intent(this, PlaybackService::class.java).setAction(act),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
        return Notification.Action.Builder(Icon.createWithResource(this, icon), getString(label), pi).build()
    }

    private fun build(): Notification {
        val t = track
        val open = PendingIntent.getActivity(
            this, 0, Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
        val style = Notification.MediaStyle().setShowActionsInCompactView(0, 1, 2)
        session?.let { style.setMediaSession(it.sessionToken) }
        val b = Notification.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_notif)
            .setContentTitle(t.title.ifEmpty { getString(R.string.app_name) })
            .setContentText(t.artist)
            .setContentIntent(open)
            .setOnlyAlertOnce(true)
            .setOngoing(t.playing)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .addAction(action(android.R.drawable.ic_media_previous, R.string.act_prev, ACT_PREV))
            .addAction(
                action(
                    if (t.playing) android.R.drawable.ic_media_pause else android.R.drawable.ic_media_play,
                    R.string.act_toggle, ACT_TOGGLE
                )
            )
            .addAction(action(android.R.drawable.ic_media_next, R.string.act_next, ACT_NEXT))
            .addAction(action(if (t.shuffle) R.drawable.ic_ms_shuffle_on else R.drawable.ic_ms_shuffle, R.string.act_shuffle, ACT_SHUFFLE))
            .addAction(action(if (t.liked) R.drawable.ic_ms_heart_on else R.drawable.ic_ms_heart, R.string.act_like, ACT_LIKE))
            .setStyle(style)
        cover?.let { b.setLargeIcon(it) }
        return b.build()
    }

    companion object {
        private const val CHANNEL = "playback"
        private const val ID = 1
        private const val ACT_PREV = "dev.mixly.app.PREV"
        private const val ACT_TOGGLE = "dev.mixly.app.TOGGLE"
        private const val ACT_NEXT = "dev.mixly.app.NEXT"
        private const val ACT_SHUFFLE = "dev.mixly.app.SHUFFLE"
        private const val ACT_LIKE = "dev.mixly.app.LIKE"

        @Volatile private var instance: PlaybackService? = null

        /** Lagu untuk service yang baru dinyalakan. */
        @Volatile private var pending: Track = Track.EMPTY

        /** Dari JS (versi lengkap): notifikasi + MediaSession + Dynamic Island + widget. */
        fun update(ctx: Context, t: Track) {
            val prev = NowPlaying.cur
            NowPlaying.set(ctx, t)
            val changed = prev.title != t.title || prev.artist != t.artist || prev.playing != t.playing
            Island.onTrack(ctx, t, changed)
            MixlyWidget.push(ctx, t)
            show(ctx, t)
        }

        /** Dari JS (versi lama, tanpa sampul). */
        fun update(ctx: Context, title: String, artist: String, playing: Boolean) {
            show(ctx, Track(title, artist, playing, "", 0L, 0L, System.currentTimeMillis()))
        }

        /** Kalau service sudah jalan, cukup ganti isi (aman dari latar belakang). */
        private fun show(ctx: Context, t: Track) {
            val running = instance
            if (running != null) {
                running.applyTrack(t)
                return
            }
            pending = t
            try {
                ctx.startForegroundService(Intent(ctx, PlaybackService::class.java))
            } catch (_: Exception) { /* app di latar belakang, lewati */ }
        }
    }
}
