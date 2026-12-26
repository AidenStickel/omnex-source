// CRT Bot on the phone: the PC's frames decode and play, the check-in reads right (clip, lines, widget picture,
// alerts, hand-off), the phone camera pictures convert and pace, and the PC's hand-sign rules give the same answers
// in Dart (fixtures made by scripts/phone-sign-fixtures.mjs from the PC's own rules).
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:omnex_mobile/companion/bot_status.dart';
import 'package:omnex_mobile/companion/bot_widget.dart';
import 'package:omnex_mobile/companion/frames.dart';
import 'package:omnex_mobile/companion/signs.dart';
import 'package:omnex_mobile/companion/sprite.dart';
import 'package:omnex_mobile/companion/webcam_screen.dart';

CrtSheet sheet() => CrtSheet.parse(File('assets/companion/crt_frames.json').readAsStringSync());

void main() {
  group('frames', () {
    test('runs decode into spans that wrap at the row end and skip clear cells', () {
      const a = ' !#\$%&'; // index 0 ' ', 1 '!', 2 '#', 3 '$'…
      // 3 clear, then 4 of color 1 on a 5-wide stage: the run wraps to the next row.
      final s = CrtSheet.decode(' #!\$', 5, a);
      expect(s, [(x: 3, y: 0, len: 2, color: 1), (x: 0, y: 1, len: 2, color: 1)]);
    });

    test("the bundled sheet has the PC's clips and every frame stays on the 48 × 48 stage", () {
      final sh = sheet();
      expect(sh.w, 48);
      expect(sh.fps, 12);
      for (final c in ['idle', 'talking', 'sleeping', 'moving', 'waving', 'poke', 'countdown', 'rps_rock', 'rps_paper', 'rps_scissors', 'windance', 'soreloser', 'tiegame', 'simonpoint', 'trophy']) {
        expect(sh.has(c), isTrue, reason: c);
      }
      for (final m in moods) {
        expect(sh.has('mood_$m'), isTrue, reason: 'mood_$m');
        expect(sh.has('emo_$m'), isTrue, reason: 'emo_$m');
      }
      var opaque = 0;
      for (final c in sh.clips.values) {
        for (final f in c.frames) {
          for (final sp in sh.spans(f)) {
            expect(sp.x + sp.len <= 48 && sp.y < 48 && sp.color > 0 && sp.color < sh.palette.length, isTrue);
            opaque += sp.len;
          }
        }
      }
      expect(opaque, greaterThan(0));
      expect(sh.spans(sh.frameAt('idle', 0)).isNotEmpty, isTrue, reason: 'he is drawn');
    });

    test('loops wrap and one-shots hold their last frame', () {
      final sh = sheet();
      final idle = sh.clips['idle']!;
      expect(sh.frameAt('idle', sh.lengthMs('idle')), idle.frames[0]);
      final wave = sh.clips['waving']!;
      expect(wave.loop, isFalse);
      expect(sh.frameAt('waving', 999999), wave.frames.last);
      expect(sh.frameAt('nope', 0), sh.clips['idle']!.frames[0], reason: 'unknown clips show idle');
    });

    test('every widget picture the app names exists as a drawable', () {
      final dir = Directory('android/app/src/main/res/drawable-nodpi');
      final names = <String>{for (final f in dir.listSync()) f.uri.pathSegments.last.replaceAll('.png', '')};
      expect(names.contains('crt_idle') && names.contains('crt_sleeping') && names.contains('crt_waving'), isTrue);
      for (final m in moods) {
        expect(names.contains('crt_mood_$m'), isTrue, reason: m);
      }
      for (final st in ['thinking', 'talking', 'happy', 'worried', 'sorry', 'excited', 'surprised', 'waving']) {
        expect(names.contains(widgetImage(BotStatus(on: true, state: st, where: 'pc'))), isTrue, reason: st);
      }
    });

    testWidgets('CRT Bot draws and a one-shot reports its end', (t) async {
      debugSetSheet(sheet());
      var done = 0;
      await t.pumpWidget(MaterialApp(home: Center(child: CrtBotView(clip: 'waving', onDone: () => done++))));
      await t.pump(const Duration(milliseconds: 50));
      expect(find.byType(CustomPaint), findsWidgets);
      await t.pump(const Duration(seconds: 4));
      await t.pump(const Duration(milliseconds: 50));
      expect(done, 1);
      expect(t.takeException(), isNull);
    });
  });

  group('check-in', () {
    final live = {
      'on': true,
      'state': 'typing',
      'emo': 'focused',
      'k': 0.7,
      'asleep': false,
      'visible': true,
      'where': 'pc',
      'doing': 'Typing along while you work',
      'deskAt': 1000000,
      'deskBy': 'camera',
      'alerts': [
        {'id': 3, 'at': 900000, 'kind': 'done', 'say': 'Your job finished.', 'urgent': false},
        {'id': 2, 'at': 800000, 'kind': 'near', 'say': 'Claude is at 90%.', 'urgent': true},
      ],
      'at': 1100000,
    };

    test('the clip mirrors what he does at home', () {
      final sh = sheet();
      final s = BotStatus.parse(live);
      expect(clipFor(s, sh.has), 'typing');
      expect(clipFor(BotStatus.parse({...live, 'state': 'idle'}), sh.has), 'mood_focused', reason: 'calm: his mood shows');
      expect(clipFor(BotStatus.parse({...live, 'state': 'idle', 'k': 0.1}), sh.has), 'idle', reason: 'a faint mood: plain idle');
      expect(clipFor(BotStatus.parse({...live, 'state': 'squats'}), sh.has), 'mood_focused', reason: 'a move the phone lacks');
      expect(clipFor(BotStatus.parse({...live, 'asleep': true}), sh.has), 'sleeping');
      expect(clipFor(BotStatus.parse({...live, 'on': false}), sh.has), 'sleeping');
    });

    test('lines for the screen and the widget', () {
      final s = BotStatus.parse(live);
      expect(moodLine(s), 'Feeling focused · Typing along while you work');
      expect(moodLine(BotStatus.parse({'on': false})), 'CRT Bot is off on your PC');
      expect(deskLine(s, 1000000 + 30 * 1000), "You're at your desk right now");
      expect(deskLine(s, 1000000 + 12 * 60 * 1000), 'Last at your desk 12 min ago (camera)');
      expect(moodWord('sleepygrumpy'), 'sleepy and grumpy');
      expect(widgetImage(s), 'crt_mood_focused');
      expect(widgetImage(BotStatus.parse({...live, 'where': 'phone'})), 'crt_waving');
      expect(widgetImage(null), 'crt_sleeping');
    });

    test('the synced short version works without the live link', () {
      final s = BotStatus.fromSnapshot({
        'at': 5,
        'companion': {'on': true, 'emo': 'joyful', 'where': 'pc', 'alerts': live['alerts']},
      })!;
      expect(s.live, isFalse);
      expect(s.moody, isTrue);
      expect(deskLine(s, 10), '', reason: 'no desk time in the synced version');
      expect(s.alerts.length, 2);
      expect(BotStatus.fromSnapshot({'at': 5}), isNull);
    });

    test('only new alerts become notifications, and a restarted PC starts over', () {
      final s = BotStatus.parse(live);
      expect(newAlerts(s, 2).map((a) => a.say), ['Your job finished.']);
      final first = BotAlerts.plan(s, null);
      expect(first.show, isEmpty, reason: 'first run only remembers where it is');
      expect(first.keep, 3);
      expect(BotAlerts.plan(s, 2).show.length, 1);
      expect(BotAlerts.plan(s, 3).show, isEmpty);
      expect(BotAlerts.plan(s, 40).show.length, 2, reason: 'PC restarted: numbers began again');
    });

    test('he comes over to the phone only when you have been away from the PC', () {
      final s = BotStatus.parse(live);
      expect(shouldHandOff(s, 1000000 + awayForHandoffMs, enabled: true), isTrue);
      expect(shouldHandOff(s, 1000000 + 10 * 1000, enabled: true), isFalse, reason: 'you are at the desk');
      expect(shouldHandOff(s, 1000000 + awayForHandoffMs, enabled: false), isFalse);
      expect(shouldHandOff(BotStatus.parse({...live, 'where': 'phone'}), 1000000 + awayForHandoffMs, enabled: true), isFalse, reason: 'already here');
    });
  });

  group('phone camera', () {
    test('NV21 converts to RGB (gray stays gray, red stays red)', () {
      // 2 × 2: Y = 126 everywhere; V/U = 128 (gray).
      final gray = Uint8List.fromList([126, 126, 126, 126, 128, 128]);
      final g = nv21ToRgb(gray, 2, 2);
      expect(g.length, 12);
      expect(g.sublist(0, 3), [128, 128, 128]);
      // Strong V (red), neutral U.
      final red = nv21ToRgb(Uint8List.fromList([82, 82, 82, 82, 240, 90]), 2, 2);
      expect(red[0] > 200 && red[1] < 80 && red[2] < 80, isTrue, reason: '$red');
      // Half size.
      expect(nv21ToRgb(Uint8List(4 * 4 * 3 ~/ 2), 4, 4, step: 2).length, 2 * 2 * 3);
    });

    test('pictures go out one at a time and at most so many a second', () {
      final p = FramePacer(10);
      expect(p.ready(0), isTrue);
      p.sending(0);
      expect(p.ready(500), isFalse, reason: 'the last one is still on its way');
      p.done();
      expect(p.ready(50), isFalse, reason: 'too soon for 10 a second');
      expect(p.ready(100), isTrue);
      p.skip();
      expect((p.sent, p.answered, p.dropped), (1, 1, 1));
    });

    test('the screen says what is going on', () {
      expect(webcamLine(live: false, want: false, fps: 0), contains('live link'));
      expect(webcamLine(live: true, want: false, fps: 0), contains('Camera source → Phone camera'));
      expect(webcamLine(live: true, want: true, fps: 11.6), 'Your PC is using this camera · 12 pictures a second');
    });
  });

  group('hand signs (same answers as the PC)', () {
    final hands = jsonDecode(File('test/fixtures/hand_signs.json').readAsStringSync()) as List;

    test('signOf, fingerCount and rpsOf match the PC on ${hands.length} hands', () {
      for (final h in hands) {
        final pts = [for (final p in h['pts'] as List) P((p[0] as num).toDouble(), (p[1] as num).toDouble())];
        final why = '${h['shape']} roll ${h['roll']} left ${h['left']}';
        expect(signOf(pts).name, h['sign'], reason: why);
        expect(fingerCount(pts), h['count'], reason: why);
        expect(rpsOf(signOf(pts))?.name, h['rps'], reason: why);
      }
    });

    test('a sign settles once held, and a flicker does not change it', () {
      final fist = [for (final p in (hands.firstWhere((h) => h['sign'] == 'fist')['pts'] as List)) P((p[0] as num).toDouble(), (p[1] as num).toDouble())];
      final palm = [for (final p in (hands.firstWhere((h) => h['sign'] == 'palm')['pts'] as List)) P((p[0] as num).toDouble(), (p[1] as num).toDouble())];
      final t = SignTracker(holdMs: 300);
      Sign? got;
      for (var ms = 0; ms <= 400; ms += 33) {
        got = t.update(fist, ms) ?? got;
      }
      expect(got, Sign.fist);
      expect(t.update(palm, 433), isNull, reason: 'one picture of a palm is a flicker');
      expect(t.current, Sign.fist);
      expect(t.update(null, 466), isNull);
      expect(t.current, isNull, reason: 'the hand left');
    });
  });
}
