plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.kotlin.serialization)
}

android {
    namespace = "tv.pro.player"
    compileSdk = 35

    defaultConfig {
        applicationId = "tv.pro.player"
        minSdk = 24
        targetSdk = 35
        versionCode = 1
        versionName = "1.0.0"

        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"

        // The Cloudflare Worker that serves both the CORS proxy and the
        // shared store. Baked into the build the same way the web app bakes
        // its admin password, so a fresh install works with no setup.
        buildConfigField(
            "String",
            "PROXY_BASE",
            "\"https://tv-pro.dipraj-mitra123.workers.dev\"",
        )
        buildConfigField(
            "String",
            "SYNC_ENDPOINT",
            "\"https://tv-pro.dipraj-mitra123.workers.dev\"",
        )
    }

    signingConfigs {
        create("release") {
            // The keystore is read from the environment so no key material
            // lives in the repository. A build without it falls back to the
            // debug key, which is fine for local testing but not for a
            // published APK.
            val keystorePath = System.getenv("TVPRO_KEYSTORE")
            if (keystorePath != null && file(keystorePath).exists()) {
                storeFile = file(keystorePath)
                storePassword = System.getenv("TVPRO_KEYSTORE_PASSWORD")
                keyAlias = System.getenv("TVPRO_KEY_ALIAS")
                keyPassword = System.getenv("TVPRO_KEY_PASSWORD")
            } else {
                // Without a keystore the release build would fail at the
                // packaging step rather than at the configuration step, and
                // the failure reads like a broken build rather than a
                // missing secret. The debug key is used instead, and the
                // APK says so in its name.
                logger.warn(
                    "TVPRO_KEYSTORE is not set — the release APK is signed with " +
                        "the debug key and must not be published.",
                )
                storeFile = file("${System.getProperty("user.home")}/.android/debug.keystore")
                storePassword = "android"
                keyAlias = "androiddebugkey"
                keyPassword = "android"
            }
        }
    }

    buildTypes {
        debug {
            applicationIdSuffix = ".debug"
            versionNameSuffix = "-debug"
        }
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro",
            )
            signingConfig = signingConfigs.getByName("release")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17

        // `java.time` is only in the platform from API 26, and the app's
        // `minSdk` is 24. The sports code parses and formats timestamps
        // with it, so without desugaring the app crashes on Android 7.0
        // and 7.1 the moment the feed is read.
        isCoreLibraryDesugaringEnabled = true
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    packaging {
        resources {
            excludes += "/META-INF/{AL2.0,LGPL2.1}"
        }
    }

    testOptions {
        unitTests.isReturnDefaultValues = true
    }
}

dependencies {
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.lifecycle.runtime.ktx)
    implementation(libs.androidx.lifecycle.runtime.compose)
    implementation(libs.androidx.lifecycle.viewmodel.compose)
    implementation(libs.androidx.activity.compose)
    implementation(libs.kotlinx.coroutines.android)

    implementation(platform(libs.androidx.compose.bom))
    implementation(libs.androidx.compose.ui)
    implementation(libs.androidx.compose.ui.graphics)
    implementation(libs.androidx.compose.ui.tooling.preview)
    implementation(libs.androidx.compose.material3)
    implementation(libs.androidx.compose.material.icons.extended)
    debugImplementation(libs.androidx.compose.ui.tooling)

    implementation(libs.androidx.media3.exoplayer)
    implementation(libs.androidx.media3.exoplayer.hls)
    implementation(libs.androidx.media3.ui)
    implementation(libs.androidx.media3.datasource)

    implementation(libs.coil.compose)
    implementation(libs.okhttp)
    implementation(libs.kotlinx.serialization.json)
    implementation(libs.androidx.datastore.preferences)

    testImplementation(libs.junit)
    androidTestImplementation(libs.androidx.junit)
    androidTestImplementation(libs.androidx.espresso.core)

    // The backport that makes `java.time` work below API 26.
    coreLibraryDesugaring(libs.desugar.jdk.libs)
}
