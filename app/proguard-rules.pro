# JNI: nama kelas dan method harus tetap, kalau tidak Rust tidak ketemu.
-keep class dev.mixly.app.Native { *; }
# Dipanggil dari JavaScript.
-keepclassmembers class dev.mixly.app.MainActivity$Bridge {
    @android.webkit.JavascriptInterface <methods>;
}
# OkHttp (YouTube Music).
-dontwarn okhttp3.**
-dontwarn okio.**
-dontwarn org.conscrypt.**
-dontwarn org.bouncycastle.**
-dontwarn org.openjsse.**
