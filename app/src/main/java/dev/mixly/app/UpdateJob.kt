package dev.mixly.app

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.core.app.NotificationCompat

/**
 * Cek update di latar belakang tiap ~6 jam (butuh internet). Kalau ada versi baru,
 * tampilkan notifikasi sekali per versi. Ketuk notifikasi: buka mixly.wisp.uno, unduhan APK langsung mulai.
 */
class UpdateJob : JobService() {

    override fun onStartJob(params: JobParameters): Boolean {
        val app = applicationContext
        Thread {
            try {
                val info = Updater.fetchInfo()
                if (info.code > Updater.currentCode(app)) notify(app, info) else clear(app)
                jobFinished(params, false)
            } catch (_: Exception) {
                jobFinished(params, true) // coba lagi nanti
            }
        }.start()
        return true
    }

    override fun onStopJob(params: JobParameters) = true

    companion object {
        private const val JOB_ID = 4201
        private const val NOTIF_ID = 4202
        private const val CHANNEL = "update"
        private const val PREFS = "mixly_update"
        private const val KEY_NOTIFIED = "notified_code"

        fun schedule(ctx: Context) {
            val js = ctx.getSystemService(JobScheduler::class.java)
            if (js.getPendingJob(JOB_ID) != null) return
            js.schedule(
                JobInfo.Builder(JOB_ID, ComponentName(ctx, UpdateJob::class.java))
                    .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                    .setPeriodic(6 * 60 * 60 * 1000L)
                    .setPersisted(true)
                    .build()
            )
        }

        /** Hapus notifikasi dan catatan, dipanggil saat app sudah versi terbaru. */
        fun clear(ctx: Context) {
            ctx.getSystemService(NotificationManager::class.java).cancel(NOTIF_ID)
        }

        private fun notify(ctx: Context, info: Updater.Info) = show(ctx, info.code, info.name, info.notes)

        /** Tampilkan notifikasi update, sekali per versi. Dipakai job dan push dari server. */
        fun show(ctx: Context, code: Long, name: String, notes: String) {
            val prefs = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            if (prefs.getLong(KEY_NOTIFIED, 0L) >= code) return // sudah diberi tahu untuk versi ini
            val nm = ctx.getSystemService(NotificationManager::class.java)
            if (!nm.areNotificationsEnabled()) return
            nm.createNotificationChannel(
                NotificationChannel(CHANNEL, ctx.getString(R.string.channel_update), NotificationManager.IMPORTANCE_DEFAULT)
            )
            val open = PendingIntent.getActivity(
                ctx, 0,
                Intent(Intent.ACTION_VIEW, Uri.parse(Updater.PAGE_URL)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
            )
            val title = "Update Mixly " + name.ifEmpty { "baru" } + " tersedia"
            val text = notes.ifEmpty { "Ketuk untuk mengunduh versi baru." }
            nm.notify(
                NOTIF_ID,
                NotificationCompat.Builder(ctx, CHANNEL)
                    .setSmallIcon(R.drawable.ic_notif)
                    .setContentTitle(title)
                    .setContentText(text)
                    .setStyle(NotificationCompat.BigTextStyle().bigText(text))
                    .setContentIntent(open)
                    .setAutoCancel(true)
                    .build()
            )
            prefs.edit().putLong(KEY_NOTIFIED, code).apply()
        }
    }
}
