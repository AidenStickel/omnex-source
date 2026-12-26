package com.omnex.omnex_mobile

import android.appwidget.AppWidgetManager
import android.content.Context
import android.content.SharedPreferences
import android.net.Uri
import android.widget.RemoteViews
import es.antonborri.home_widget.HomeWidgetLaunchIntent
import es.antonborri.home_widget.HomeWidgetProvider

/**
 * Phone companion: CRT Bot on the home screen. His picture for the mood he's in (the PC's own pixel art), what he's
 * doing and when you were last at your desk. Data comes from lib/companion/bot_widget.dart (keys must match there).
 * Tapping opens his screen in Omnex.
 */
class OmnexBotWidgetProvider : HomeWidgetProvider() {
    override fun onUpdate(context: Context, appWidgetManager: AppWidgetManager, appWidgetIds: IntArray, widgetData: SharedPreferences) {
        val img = widgetData.getString("bot_img", null) ?: "crt_idle"
        val line = widgetData.getString("bot_line", null) ?: "Open Omnex to see CRT Bot"
        val desk = widgetData.getString("bot_desk", null) ?: ""
        // Only the CRT Bot pictures (crt_*), never another resource name.
        val safe = if (Regex("^crt_[a-z_]+$").matches(img)) img else "crt_idle"
        @Suppress("DiscouragedApi")
        val id = context.resources.getIdentifier(safe, "drawable", context.packageName).takeIf { it != 0 } ?: R.drawable.crt_idle
        for (w in appWidgetIds) {
            val views = RemoteViews(context.packageName, R.layout.omnex_bot_widget).apply {
                setImageViewResource(R.id.omnex_bot_image, id)
                setTextViewText(R.id.omnex_bot_line, line)
                setTextViewText(R.id.omnex_bot_desk, desk)
                setOnClickPendingIntent(R.id.omnex_bot_root, HomeWidgetLaunchIntent.getActivity(context, MainActivity::class.java, Uri.parse("omnex://companion")))
            }
            appWidgetManager.updateAppWidget(w, views)
        }
    }
}
