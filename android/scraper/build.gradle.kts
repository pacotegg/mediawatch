plugins {
  id("com.android.application")
  id("org.jetbrains.kotlin.android")
}

// MWScraper: el Scraper de la web dentro de una app, con conexión casa/fuera, avisos y actualizador propios.
android {
  namespace = "casa.mwscraper"
  compileSdk = 35

  defaultConfig {
    applicationId = "casa.mwscraper"
    minSdk = 26
    targetSdk = 35
    // Cada APK entregado sube los dos y lleva su sección en CHANGELOG-MWSCRAPER.md.
    versionCode = 2
    versionName = "1.1"
  }

  buildFeatures { buildConfig = true }

  buildTypes {
    release {
      isMinifyEnabled = true
      isShrinkResources = true
      proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
      // La misma clave que Media Watch, estable en este equipo: sin ella una versión nueva no se instala encima.
      signingConfig = signingConfigs.getByName("debug")
    }
  }

  compileOptions {
    sourceCompatibility = JavaVersion.VERSION_17
    targetCompatibility = JavaVersion.VERSION_17
  }
  kotlinOptions { jvmTarget = "17" }
}

dependencies {
  implementation("androidx.core:core-ktx:1.15.0")
  implementation("androidx.activity:activity-ktx:1.9.3")
  testImplementation("junit:junit:4.13.2")
}
