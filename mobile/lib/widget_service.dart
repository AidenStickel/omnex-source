// 5.6: feeds the home-screen widget (android OmnexWidgetProvider.kt) with
// usage limits and resets, the task queue and today's spending. Updated when
// the app refreshes and by the background check.
import 'dart:io';

import 'package:home_widget/home_widget.dart';

/// The three widget lines from a PC status snapshot and stats (pure, for tests).
({String limits, String queue, String spend}) widgetLines(Map? status, Map? stats, {DateTime? now}) {
  final t = now ?? DateTime.now();
  String until(int ms) {
    final d = DateTime.fromMillisecondsSinceEpoch(ms).difference(t);
    if (d.isNegative) return 'now';
    return d.inHours > 0 ? '${d.inHours}h ${d.inMinutes % 60}m' : '${d.inMinutes + 1}m';
  }

  final limits = (status?['limits'] as List?) ?? const [];
  final label = <String, String>{'claude-cli': 'Claude', 'codex-cli': 'ChatGPT', 'anthropic': 'Claude API', 'openai': 'OpenAI', 'gemini': 'Gemini'};
  final limitText = limits.isEmpty
      ? 'Every AI is available'
      : limits.take(2).map((l) => '${label[l['providerId']] ?? l['providerId']} back in ${until((l['resetAt'] ?? 0) as int)}').join(' · ');
  final counts = (status?['automation']?['counts'] as Map?) ?? const {};
  int c(String k) => (counts[k] ?? 0) as int;
  final running = c('running') + c('submitting');
  final waiting = c('queued') + c('ready') + c('waiting_limit');
  final queue = 'Queue: $running running · $waiting waiting${c('blocked') + c('failed') > 0 ? ' · ${c('blocked') + c('failed')} need you' : ''}';
  final daily = (stats?['month']?['daily'] as List?) ?? const [];
  final today = '${t.year}-${t.month.toString().padLeft(2, '0')}-${t.day.toString().padLeft(2, '0')}';
  final todayRow = daily.cast<Map?>().firstWhere((d) => d?['day'] == today, orElse: () => null);
  final todayCost = ((todayRow?['costUsd'] ?? 0) as num).toDouble();
  final month = ((stats?['month']?['costUsd'] ?? 0) as num).toDouble();
  final spend = 'Today \$${todayCost.toStringAsFixed(2)} · month \$${month.toStringAsFixed(2)}';
  return (limits: limitText, queue: queue, spend: spend);
}

class WidgetService {
  static Future<void> update(Map? status, Map? stats) async {
    if (!Platform.isAndroid || status == null) return;
    try {
      final l = widgetLines(status, stats);
      final t = DateTime.now();
      await HomeWidget.saveWidgetData<String>('omnex_limits', l.limits);
      await HomeWidget.saveWidgetData<String>('omnex_queue', l.queue);
      await HomeWidget.saveWidgetData<String>('omnex_spend', l.spend);
      await HomeWidget.saveWidgetData<String>('omnex_updated', 'Updated ${t.hour.toString().padLeft(2, '0')}:${t.minute.toString().padLeft(2, '0')}');
      await HomeWidget.updateWidget(androidName: 'OmnexWidgetProvider');
    } catch (_) {
      // No widget placed or not supported: nothing to do.
    }
  }

  /// True when the app was opened from the widget's Ask button.
  static Future<bool> launchedForAsk() async {
    if (!Platform.isAndroid) return false;
    try {
      final uri = await HomeWidget.initiallyLaunchedFromHomeWidget();
      return uri?.host == 'ask';
    } catch (_) {
      return false;
    }
  }

  static Stream<Uri?> get clicks => HomeWidget.widgetClicked;
}
