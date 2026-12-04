import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// Konfigurasi Firebase (push update dari server). File app/firebase.properties, lihat firebase.properties.example.
// Kalau file tidak ada, push mati dan app tetap cek update tiap ~6 jam.
val fb = Properties().apply {
    val f = file("firebase.properties")
    if (f.exists()) f.inputStream().use { load(it) }
}
fun fbv(k: String) = (fb.getProperty(k) ?: System.getenv("FIREBASE_" + k.uppercase()) ?: "").trim()

android {
    namespace = "dev.mixly.app"
    compileSdk = 35

    defaultConfig {
        applicationId = "dev.mixly.app"
        minSdk = 26
        targetSdk = 35
        versionCode = (System.getenv("VERSION_CODE") ?: "1").toInt()
        versionName = System.getenv("VERSION_NAME") ?: "1.0.0"
        buildConfigField("String", "FB_PROJECT_ID", "\"${fbv("project_id")}\"")
        buildConfigField("String", "FB_APP_ID", "\"${fbv("app_id")}\"")
        buildConfigField("String", "FB_API_KEY", "\"${fbv("api_key")}\"")
        buildConfigField("String", "FB_SENDER_ID", "\"${fbv("sender_id")}\"")
    }

    buildFeatures { buildConfig = true }

    // Kalau secret keystore ada, pakai itu. Kalau tidak, pakai key tetap di repo
    // supaya APK tetap bisa dipasang.
    signingConfigs {
        create("release") {
            val ks = System.getenv("KEYSTORE_FILE")
            if (ks != null && file(ks).exists()) {
                storeFile = file(ks)
                storePassword = System.getenv("KEYSTORE_PASSWORD")
                keyAlias = System.getenv("KEY_ALIAS")
                keyPassword = System.getenv("KEY_PASSWORD")
            } else {
                // Key tetap di repo (app/mixly-debug.keystore). Semua build tanda tangannya sama,
                // jadi update APK bisa menimpa versi lama. Bukan untuk Play Store.
                storeFile = file("mixly-debug.keystore")
                storePassword = "android"
                keyAlias = "mixly"
                keyPassword = "android"
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            signingConfig = signingConfigs.getByName("release")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }

    // .so Rust dari "cargo ndk" masuk ke sini.
    sourceSets["main"].jniLibs.srcDir("src/main/jniLibs")

    packaging {
        resources.excludes += "/META-INF/{AL2.0,LGPL2.1}"
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.webkit:webkit:1.12.1")
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation("com.google.firebase:firebase-messaging:24.1.0")
}
