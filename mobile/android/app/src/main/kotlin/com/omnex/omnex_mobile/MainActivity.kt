package com.omnex.omnex_mobile

import android.content.ContentResolver
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.media.ExifInterface
import android.net.Uri
import android.os.Build
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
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
    private var voice: PhoneVoiceBridge? = null

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        // Phone voice 9.5: phone commands and streamed replies (PhoneVoiceBridge.kt).
        voice = PhoneVoiceBridge(this, flutterEngine.dartExecutor.binaryMessenger)
        // Phone companion: camera pictures to JPEG when the phone is the PC's camera (PhoneCameraJpeg.kt).
        PhoneCameraJpeg(this, flutterEngine.dartExecutor.binaryMessenger)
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

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        voice?.onPermissionResult(requestCode, grantResults)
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
            // 5.12: only content:// from other apps; never file:// paths or this app's own providers
            // (they could point at Omnex's private files, such as the saved sign-in).
            if (uri.scheme != ContentResolver.SCHEME_CONTENT) return null
            if (uri.authority?.startsWith(packageName) != false) return null
            return try {
                val raw = contentResolver.openInputStream(uri)?.use { s ->
                    val data = s.readBytes()
                    if (data.size > 15 * 1024 * 1024) null else data
                } ?: return null
                val ext = when (type) { "image/png" -> "png"; "image/webp" -> "webp"; "image/gif" -> "gif"; else -> "jpg" }
                // 5.12: large photos are scaled down like the in-app picker, so they fit a chat message.
                val small = shrink(raw, type)
                val bytes = small ?: raw
                mapOf("kind" to "image", "bytes" to bytes, "name" to "shared.${if (small != null) "jpg" else ext}", "text" to intent.getStringExtra(Intent.EXTRA_TEXT))
            } catch (e: Exception) {
                null
            }
        }
        return null
    }

    /**
     * 5.12: scales a photo to at most [MAX_SIDE] pixels on its long side and re-encodes it as
     * JPEG (keeping its rotation). Returns null when it is already small, or is a GIF.
     */
    private fun shrink(data: ByteArray, type: String): ByteArray? {
        if (type == "image/gif") return null
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(data, 0, data.size, bounds)
        val w = bounds.outWidth
        val h = bounds.outHeight
        if (w <= 0 || h <= 0) return null
        if (maxOf(w, h) <= MAX_SIDE && data.size <= SMALL_BYTES) return null
        var sample = 1
        while (maxOf(w, h) / (sample * 2) >= MAX_SIDE) sample *= 2
        val decoded = BitmapFactory.decodeByteArray(data, 0, data.size, BitmapFactory.Options().apply { inSampleSize = sample }) ?: return null
        val scale = minOf(1f, MAX_SIDE.toFloat() / maxOf(decoded.width, decoded.height))
        val matrix = Matrix()
        matrix.postScale(scale, scale)
        val degrees = try {
            when (ExifInterface(ByteArrayInputStream(data)).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)) {
                ExifInterface.ORIENTATION_ROTATE_90 -> 90f
                ExifInterface.ORIENTATION_ROTATE_180 -> 180f
                ExifInterface.ORIENTATION_ROTATE_270 -> 270f
                else -> 0f
            }
        } catch (e: Exception) {
            0f
        }
        if (degrees != 0f) matrix.postRotate(degrees)
        val out = Bitmap.createBitmap(decoded, 0, 0, decoded.width, decoded.height, matrix, true)
        val buf = ByteArrayOutputStream()
        out.compress(Bitmap.CompressFormat.JPEG, 85, buf)
        if (out !== decoded) out.recycle()
        decoded.recycle()
        return buf.toByteArray()
    }

    companion object {
        private const val MAX_SIDE = 2048
        private const val SMALL_BYTES = 1_500_000
    }
}
