package dev.mixly.app

import android.content.Context
import com.google.firebase.FirebaseApp
import com.google.firebase.FirebaseOptions
import com.google.firebase.messaging.FirebaseMessaging

/** Daftar ke topic "update" di FCM. Mati sendiri kalau firebase.properties tidak diisi. */
object Push {
    const val TOPIC = "update"

    fun init(ctx: Context) {
        if (BuildConfig.FB_PROJECT_ID.isBlank() || BuildConfig.FB_APP_ID.isBlank() || BuildConfig.FB_API_KEY.isBlank()) return
        try {
            if (FirebaseApp.getApps(ctx).isEmpty()) {
                FirebaseApp.initializeApp(
                    ctx,
                    FirebaseOptions.Builder()
                        .setProjectId(BuildConfig.FB_PROJECT_ID)
                        .setApplicationId(BuildConfig.FB_APP_ID)
                        .setApiKey(BuildConfig.FB_API_KEY)
                        .setGcmSenderId(BuildConfig.FB_SENDER_ID)
                        .build()
                )
            }
            FirebaseMessaging.getInstance().subscribeToTopic(TOPIC)
        } catch (_: Exception) {
            // Tanpa Google Play Services atau config salah: lewati, polling 6 jam tetap jalan.
        }
    }
}
