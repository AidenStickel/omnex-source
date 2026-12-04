// 5.8.5: the support nudge rules match the desktop.
import 'package:flutter_test/flutter_test.dart';
import 'package:omnex_mobile/support.dart';

void main() {
  const day = 86400000;
  final now = 200 * day;
  test('nudge shows after a big update or two weeks, at most every 60 days', () {
    expect(nudgeDue(supported: false, off: false, lastAt: 0, lastVersion: '5.8.4', firstAt: now, version: '5.9.0', now: now), isTrue);
    expect(nudgeDue(supported: false, off: false, lastAt: 0, lastVersion: '5.8.4', firstAt: now, version: '5.8.5', now: now), isFalse, reason: 'small update, new install');
    expect(nudgeDue(supported: false, off: false, lastAt: 0, lastVersion: '5.8.4', firstAt: now - 15 * day, version: '5.8.5', now: now), isTrue);
    expect(nudgeDue(supported: false, off: false, lastAt: now - 10 * day, lastVersion: '5.8.4', firstAt: 0, version: '5.9.0', now: now), isFalse, reason: '60-day limit');
    expect(nudgeDue(supported: true, off: false, lastAt: 0, lastVersion: '5.8.4', firstAt: 0, version: '5.9.0', now: now), isFalse);
    expect(nudgeDue(supported: false, off: true, lastAt: 0, lastVersion: '5.8.4', firstAt: 0, version: '5.9.0', now: now), isFalse);
    expect(minorOf('5.8.4'), '5.8');
  });
}
