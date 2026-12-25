package com.omnex.omnex_mobile

import android.Manifest
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioTrack
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.ContactsContract
import android.telephony.SmsManager
import android.view.KeyEvent
import io.flutter.plugin.common.BinaryMessenger
import io.flutter.plugin.common.MethodCall
import io.flutter.plugin.common.MethodChannel
import java.util.concurrent.LinkedBlockingQueue

/**
 * Phone voice 9.5: what lib/phone_bridge.dart asks Android for over the "omnex/phonevoice" channel.
 * - Phone commands: launchable apps, contacts (with permission), intents (timers, alarms, music,
 *   directions, dialer, messages), calls and texts (only after the spoken or tapped confirm in
 *   lib/local_voice.dart, and only with their permission), media keys.
 * - Streamed replies: PCM played as it arrives through an AudioTrack in streaming mode.
 */
class PhoneVoiceBridge(private val activity: Activity, messenger: BinaryMessenger) : MethodChannel.MethodCallHandler {
    private val main = Handler(Looper.getMainLooper())
    private var permResult: MethodChannel.Result? = null

    init {
        MethodChannel(messenger, "omnex/phonevoice").setMethodCallHandler(this)
    }

    override fun onMethodCall(call: MethodCall, result: MethodChannel.Result) {
        try {
            when (call.method) {
                "apps" -> result.success(apps())
                "contacts" -> result.success(contacts())
                "permission" -> permission(call.argument<String>("name") ?: "", result)
                "launchApp" -> result.success(launchApp(call.argument<String>("package") ?: ""))
                "intent" -> result.success(intent(call.arguments as Map<*, *>))
                "call" -> result.success(placeCall(call.argument<String>("number") ?: ""))
                "sendSms" -> result.success(sendSms(call.argument<String>("number") ?: "", call.argument<String>("text") ?: ""))
                "mediaKey" -> result.success(mediaKey(call.argument<String>("op") ?: ""))
                "pcmStart" -> { pcmStart(call.argument<Int>("rate") ?: 24000, call.argument<Int>("channels") ?: 1); result.success(null) }
                "pcmWrite" -> { pcmWrite(call.argument<ByteArray>("bytes") ?: ByteArray(0)); result.success(null) }
                "pcmFinish" -> pcmFinish(result)
                "pcmStop" -> { pcmStop(); result.success(null) }
                else -> result.notImplemented()
            }
        } catch (e: Exception) {
            result.error("phonevoice", e.message, null)
        }
    }

    // ------------------------------------------------------------ permissions

    private fun manifestNames(name: String): Array<String> = when (name) {
        "contacts" -> arrayOf(Manifest.permission.READ_CONTACTS)
        "call" -> arrayOf(Manifest.permission.CALL_PHONE)
        "sms" -> arrayOf(Manifest.permission.SEND_SMS)
        "calendar" -> arrayOf(Manifest.permission.READ_CALENDAR, Manifest.permission.WRITE_CALENDAR)
        else -> arrayOf()
    }

    private fun granted(names: Array<String>) = names.isNotEmpty() && names.all { activity.checkSelfPermission(it) == PackageManager.PERMISSION_GRANTED }

    private fun permission(name: String, result: MethodChannel.Result) {
        val names = manifestNames(name)
        if (names.isEmpty()) return result.success(false)
        if (granted(names)) return result.success(true)
        permResult?.success(false)
        permResult = result
        activity.requestPermissions(names, REQUEST_CODE)
    }

    /** Called from MainActivity.onRequestPermissionsResult. */
    fun onPermissionResult(requestCode: Int, grants: IntArray): Boolean {
        if (requestCode != REQUEST_CODE) return false
        permResult?.success(grants.isNotEmpty() && grants.all { it == PackageManager.PERMISSION_GRANTED })
        permResult = null
        return true
    }

    // ------------------------------------------------------------ phone commands

    private fun apps(): List<Map<String, String>> {
        val pm = activity.packageManager
        val launcher = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
        return pm.queryIntentActivities(launcher, 0).map { mapOf("label" to it.loadLabel(pm).toString(), "package" to it.activityInfo.packageName) }.distinctBy { it["package"] }
    }

    private fun contacts(): List<Map<String, String>> {
        if (!granted(manifestNames("contacts"))) return emptyList()
        val out = ArrayList<Map<String, String>>()
        val cols = arrayOf(ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME, ContactsContract.CommonDataKinds.Phone.NUMBER, ContactsContract.CommonDataKinds.Phone.TYPE)
        activity.contentResolver.query(ContactsContract.CommonDataKinds.Phone.CONTENT_URI, cols, null, null, null)?.use { c ->
            while (c.moveToNext() && out.size < 5000) {
                val kind = when (c.getInt(2)) {
                    ContactsContract.CommonDataKinds.Phone.TYPE_MOBILE -> "mobile"
                    ContactsContract.CommonDataKinds.Phone.TYPE_HOME -> "home"
                    ContactsContract.CommonDataKinds.Phone.TYPE_WORK -> "work"
                    else -> ""
                }
                out.add(mapOf("name" to (c.getString(0) ?: ""), "number" to (c.getString(1) ?: ""), "kind" to kind))
            }
        }
        return out
    }

    private fun start(i: Intent): Boolean = try {
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        activity.startActivity(i)
        true
    } catch (e: ActivityNotFoundException) {
        false
    } catch (e: SecurityException) {
        false
    }

