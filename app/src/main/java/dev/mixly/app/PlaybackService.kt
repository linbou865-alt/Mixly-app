package dev.mixly.app

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.drawable.Icon
import android.os.Build
import android.os.IBinder
import androidx.core.app.ServiceCompat

/**
 * Service foreground tipis. Tugasnya: jaga proses tetap hidup dan tampilkan notifikasi
 * dengan tombol prev / play / next. Suara tetap keluar dari WebView.
 */
class PlaybackService : Service() {

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        instance = this
        val ch = NotificationChannel(CHANNEL, getString(R.string.channel_playback), NotificationManager.IMPORTANCE_LOW)
        getSystemService(NotificationManager::class.java).createNotificationChannel(ch)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACT_PREV -> MainActivity.js("step(-1)")
            ACT_TOGGLE -> MainActivity.js("toggle()")
            ACT_NEXT -> MainActivity.js("step(1)")
            else -> {
                title = intent?.getStringExtra("title").orEmpty()
                artist = intent?.getStringExtra("artist").orEmpty()
                playing = intent?.getBooleanExtra("playing", false) ?: false
                try {
                    ServiceCompat.startForeground(
                        this, ID, build(),
                        if (Build.VERSION.SDK_INT >= 29) ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK else 0
                    )
                } catch (_: Exception) {
                    stopSelf()
                }
            }
        }
        return START_NOT_STICKY
    }

    override fun onDestroy() {
        if (instance === this) instance = null
        Island.hideNow()
        NowPlaying.clear(this)
        MixlyWidget.push(this, Track.EMPTY)
        super.onDestroy()
    }

    private fun refresh() {
        getSystemService(NotificationManager::class.java).notify(ID, build())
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
        val open = PendingIntent.getActivity(
            this, 0, Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
        return Notification.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_notif)
            .setContentTitle(title.ifEmpty { getString(R.string.app_name) })
            .setContentText(artist)
            .setContentIntent(open)
            .setOnlyAlertOnce(true)
            .setOngoing(playing)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .addAction(action(android.R.drawable.ic_media_previous, R.string.act_prev, ACT_PREV))
            .addAction(
                action(
                    if (playing) android.R.drawable.ic_media_pause else android.R.drawable.ic_media_play,
                    R.string.act_toggle, ACT_TOGGLE
                )
            )
            .addAction(action(android.R.drawable.ic_media_next, R.string.act_next, ACT_NEXT))
            .setStyle(Notification.MediaStyle().setShowActionsInCompactView(0, 1, 2))
            .build()
    }

    private var title = ""
    private var artist = ""
    private var playing = false

    companion object {
        private const val CHANNEL = "playback"
        private const val ID = 1
        private const val ACT_PREV = "dev.mixly.app.PREV"
        private const val ACT_TOGGLE = "dev.mixly.app.TOGGLE"
        private const val ACT_NEXT = "dev.mixly.app.NEXT"

        @Volatile private var instance: PlaybackService? = null

        /** Dari JS (versi lengkap): notifikasi + Dynamic Island + widget. */
        fun update(ctx: Context, t: Track) {
            val prev = NowPlaying.cur
            NowPlaying.set(ctx, t)
            val changed = prev.title != t.title || prev.artist != t.artist || prev.playing != t.playing
            Island.onTrack(ctx, t, changed)
            MixlyWidget.push(ctx, t)
            update(ctx, t.title, t.artist, t.playing)
        }

        /** Dari JS. Kalau service sudah jalan, cukup ganti notifikasi (aman dari latar belakang). */
        fun update(ctx: Context, title: String, artist: String, playing: Boolean) {
            instance?.let {
                it.title = title; it.artist = artist; it.playing = playing
                it.refresh()
                return
            }
            val i = Intent(ctx, PlaybackService::class.java)
                .putExtra("title", title).putExtra("artist", artist).putExtra("playing", playing)
            try {
                ctx.startForegroundService(i)
            } catch (_: Exception) { /* app di latar belakang, lewati */ }
        }
    }
}
