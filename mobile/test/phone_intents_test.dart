// Phone voice 9.5: phone commands understood on the phone (phone_intents.dart), with the spellings
// whisper on the PC and the phone's own speech model really write.
import 'package:flutter_test/flutter_test.dart';
import 'package:omnex_mobile/phone_intents.dart';

final now = DateTime(2026, 12, 25, 14, 10); // 2:10 PM

PhoneIntent p(String s) => parsePhoneCommand(s, now: now);

void main() {
  group('clean-up', () {
    test('number words become digits', () {
      expect(wordsToNumbers('set a timer for twenty five minutes'), 'set a timer for 25 minutes');
      expect(wordsToNumbers('seven thirty'), '7 30');
      expect(wordsToNumbers('seven oh five'), '7 05');
      expect(wordsToNumbers('call oh my'), 'call oh my');
    });
    test('wake phrase, politeness and a.m. are tidied', () {
      expect(cleanCommand('Hey Omnex, could you set an alarm for 7.30 a.m. please?'), 'set an alarm for 7:30 am');
      expect(cleanCommand('SET AN ALARM FOR SEVEN THIRTY A M'), 'set an alarm for 7 30 am');
    });
    test('durations', () {
      expect(parseDuration('5 minutes'), 300);
      expect(parseDuration('an hour and a half'), 5400);
      expect(parseDuration('1 hour 30 minutes'), 5400);
      expect(parseDuration('half an hour'), 1800);
      expect(parseDuration('1 and a half hours'), 5400);
      expect(parseDuration('90 seconds'), 90);
      expect(parseDuration('no time here'), 0);
    });
    test('clock times', () {
      expect(parseClock('7:30 pm'), (hour: 19, minute: 30, fixed: true));
      expect(parseClock('12 am'), (hour: 0, minute: 0, fixed: true));
      expect(parseClock('noon'), (hour: 12, minute: 0, fixed: true));
      expect(parseClock('quarter to 9'), (hour: 8, minute: 45, fixed: false));
      expect(parseClock('half past 6 pm'), (hour: 18, minute: 30, fixed: true));
      expect(parseClock('nothing'), isNull);
      // An unspecified "7" at 2:10 PM is 7 PM today; 1 AM and 1 PM have both passed, so "1" is 1 AM tomorrow.
      expect(nextAt(parseClock('7')!, now), DateTime(2026, 12, 25, 19));
      expect(nextAt(parseClock('1')!, now), DateTime(2026, 12, 26, 1));
      expect(nextAt(parseClock('7 am')!, now), DateTime(2026, 12, 26, 7));
      expect(nextAt(parseClock('6')!, now, tomorrow: true), DateTime(2026, 12, 26, 18));
    });
  });

  group('commands', () {
    test('timers', () {
      final t = p('Set a timer for five minutes') as TimerIntent;
      expect(t.seconds, 300);
      expect((p('10 minute timer') as TimerIntent).seconds, 600);
      expect((p('START A TIMER FOR AN HOUR AND A HALF') as TimerIntent).seconds, 5400);
      expect((p('set a timer for 20 minutes called pasta') as TimerIntent).label, 'pasta');
      expect(p('how much time is left on my timer'), isA<AskIntent>());
    });
    test('alarms', () {
      final a = p('Set an alarm for 7:30 a.m.') as AlarmIntent;
      expect((a.hour, a.minute), (7, 30));
      final b = p('wake me up at six thirty') as AlarmIntent;
      expect((b.hour, b.minute), (18, 30), reason: 'the next 6:30 after 2:10 PM');
      final c = p('wake me up in 8 hours') as AlarmIntent;
      expect((c.hour, c.minute), (22, 10));
    });
    test('reminders', () {
      final r = p('remind me to call mom at 5 pm') as ReminderIntent;
      expect(r.text, 'call mom');
      expect(r.at, DateTime(2026, 12, 25, 17));
      expect(r.relative, isFalse);
      final s = p('Remind me in 20 minutes to take the bread out') as ReminderIntent;
      expect(s.text, 'take the bread out');
      expect(s.at, now.add(const Duration(minutes: 20)));
      expect(s.relative, isTrue);
      final t = p('remind me to pay rent tomorrow at 9 am') as ReminderIntent;
      expect(t.at, DateTime(2026, 12, 26, 9));
    });
    test('notes keep their words', () {
      expect((p("Take a note: buy milk and eggs") as NoteIntent).text, 'buy milk and eggs');
      expect((p('note that the wifi password is on the fridge') as NoteIntent).text, 'the wifi password is on the fridge');
    });
    test('calls and texts', () {
      expect((p('Call Mom') as CallIntent).who, 'mom');
      expect((p('call 555 123 4567') as CallIntent).who, '555 123 4567');
      final t = p("Text Sarah saying I'm running late") as TextIntent;
      expect((t.who, t.message), ('sarah', "i'm running late"));
      final u = p("send a message to dad I'll be home at six") as TextIntent;
      expect(u.who, isNull, reason: 'the contact list splits who and what');
      expect(u.message, "dad i'll be home at 6");
    });
    test('music and directions', () {
      expect((p('play taylor swift on spotify') as PlayIntent).app, 'spotify');
      expect((p('play some music') as PlayIntent).query, '');
      expect((p('pause the music') as MediaIntent).op, 'pause');
      expect((p('skip this song') as MediaIntent).op, 'next');
      expect((p('previous track') as MediaIntent).op, 'previous');
      expect((p('Navigate to the airport') as NavigateIntent).destination, 'airport');
      expect((p('take me home') as NavigateIntent).destination, 'home');
    });
    test('opening apps', () {
      expect((p('open spotify') as OpenAppIntent).name, 'spotify');
      final o = p('open the camera app on my phone') as OpenAppIntent;
      expect((o.name, o.onPhone), ('camera', true));
    });
    test('facts and questions', () {
      expect((p('What time is it?') as FactIntent).kind, 'time');
      expect((p("what's the date today") as FactIntent).kind, 'date');
      expect((p('what is 12 times 7') as FactIntent).answer, 84);
      expect((p("what's 15 percent of 80") as FactIntent).answer, 12);
      expect(p('who wrote hamlet'), isA<AskIntent>());
    });
    test('which commands the phone always does itself', () {
      expect(phoneNative(p('set a timer for 5 minutes')), isTrue);
      expect(phoneNative(p('call mom')), isTrue);
      expect(phoneNative(p('open notes')), isFalse, reason: 'could be the PC or an app: decided with the app list');
      expect(phoneNative(p('summarize my emails')), isFalse);
    });
  });
}
