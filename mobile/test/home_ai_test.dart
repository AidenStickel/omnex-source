// N206 Home AI on every device: the wait line, the wake packet and the PC's wake details.
import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:omnex_mobile/live_link.dart';
import 'package:omnex_mobile/wake.dart';

void main() {
  test('the wait for the home AI is said in plain words', () {
    expect(queueLine({'position': 1, 'ahead': 1, 'waitSeconds': 30}), 'Waiting for the home AI: next in line, about 30 s.');
    expect(queueLine({'position': 3, 'ahead': 3, 'waitSeconds': 95}), 'Waiting for the home AI: 3 ahead of you, about 2 min.');
    expect(queueLine({'position': 2, 'ahead': 2}), 'Waiting for the home AI: 2 ahead of you.');
    expect(queueLine(null), 'Waiting for the home AI.');
  });

  test('a wake packet is six 0xFF bytes and the card address sixteen times', () {
    final p = magicPacket('2C:F0:5D:AA:BB:CC');
    expect(p.length, 102);
    expect(p.take(6), everyElement(0xFF));
    expect(p.sublist(6, 12), [0x2C, 0xF0, 0x5D, 0xAA, 0xBB, 0xCC]);
    expect(p.sublist(96), [0x2C, 0xF0, 0x5D, 0xAA, 0xBB, 0xCC]);
    expect(magicPacket('2c-f0-5d-aa-bb-cc'), p);
    expect(() => magicPacket('not a mac'), throwsFormatException);
    expect(() => magicPacket('00:00:00:00:00:00'), throwsFormatException);
  });

  test('the PC publishes how to wake it; older PCs publish nothing', () {
    final withWake = LiveHost.parse(jsonEncode({
      'name': 'PC', 'fingerprint': 'aa', 'port': 20130, 'updatedAt': 1,
      'addresses': [{'kind': 'wifi', 'ip': '192.168.1.20'}],
      'wake': {'mac': '2C:F0:5D:AA:BB:CC', 'broadcast': '192.168.1.255'},
    }))!;
    expect(withWake.wake?.mac, '2C:F0:5D:AA:BB:CC');
    expect(withWake.wake?.broadcast, '192.168.1.255');
    final old = LiveHost.parse(jsonEncode({'name': 'PC', 'fingerprint': 'aa', 'port': 20130, 'addresses': []}))!;
    expect(old.wake, isNull);
    final bad = LiveHost.parse(jsonEncode({'name': 'PC', 'fingerprint': 'aa', 'port': 20130, 'addresses': [], 'wake': {'mac': 5}}))!;
    expect(bad.wake, isNull);
  });

  test('wake targets: the home broadcast first, then everyone on this network', () {
    expect(wakeTargets(const WakeInfo('2C:F0:5D:AA:BB:CC', '192.168.1.255')), ['192.168.1.255', '255.255.255.255']);
    expect(wakeTargets(const WakeInfo('2C:F0:5D:AA:BB:CC', '')), ['255.255.255.255']);
    expect(wakeTargets(const WakeInfo('2C:F0:5D:AA:BB:CC', '255.255.255.255')), ['255.255.255.255']);
  });

  test('after a lost connection mid-answer the phone knows which answer to fetch', () {
    expect(canRecover('c1', 'm1', TimeoutExceptionLike()), isTrue);
    expect(canRecover(null, 'm1', TimeoutExceptionLike()), isFalse, reason: 'the PC never got the question');
    expect(canRecover('c1', null, TimeoutExceptionLike()), isFalse);
  });
}

class TimeoutExceptionLike implements Exception {}