    private fun launchApp(pkg: String): Boolean {
        val i = activity.packageManager.getLaunchIntentForPackage(pkg) ?: return false
        return start(i)
    }

    private fun intent(spec: Map<*, *>): Boolean {
        val i = Intent(spec["action"] as String)
        (spec["data"] as String?)?.let { i.data = Uri.parse(it) }
        (spec["extras"] as Map<*, *>?)?.forEach { (k, v) ->
            when (v) {
                is Int -> i.putExtra(k as String, v)
                is Boolean -> i.putExtra(k as String, v)
                is String -> i.putExtra(k as String, v)
            }
        }
        val pkg = spec["package"] as String?
        if (pkg != null) {
            i.setPackage(pkg)
            // The named app isn't installed: let Android pick one.
            if (start(Intent(i))) return true
            i.setPackage(null)
        }
        return start(i)
    }

    private fun placeCall(number: String): Boolean {
        if (number.isEmpty() || !granted(manifestNames("call"))) return false
        return start(Intent(Intent.ACTION_CALL, Uri.parse("tel:" + Uri.encode(number))))
    }

    private fun sendSms(number: String, text: String): Boolean {
        if (number.isEmpty() || text.isEmpty() || !granted(manifestNames("sms"))) return false
        @Suppress("DEPRECATION")
        val sms = if (Build.VERSION.SDK_INT >= 31) activity.getSystemService(SmsManager::class.java) else SmsManager.getDefault()
        sms.sendMultipartTextMessage(number, null, sms.divideMessage(text), null, null)
        return true
    }

    private fun mediaKey(op: String): Boolean {
        val code = when (op) {
            "play" -> KeyEvent.KEYCODE_MEDIA_PLAY
            "pause" -> KeyEvent.KEYCODE_MEDIA_PAUSE
            "next" -> KeyEvent.KEYCODE_MEDIA_NEXT
            "previous" -> KeyEvent.KEYCODE_MEDIA_PREVIOUS
            else -> return false
        }
        val am = activity.getSystemService(Context.AUDIO_SERVICE) as AudioManager
        if (op != "play" && !am.isMusicActive) return false
        val t = SystemClock.uptimeMillis()
        am.dispatchMediaKeyEvent(KeyEvent(t, t, KeyEvent.ACTION_DOWN, code, 0))
        am.dispatchMediaKeyEvent(KeyEvent(t, t, KeyEvent.ACTION_UP, code, 0))
        return true
    }

    // ------------------------------------------------------------ streamed replies

    private val lock = Any()
    private var track: AudioTrack? = null
    private var queue: LinkedBlockingQueue<ByteArray>? = null
    private var writer: Thread? = null
    private var finishResult: MethodChannel.Result? = null

    private fun pcmStart(rate: Int, channels: Int) {
        pcmStop()
        val mask = if (channels == 2) AudioFormat.CHANNEL_OUT_STEREO else AudioFormat.CHANNEL_OUT_MONO
        val frame = 2 * channels
        val min = AudioTrack.getMinBufferSize(rate, mask, AudioFormat.ENCODING_PCM_16BIT)
        val t = AudioTrack.Builder()
            .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ASSISTANT).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
            .setAudioFormat(AudioFormat.Builder().setEncoding(AudioFormat.ENCODING_PCM_16BIT).setSampleRate(rate).setChannelMask(mask).build())
            .setBufferSizeInBytes(maxOf(min * 2, rate * frame / 5))
            .setTransferMode(AudioTrack.MODE_STREAM)
            .build()
        val q = LinkedBlockingQueue<ByteArray>()
        val w = Thread {
            var frames = 0L
            try {
                t.play()
                while (true) {
                    val b = q.take()
                    if (b.isEmpty()) break
                    t.write(b, 0, b.size)
                    frames += b.size / frame
                }
                // Let the last sound play out before reporting "finished".
                val deadline = SystemClock.uptimeMillis() + frames * 1000 / rate + 2000
                while (t.playbackHeadPosition < frames && SystemClock.uptimeMillis() < deadline) Thread.sleep(20)
            } catch (e: InterruptedException) {
                // stopped
            } catch (e: IllegalStateException) {
                // released
            }
            synchronized(lock) {
                if (track === t) {
                    try { t.stop() } catch (e: IllegalStateException) {}
                    t.release()
                    track = null
                    queue = null
                    writer = null
                }
                val r = finishResult
                finishResult = null
                if (r != null) main.post { r.success(null) }
            }
        }
        synchronized(lock) {
            track = t
            queue = q
            writer = w
        }
        w.start()
    }

    private fun pcmWrite(bytes: ByteArray) {
        if (bytes.isNotEmpty()) synchronized(lock) { queue }?.put(bytes)
    }

    private fun pcmFinish(result: MethodChannel.Result) {
        val q = synchronized(lock) {
            if (queue == null) null else { finishResult?.success(null); finishResult = result; queue }
        }
        if (q == null) result.success(null) else q.put(ByteArray(0))
    }

    private fun pcmStop() {
        val (t, w, r) = synchronized(lock) {
            val v = Triple(track, writer, finishResult)
            track = null
            queue = null
            writer = null
            finishResult = null
            v
        }
        w?.interrupt()
        t?.let {
            try { it.pause(); it.flush() } catch (e: IllegalStateException) {}
            it.release()
        }
        r?.success(null)
    }

    companion object {
        const val REQUEST_CODE = 9501
    }
}
