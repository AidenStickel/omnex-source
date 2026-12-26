plugins {
    id("com.android.application")
    // The Flutter Gradle Plugin must be applied after the Android and Kotlin Gradle plugins.
    id("dev.flutter.flutter-gradle-plugin")
}

// Phone voice update: a side-by-side test build ("Omnex Test", id ...omnex_mobile.test) for trying new
// phone features without replacing the real app. Only when OMNEX_TEST=1 (or -PomnexTest=true); the real
// app's id, name, version and signing stay as they are.
val omnexTest = System.getenv("OMNEX_TEST") == "1" || (project.findProperty("omnexTest") as String?) == "true"
// The test build is signed with a key made only for it (never the release key).
val omnexTestKeystore = System.getenv("OMNEX_TEST_KEYSTORE")
// Phone voice 9.5: a lighter build without the phone AI's engine (build with OMNEX_LITE=1 and
// --dart-define=OMNEX_LITE=true, so the app hides the phone AI). About 10 MB smaller.
val omnexLite = System.getenv("OMNEX_LITE") == "1"

android {
    namespace = "com.omnex.omnex_mobile"
    // flutter_local_notifications needs SDK 37 (same as NestEgg).
    compileSdk = 37
    ndkVersion = flutter.ndkVersion

    compileOptions {
        isCoreLibraryDesugaringEnabled = true
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    defaultConfig {
        // TODO: Specify your own unique Application ID (https://developer.android.com/studio/build/application-id.html).
        applicationId = "com.omnex.omnex_mobile"
        // You can update the following values to match your application needs.
        // For more information, see: https://flutter.dev/to/review-gradle-config.
        // 5.9: the phone AI (flutter_gemma) needs Android 7+; the phone companion's hand model (mediapipe_vision's
        // native library) needs Android 9+.
        minSdk = maxOf(flutter.minSdkVersion, 28)
        targetSdk = flutter.targetSdkVersion
        // Uses the version code from pubspec.yaml. When using split APKs, 1000 * ABI_VERSION
        // is added automatically by Flutter. (https://developer.android.com/studio/build/configure-apk-splits#configure-APK-versions)
        // You can force using the value of versionCode by specifying the `-P force-version-code-ignoring-abi=true`
        // flag during build.
        versionCode = flutter.versionCode
        versionName = flutter.versionName
        manifestPlaceholders["appLabel"] = if (omnexTest) "Omnex Test" else "Omnex"
        if (omnexTest) applicationIdSuffix = ".test"
    }

    signingConfigs {
        if (omnexTest && omnexTestKeystore != null) {
            create("omnexTest") {
                storeFile = file(omnexTestKeystore)
                storePassword = System.getenv("OMNEX_TEST_KEYSTORE_PASSWORD") ?: "omnex-test"
                keyAlias = System.getenv("OMNEX_TEST_KEY_ALIAS") ?: "omnex-test"
                keyPassword = System.getenv("OMNEX_TEST_KEYSTORE_PASSWORD") ?: "omnex-test"
            }
        }
    }

    buildTypes {
        release {
            // TODO: Add your own signing config for the release build.
            // Signing with the debug keys for now, so `flutter run --release` works.
            signingConfig = if (omnexTest && omnexTestKeystore != null) signingConfigs.getByName("omnexTest") else signingConfigs.getByName("debug")
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro") // 5.9: phone AI
        }
    }
    // 5.9: the phone AI runs .task models on MediaPipe's LLM engine only. The AI package also brings
    // LiteRT-LM, embeddings, vision, image generation and search engines Omnex never loads (they add
    // ~200 MB); leave them out. They load only when used, so the app starts fine without them.
    packaging {
        jniLibs {
            useLegacyPackaging = true // compressed in the APK: a smaller download for phone updates
            excludes += listOf(
                "**/liblitertlm_jni.so",
                "**/libgemma_embedding_model_jni.so",
                "**/libgecko_embedding_model_jni.so",
                "**/libmediapipe_tasks_vision_jni.so",
                "**/libmediapipe_tasks_vision_image_generator_jni.so",
                "**/libimagegenerator_gpu.so",
                "**/libtext_chunker_jni.so",
                "**/libsqlite_vector_store_jni.so",
                // Phone voice 9.5: sherpa-onnx's C++ wrapper; Omnex loads only its C API.
                "**/libsherpa-onnx-cxx-api.so",
            )
            if (omnexLite) excludes += "**/libllm_inference_engine_jni.so"
        }
    }
}

kotlin {
    compilerOptions {
        jvmTarget = org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17
    }
}

flutter {
    source = "../.."
}

dependencies {
    // flutter_local_notifications needs Java 8+ APIs on older Android (as in NestEgg).
    coreLibraryDesugaring("com.android.tools:desugar_jdk_libs:2.1.4")
}
