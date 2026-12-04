package dev.mixly.app

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.widget.RemoteViews

/** Widget layar utama: sampul, judul, artis, dan tombol sebelumnya / putar / berikutnya. */
class MixlyWidget : AppWidgetProvider() {

    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        val t = NowPlaying.read(context)
        for (id in ids) manager.updateAppWidget(id, views(context, t, null))
        fetchCover(context, t)
    }

    override fun onReceive(context: Context, intent: Intent) {
        when (intent.action) {
            ACT_PREV -> MainActivity.js("step(-1)")
            ACT_TOGGLE -> MainActivity.js("toggle()")
            ACT_NEXT -> MainActivity.js("step(1)")
            else -> super.onReceive(context, intent)
        }
    }

    companion object {
        const val ACT_PREV = "dev.mixly.app.W_PREV"
        const val ACT_TOGGLE = "dev.mixly.app.W_TOGGLE"
        const val ACT_NEXT = "dev.mixly.app.W_NEXT"

        private fun ids(ctx: Context): IntArray =
            AppWidgetManager.getInstance(ctx).getAppWidgetIds(ComponentName(ctx, MixlyWidget::class.java))

        /** Dipanggil saat lagu atau status putar berubah. */
        fun push(ctx: Context, t: Track) {
            val all = ids(ctx)
            if (all.isEmpty()) return
            val mgr = AppWidgetManager.getInstance(ctx)
            for (id in all) mgr.updateAppWidget(id, views(ctx, t, null))
            fetchCover(ctx, t)
        }

        private fun fetchCover(ctx: Context, t: Track) {
            if (t.cover.isEmpty()) return
            val app = ctx.applicationContext
            CoverLoader.get(t.cover, 192) { b ->
                if (b != null && NowPlaying.read(app).cover == t.cover) {
                    val rb = CoverLoader.rounded(b, 28f)
                    val mgr = AppWidgetManager.getInstance(app)
                    val now = NowPlaying.read(app)
                    for (id in ids(app)) mgr.updateAppWidget(id, views(app, now, rb))
                }
            }
        }

        private fun click(ctx: Context, act: String): PendingIntent =
            PendingIntent.getBroadcast(
                ctx, act.hashCode(),
                Intent(ctx, MixlyWidget::class.java).setAction(act),
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
            )

        private fun views(ctx: Context, t: Track, cover: Bitmap?): RemoteViews {
            val v = RemoteViews(ctx.packageName, R.layout.widget_player)
            val idle = t.title.isEmpty()
            v.setTextViewText(R.id.w_title, if (idle) ctx.getString(R.string.app_name) else t.title)
            v.setTextViewText(R.id.w_artist, if (idle) ctx.getString(R.string.widget_idle) else t.artist)
            if (cover != null) v.setImageViewBitmap(R.id.w_cover, cover)
            else v.setImageViewResource(R.id.w_cover, R.drawable.widget_cover_ph)
            v.setImageViewResource(
                R.id.w_play,
                if (t.playing) android.R.drawable.ic_media_pause else android.R.drawable.ic_media_play
            )
            v.setOnClickPendingIntent(R.id.w_prev, click(ctx, ACT_PREV))
            v.setOnClickPendingIntent(R.id.w_play, click(ctx, ACT_TOGGLE))
            v.setOnClickPendingIntent(R.id.w_next, click(ctx, ACT_NEXT))
            val open = PendingIntent.getActivity(
                ctx, 0,
                Intent(ctx, MainActivity::class.java)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP),
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
            )
            v.setOnClickPendingIntent(R.id.w_root, open)
            return v
        }
    }
}
