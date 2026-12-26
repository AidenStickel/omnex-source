package com.omnex.omnex_mobile

import android.app.Activity
import android.graphics.ImageFormat
import android.graphics.Rect
import android.graphics.YuvImage
import android.os.Handler
import android.os.Looper
import android.view.WindowManager
import io.flutter.plugin.common.BinaryMessenger
import io.flutter.plugin.common.MethodChannel
import java.io.ByteArrayOutputStream
import java.util.concurrent.Executors

/**
 * Phone as the PC's camera (lib/companion/webcam_screen.dart): turns a camera picture (NV21, as the camera plugin
 * streams it) into an upright JPEG with Android's own encoder, off the main thread. Channel "omnex/jpeg", method
 * "nv21" {bytes, width, height, rotation (0/90/180/270 clockwise), quality} → JPEG bytes; "keepScreenOn" {on}
 * keeps the screen awake while the phone is the PC's camera.
 */
class PhoneCameraJpeg(private val activity: Activity, messenger: BinaryMessenger) {
    private val worker = Executors.newSingleThreadExecutor()
    private val main = Handler(Looper.getMainLooper())

    init {
        MethodChannel(messenger, "omnex/jpeg").setMethodCallHandler { call, result ->
            if (call.method == "keepScreenOn") {
                if (call.argument<Boolean>("on") == true) {
                    activity.window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                } else {
                    activity.window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                }
                result.success(null)
                return@setMethodCallHandler
            }
            if (call.method != "nv21") {
                result.notImplemented()
                return@setMethodCallHandler
            }
            val bytes = call.argument<ByteArray>("bytes")
            val w = call.argument<Int>("width") ?: 0
            val h = call.argument<Int>("height") ?: 0
            val rotation = call.argument<Int>("rotation") ?: 0
            val quality = (call.argument<Int>("quality") ?: 70).coerceIn(30, 95)
            if (bytes == null || w <= 0 || h <= 0 || bytes.size < w * h * 3 / 2) {
                result.error("bad", "Not an NV21 picture", null)
                return@setMethodCallHandler
            }
            worker.execute {
                try {
                    val (data, ow, oh) = rotate(bytes, w, h, rotation)
                    val out = ByteArrayOutputStream(ow * oh / 4)
                    YuvImage(data, ImageFormat.NV21, ow, oh, null).compressToJpeg(Rect(0, 0, ow, oh), quality, out)
                    val jpeg = out.toByteArray()
                    main.post { result.success(jpeg) }
                } catch (e: Exception) {
                    main.post { result.error("jpeg", e.message, null) }
                }
            }
        }
    }

    /** Turns an NV21 picture clockwise by 90, 180 or 270 degrees. */
    private fun rotate(src: ByteArray, w: Int, h: Int, deg: Int): Triple<ByteArray, Int, Int> {
        val r = ((deg % 360) + 360) % 360
        if (r == 0) return Triple(src, w, h)
        val ow = if (r == 180) w else h
        val oh = if (r == 180) h else w
        val out = ByteArray(w * h * 3 / 2)
        // Luma.
        for (y in 0 until h) {
            for (x in 0 until w) {
                val (nx, ny) = when (r) {
                    90 -> Pair(h - 1 - y, x)
                    180 -> Pair(w - 1 - x, h - 1 - y)
                    else -> Pair(y, w - 1 - x)
                }
                out[ny * ow + nx] = src[y * w + x]
            }
        }
        // Chroma: V/U pairs at half resolution.
        val uv = w * h
        val cw = w / 2
        val ch = h / 2
        val ocw = ow / 2
        for (y in 0 until ch) {
            for (x in 0 until cw) {
                val (nx, ny) = when (r) {
                    90 -> Pair(ch - 1 - y, x)
                    180 -> Pair(cw - 1 - x, ch - 1 - y)
                    else -> Pair(y, cw - 1 - x)
                }
                val s = uv + y * w + x * 2
                val d = uv + ny * ocw * 2 + nx * 2
                out[d] = src[s]
                out[d + 1] = src[s + 1]
            }
        }
        return Triple(out, ow, oh)
    }
}
