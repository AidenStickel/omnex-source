import 'package:flutter_test/flutter_test.dart';
import 'package:omnex_mobile/widget_service.dart';

void main() {
  test('widget lines show resets, queue and spending', () {
    final now = DateTime(2026, 11, 29, 12, 0);
    final status = {
      'limits': [
        {'providerId': 'codex-cli', 'resetAt': now.add(const Duration(hours: 1, minutes: 30)).millisecondsSinceEpoch},
      ],
      'automation': {
        'counts': {'running': 1, 'queued': 2, 'waiting_limit': 1, 'failed': 1},
      },
    };
    final stats = {
      'month': {
        'costUsd': 23.4,
        'daily': [
          {'day': '2026-11-29', 'costUsd': 1.25},
        ],
      },
    };
    final l = widgetLines(status, stats, now: now);
    expect(l.limits, 'ChatGPT back in 1h 30m');
    expect(l.queue, 'Queue: 1 running · 3 waiting · 1 need you');
    expect(l.spend, r'Today $1.25 · month $23.40');
    expect(widgetLines({}, null, now: now).limits, 'Every AI is available');
  });
}
