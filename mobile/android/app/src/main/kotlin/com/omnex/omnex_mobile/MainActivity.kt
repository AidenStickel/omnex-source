package com.omnex.omnex_mobile

import android.content.Intent
import android.net.Uri
import android.os.Build
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

/**
 * 5.8.4 (N128): Share to Omnex. Text, links and pictures shared from any app
 * arrive here; lib/share_intake.dart asks for them over the "omnex/share"
 * channel (on start and when the app is already open) and offers to save them
 * as a note or ask the AI. Pictures are read into bytes here (max 15 MB).
 */
class MainActivity : FlutterActivity() {
    private var pending: Map<String, Any?>? = null
    private var channel: MethodChannel? = null

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        channel = MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "omnex/share").also {
            it.setMethodCallHandler { call, result ->
                when (call.method) {
                    "take" -> {
                        result.success(pending)
                        pending = null
                    }
                    else -> result.notImplemented()
                }
            }
        }
        pending = read(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        val shared = read(intent) ?: return
        pending = shared
        channel?.invokeMethod("shared", null)
    }

    private fun read(intent: Intent?): Map<String, Any?>? {
        if (intent?.action != Intent.ACTION_SEND) return null
        val type = intent.type ?: return null
        if (type.startsWith("text/")) {
            val text = intent.getStringExtra(Intent.EXTRA_TEXT) ?: return null
            val subject = intent.getStringExtra(Intent.EXTRA_SUBJECT)
            return mapOf("kind" to "text", "text" to text, "subject" to subject)
        }
        if (type.startsWith("image/")) {
            val uri: Uri? = if (Build.VERSION.SDK_INT >= 33) {
                intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
            } else {
                @Suppress("DEPRECATION")
                intent.getParcelableExtra(Intent.EXTRA_STREAM)
            }
            if (uri == null) return null
            return try {
                val bytes = contentResolver.openInputStream(uri)?.use { s ->
                    val data = s.readBytes()
                    if (data.size > 15 * 1024 * 1024) null else data
                } ?: return null
                val ext = when (type) { "image/png" -> "png"; "image/webp" -> "webp"; "image/gif" -> "gif"; else -> "jpg" }
                mapOf("kind" to "image", "bytes" to bytes, "name" to "shared.$ext", "text" to intent.getStringExtra(Intent.EXTRA_TEXT))
            } catch (e: Exception) {
                null
            }
        }
        return null
    }
}
