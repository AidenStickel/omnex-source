package com.omnex.omnex_mobile

import android.appwidget.AppWidgetManager
import android.content.Context
import android.content.SharedPreferences
import android.view.View
import android.widget.RemoteViews
import es.antonborri.home_widget.HomeWidgetLaunchIntent
import es.antonborri.home_widget.HomeWidgetProvider

/**
 * 5.8.4 (N128): plan usage meters on the home screen. Up to three meters
 * (label, percent, reset countdown) written by lib/widget_service.dart
 * (keys omnex_m<i>_label / _pct / _reset; keep them in step).
 */
class OmnexMetersWidgetProvider : HomeWidgetProvider() {
    override fun onUpdate(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetIds: IntArray,
        widgetData: SharedPreferences,
    ) {
        val rows = listOf(
            Triple(R.id.omnex_m0, R.id.omnex_m0_label, Triple(R.id.omnex_m0_pct, R.id.omnex_m0_bar, R.id.omnex_m0_reset)),
            Triple(R.id.omnex_m1, R.id.omnex_m1_label, Triple(R.id.omnex_m1_pct, R.id.omnex_m1_bar, R.id.omnex_m1_reset)),
            Triple(R.id.omnex_m2, R.id.omnex_m2_label, Triple(R.id.omnex_m2_pct, R.id.omnex_m2_bar, R.id.omnex_m2_reset)),
        )
        for (id in appWidgetIds) {
            val views = RemoteViews(context.packageName, R.layout.omnex_meters_widget)
            var shown = 0
            rows.forEachIndexed { i, (box, label, rest) ->
                val (pctId, barId, resetId) = rest
                val name = widgetData.getString("omnex_m${i}_label", null)
                if (name.isNullOrEmpty()) {
                    views.setViewVisibility(box, View.GONE)
                } else {
                    shown++
                    val pct = widgetData.getInt("omnex_m${i}_pct", 0)
                    views.setViewVisibility(box, View.VISIBLE)
                    views.setTextViewText(label, name)
                    views.setTextViewText(pctId, "$pct%")
                    views.setProgressBar(barId, 100, pct.coerceIn(0, 100), false)
                    views.setTextViewText(resetId, widgetData.getString("omnex_m${i}_reset", "") ?: "")
                }
            }
            views.setViewVisibility(R.id.omnex_meters_empty, if (shown == 0) View.VISIBLE else View.GONE)
            views.setTextViewText(R.id.omnex_meters_updated, widgetData.getString("omnex_updated", "") ?: "")
            views.setOnClickPendingIntent(R.id.omnex_meters_root, HomeWidgetLaunchIntent.getActivity(context, MainActivity::class.java))
            appWidgetManager.updateAppWidget(id, views)
        }
    }
}
