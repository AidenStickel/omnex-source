package com.omnex.omnex_mobile

import android.appwidget.AppWidgetManager
import android.content.Context
import android.content.SharedPreferences
import android.net.Uri
import android.widget.RemoteViews
import es.antonborri.home_widget.HomeWidgetLaunchIntent
import es.antonborri.home_widget.HomeWidgetProvider

/**
 * 5.6 home-screen widget: usage limits and resets, the task queue, today's
 * spending and a quick-ask button. Data comes from lib/widget_service.dart
 * (keys must match there). Tapping opens Omnex; "Ask" opens a new chat.
 */
class OmnexWidgetProvider : HomeWidgetProvider() {
    override fun onUpdate(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetIds: IntArray,
        widgetData: SharedPreferences,
    ) {
        val limits = widgetData.getString("omnex_limits", null) ?: "Open Omnex to load your PC's status"
        val queue = widgetData.getString("omnex_queue", null) ?: "Queue: –"
        val spend = widgetData.getString("omnex_spend", null) ?: "Today: –"
        val updated = widgetData.getString("omnex_updated", null) ?: ""
        for (id in appWidgetIds) {
            val views = RemoteViews(context.packageName, R.layout.omnex_widget).apply {
                setTextViewText(R.id.omnex_widget_limits, limits)
                setTextViewText(R.id.omnex_widget_queue, queue)
                setTextViewText(R.id.omnex_widget_spend, spend)
                setTextViewText(R.id.omnex_widget_updated, updated)
                setOnClickPendingIntent(R.id.omnex_widget_root, HomeWidgetLaunchIntent.getActivity(context, MainActivity::class.java))
                setOnClickPendingIntent(
                    R.id.omnex_widget_ask,
                    HomeWidgetLaunchIntent.getActivity(context, MainActivity::class.java, Uri.parse("omnex://ask")),
                )
            }
            appWidgetManager.updateAppWidget(id, views)
        }
    }
}
