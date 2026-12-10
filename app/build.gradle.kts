plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "it.sergio.carte"
    compileSdk = 34

    defaultConfig {
        applicationId = "it.sergio.carte"
        minSdk = 26
        targetSdk = 34
        versionCode = 9
        versionName = "1.4"
    }

    // La pagina dell'app è la stessa del sito: cartella web/ in cima al progetto
    sourceSets {
        getByName("main") { assets.srcDirs("../web") }
    }

    // Chiave fissa: così ogni APK nuovo si installa sopra il precedente senza perdere le carte
    signingConfigs {
        getByName("debug") {
            storeFile = file("debug.keystore")
            storePassword = "android"
            keyAlias = "androiddebugkey"
            keyPassword = "android"
        }
    }

    buildTypes {
        release { isMinifyEnabled = false }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
}

dependencies {
    implementation("androidx.webkit:webkit:1.11.0")
    implementation("androidx.core:core:1.13.1")
    // Lettura dei codici a barre sul telefono, modello incluso nell'app: funziona offline
    implementation("com.google.mlkit:barcode-scanning:17.3.0")
    // Nome del negozio letto dalla foto della tessera, anche offline
    implementation("com.google.mlkit:text-recognition:16.0.1")
    // Scanner di documenti: foto della tessera ritagliata, raddrizzata e schiarita
    implementation("com.google.android.gms:play-services-mlkit-document-scanner:16.0.0-beta1")
    // Avviso quando arrivi in un negozio (recinti virtuali), anche ad app chiusa
    implementation("com.google.android.gms:play-services-location:21.3.0")
}
