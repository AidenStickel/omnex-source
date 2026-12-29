// N204: Phone you can trust. Push wake-ups (no content, read the snapshot after), the sign-in in secure
// storage with a one-time move, Improve controls, and the live-session warning (CODE-23).
import 'dart:convert';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:omnex_mobile/code.dart';
import 'package:omnex_mobile/improve_card.dart';
import 'package:omnex_mobile/phone_notify.dart';
import 'package:omnex_mobile/phone_push.dart';
import 'package:omnex_mobile/secure_session.dart';

class MemStore implements KeyValueStore {
  final Map<String, String> m = {};
  bool broken = false;
  @override
  Future<String?> read(String key) async {
    if (broken) throw StateError('keystore unavailable');
    return m[key];
  }

  @override
  Future<void> write(String key, String value) async {
    if (broken) throw StateError('keystore unavailable');
    m[key] = value;
  }

  @override
  Future<void> delete(String key) async {
    if (broken) throw StateError('keystore unavailable');
    m.remove(key);
  }
}

Uint8List bytes(String s) => Uint8List.fromList(utf8.encode(s));

void main() {
  group('push wake-ups', () {
    test('a wake-up names only the snapshot time; anything else is still a wake-up', () {
      expect(wakeAt(bytes('{"omnex":"wake","at":1234}')), 1234);
      expect(wakeAt(bytes('{"omnex":"wake"}')), isNull);
      expect(wakeAt(Uint8List.fromList([0, 159, 146, 150])), isNull, reason: 'encrypted or garbled');
    });

    test('the snapshot must be at least as new as the wake-up', () {
      expect(snapshotCaughtUp({'at': 100}, 100), isTrue);
      expect(snapshotCaughtUp({'at': 99}, 100), isFalse);
      expect(snapshotCaughtUp(null, 100), isFalse);
      expect(snapshotCaughtUp(null, null), isTrue, reason: 'an unreadable wake-up checks at once');
    });

    test('the phone reads again until the PC\'s snapshot has synced, all within 30 seconds', () async {
      final waits = <int>[];
      var calls = 0;
      final ok = await waitForSnapshot(() async => {'at': ++calls >= 3 ? 500 : 400}, 500, sleep: (d) async => waits.add(d.inMilliseconds));
      expect(ok, isTrue);
      expect(calls, 3);
      expect(waits.fold<int>(0, (a, b) => a + b), lessThan(30000));
    });

    test('PC or server offline: tries for under 30 seconds, then gives up quietly', () async {
      var total = 0, calls = 0;
      final ok = await waitForSnapshot(() async {
        calls++;
        throw Exception('offline');
      }, 500, sleep: (d) async => total += d.inMilliseconds);
      expect(ok, isFalse);
      expect(calls, wakeRetryMs.length);
      expect(total, lessThanOrEqualTo(30000));
    });

    test('an approval that expired before the wake-up is not shown', () {
      final now = DateTime.now().millisecondsSinceEpoch;
      final status = {
        'approvals': [
          {'id': 'old', 'tool': 'Bash', 'at': now - approvalWaitMs - 1},
          {'id': 'new', 'tool': 'Edit', 'at': now - 1000},
        ]
      };
      expect(liveApprovals(status, now).map((a) => a['id']), ['new']);
    });

    test('the push address is synced as a fleet setting, again when changed or a week old', () {
      expect(pushKey('phone-1'), 'fleet.push.phone-1');
      expect(jsonDecode(pushRecord('https://pc.ts.net:8443/upX?up=1', 5)), {'endpoint': 'https://pc.ts.net:8443/upX?up=1', 'at': 5});
      const week = 7 * 24 * 3600 * 1000;
      expect(pushPublishDue('https://a/up', null, 0, 1), isTrue);
      expect(pushPublishDue('https://a/up', 'https://a/up', 0, 10), isFalse);
      expect(pushPublishDue('https://b/up', 'https://a/up', 0, 10), isTrue);
      expect(pushPublishDue('https://a/up', 'https://a/up', 0, week + 1), isTrue);
      expect(pushPublishDue(null, null, 0, 1), isFalse);
    });

    test('a start from a wake-up runs only the receiver', () {
      expect(PhonePush.isBackgroundStart(['--unifiedpush-bg']), isTrue);
      expect(PhonePush.isBackgroundStart(const []), isFalse);
    });
  });

  group('sign-in in secure storage', () {
    const key = 'sb-desktop-auth-token';

    test('the key matches the one older versions used', () {
      expect(sessionKey('https://desktop-o4rslts.tail8b74d9.ts.net'), 'sb-desktop-o4rslts-auth-token');
    });

    test('an old session moves to secure storage once and leaves the preferences', () async {
      final secure = MemStore(), legacy = MemStore()..m[key] = '{"access_token":"x"}';
      final s = SecureSessionStorage(key, secure: secure, legacy: legacy);
      await s.initialize();
      expect(secure.m[key], '{"access_token":"x"}');
      expect(legacy.m.containsKey(key), isFalse);
      expect(await s.accessToken(), '{"access_token":"x"}');
      await s.persistSession('{"access_token":"y"}');
      expect(secure.m[key], '{"access_token":"y"}');
      expect(legacy.m.containsKey(key), isFalse);
    });

    test('a broken keystore keeps the old session, so nobody is signed out', () async {
      final secure = MemStore()..broken = true, legacy = MemStore()..m[key] = 'old';
      final s = SecureSessionStorage(key, secure: secure, legacy: legacy);
      await s.initialize();
      expect(s.fallback, isTrue);
      expect(await s.hasAccessToken(), isTrue);
      expect(await s.accessToken(), 'old');
    });

    test('signing out removes the session everywhere', () async {
      final secure = MemStore()..m[key] = 'a', legacy = MemStore()..m[key] = 'b';
      final s = SecureSessionStorage(key, secure: secure, legacy: legacy);
      await s.removePersistedSession();
      expect(secure.m, isEmpty);
      expect(legacy.m, isEmpty);
      expect(await s.hasAccessToken(), isFalse);
    });
  });

  group('Improve on the phone', () {
    test('Start, Stop, Approve and Reject are improve controls', () {
      expect(improveAction('stop'), {'type': 'improve', 'action': 'stop'});
      expect(improveAction('approve', 'c1'), {'type': 'improve', 'action': 'approve', 'id': 'c1'});
    });

    test('waiting changes come from the snapshot, junk skipped', () {
      final rows = waitingRows({
        'waiting': [
          {'id': 'c1', 'title': 'Faster start', 'track': 'code'},
          {'title': 'no id'},
          'junk',
        ]
      });
      expect(rows.map((r) => r.id), ['c1']);
      expect(rows.first.track, 'code');
      expect(waitingRows(null), isEmpty);
    });
  });

  test('CODE-23: a session written in Claude Code in the last 2 minutes is live', () {
    const now = 1000000;
    expect(isLiveOutside({'origin': 'claude', 'liveAt': now - 60000}, now), isTrue);
    expect(isLiveOutside({'origin': 'claude', 'liveAt': now - 130000}, now), isFalse);
    expect(isLiveOutside({'liveAt': now}, now), isFalse, reason: 'started in Omnex');
    expect(isLiveOutside({'origin': 'codex'}, now), isFalse);
  });
}
