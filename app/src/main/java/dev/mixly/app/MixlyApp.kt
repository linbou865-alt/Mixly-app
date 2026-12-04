package dev.mixly.app

import android.app.Application

/** Inisialisasi Firebase di tiap proses, supaya push bisa diterima saat app tertutup. */
class MixlyApp : Application() {
    override fun onCreate() {
        super.onCreate()
        Push.init(this)
    }
}
