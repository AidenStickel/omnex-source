// CRT Bot on the home screen (android OmnexBotWidgetProvider.kt: his picture for the mood he's in, what he's doing,
// the last time you were at the desk; tapping opens his screen) and his alerts as phone notifications. Fed by the
// CRT Bot screen while it's open and by the background check from the synced PC status.
import 'dart:io';
import 'dart:math' as math;

import 'package:home_widget/home_widget.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../phone_notify.dart';
import 'bot_status.dart';

class BotWidget {
  static Future<void> update(BotStatus? s) async {
    if (!Platform.isAndroid) return;
    try {
      await HomeWidget.saveWidgetData<String>('bot_img', widgetImage(s));
      await HomeWidget.saveWidgetData<String>('bot_line', s == null ? 'Open Omnex to see CRT Bot' : moodLine(s));
      await HomeWidget.saveWidgetData<String>('bot_desk', s == null ? '' : deskLine(s, DateTime.now().millisecondsSinceEpoch));
      await HomeWidget.updateWidget(androidName: 'OmnexBotWidgetProvider');
    } catch (_) {
      // No widget placed: nothing to do.
    }
  }
}

class BotAlerts {
  static const seenKey = 'bot.alerts.seen';

  /// The alert number to remember and the alerts to show (pure). [seen] null = first run: remember, show none. A PC
  /// that restarted numbers from 1 again, so every listed alert is new then.
  static ({int keep, List<BotAlert> show}) plan(BotStatus s, int? seen) {
    final top = s.alerts.fold<int>(0, (m, a) => math.max(m, a.id));
    if (seen == null) return (keep: top, show: const []);
    return (keep: top, show: newAlerts(s, top < seen ? 0 : seen));
  }

  /// Shows his new alerts as phone notifications (at most three at a time).
  static Future<int> notify(BotStatus s) async {
    if (!Platform.isAndroid || !await PhoneNotify.enabled()) return 0;
    final p = await SharedPreferences.getInstance();
    final r = plan(s, p.getInt(seenKey));
    for (final a in r.show) {
      await PhoneNotify.notice('CRT Bot', a.say);
    }
    await p.setInt(seenKey, r.keep);
    return r.show.length;
  }
}
