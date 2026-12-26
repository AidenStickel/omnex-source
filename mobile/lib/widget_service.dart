// 5.6: feeds the home-screen widget (android OmnexWidgetProvider.kt) with
// usage limits and resets, the task queue and today's spending. Updated when
// the app refreshes and by the background check.
import 'dart:io';

import 'package:home_widget/home_widget.dart';

import 'agents.dart';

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
      // 5.8.4 (N128): the meters widget, fullest windows first.
      final m = meterRows(status['plans'])..sort((a, b) => b.percent.compareTo(a.percent));
      for (var i = 0; i < 3; i++) {
        final r = i < m.length ? m[i] : null;
        await HomeWidget.saveWidgetData<String>('omnex_m${i}_label', r == null ? '' : '${r.ai} · ${r.label}');
        await HomeWidget.saveWidgetData<int>('omnex_m${i}_pct', r?.percent.round() ?? 0);
        await HomeWidget.saveWidgetData<String>('omnex_m${i}_reset', r?.resetsAt == null ? '' : 'Resets in ${_until(r!.resetsAt!, t)}');
      }
      await HomeWidget.updateWidget(androidName: 'OmnexMetersWidgetProvider');
    } catch (_) {
      // No widget placed or not supported: nothing to do.
    }
  }

  /// True when the app was opened from the widget's Ask button.
  static Future<bool> launchedForAsk() async => await launchedHost() == 'ask';

  /// Which widget link opened the app ("ask", "companion" for the CRT Bot widget), if one did.
  static Future<String?> launchedHost() async {
    if (!Platform.isAndroid) return null;
    try {
      return (await HomeWidget.initiallyLaunchedFromHomeWidget())?.host;
    } catch (_) {
      return null;
    }
  }

  static Stream<Uri?> get clicks => HomeWidget.widgetClicked;
}

String _until(int ms, DateTime now) {
  final d = DateTime.fromMillisecondsSinceEpoch(ms).difference(now);
  if (d.isNegative) return 'a moment';
  if (d.inDays > 0) return '${d.inDays}d ${d.inHours % 24}h';
  return d.inHours > 0 ? '${d.inHours}h ${d.inMinutes % 60}m' : '${d.inMinutes + 1}m';
}
