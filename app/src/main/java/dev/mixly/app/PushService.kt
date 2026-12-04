package dev.mixly.app

import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage

/** Terima push dari server Wispbyte saat APK baru dipublish. */
class PushService : FirebaseMessagingService() {
    override fun onMessageReceived(msg: RemoteMessage) {
        val d = msg.data
        val code = d["versionCode"]?.toLongOrNull() ?: return
        if (code <= Updater.currentCode(applicationContext)) return
        UpdateJob.show(applicationContext, code, d["versionName"].orEmpty(), d["notes"].orEmpty())
    }
}
