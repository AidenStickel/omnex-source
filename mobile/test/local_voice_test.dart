// Phone voice 9.5: commands the phone does itself (local_voice.dart, phone_actions.dart): the right
// Android intent for each, confirms before any call or text, permissions, and what works with no PC.
import 'package:flutter_test/flutter_test.dart';
import 'package:omnex_mobile/local_voice.dart';
import 'package:omnex_mobile/phone_actions.dart';
import 'package:omnex_mobile/voice_route.dart';

class FakeDevice implements PhoneDevice {
  final sent = <IntentSpec>[];
  final launched = <String>[];
  final calls = <String>[];
  final texts = <(String, String)>[];
  final keys = <String>[];
  final asked = <String>[];
  final reminders = <(String, DateTime)>[];
  Set<String> allowed = {'contacts', 'call', 'sms', 'calendar'};
  bool hasApps = true;

  @override
  Future<List<AppEntry>> apps() async => const [
        AppEntry('Spotify', 'com.spotify.music'),
        AppEntry('Google Maps', 'com.google.android.apps.maps'),
        AppEntry('Camera', 'com.android.camera'),
        AppEntry('WhatsApp', 'com.whatsapp'),
      ];
  @override
  Future<List<ContactEntry>> contacts() async => const [
        ContactEntry('Mom', '+1 555 0100', 'mobile'),
        ContactEntry('Mom', '+1 555 0199', 'home'),
        ContactEntry('Sarah Lee', '555-0123', 'mobile'),
        ContactEntry('Dad', '555 0111'),
        ContactEntry('Alex Smith', '555 0001'),
        ContactEntry('Alex Jones', '555 0002'),
      ];
  @override
  Future<bool> permission(String name) async {
    asked.add(name);
    return allowed.contains(name);
  }

  @override
  Future<bool> launchApp(String package) async {
    launched.add(package);
    return true;
  }

  @override
  Future<bool> intent(IntentSpec spec) async {
    sent.add(spec);
    return hasApps;
  }

  @override
  Future<bool> call(String number) async {
    calls.add(number);
    return true;
  }

  @override
  Future<bool> sendSms(String number, String text) async {
    texts.add((number, text));
    return true;
  }

  @override
  Future<bool> mediaKey(String op) async {
    keys.add(op);
    return true;
  }

  @override
  Future<bool> addReminder(String title, DateTime at) async {
    reminders.add((title, at));
    return true;
  }
}

void main() {
  late FakeDevice d;
  late List<String> notes;
  var clock = DateTime(2026, 12, 25, 14, 10);
  LocalVoice make({Future<String?> Function(String)? ai}) => LocalVoice(device: d, saveNote: (t) async => notes.add(t), ai: ai, now: () => clock);

  setUp(() {
    d = FakeDevice();
    notes = [];
    clock = DateTime(2026, 12, 25, 14, 10);
  });

  group('intents', () {
    test('a timer starts in the Clock app without opening it', () async {
      final r = (await make().handle('set a timer for 5 minutes', pcReachable: true))!;
      expect(r.status, 'done');
      expect(r.reply, 'Timer set for 5 minutes.');
      expect(d.sent.single.action, 'android.intent.action.SET_TIMER');
      expect(d.sent.single.extras['android.intent.extra.alarm.LENGTH'], 300);
      expect(d.sent.single.extras['android.intent.extra.alarm.SKIP_UI'], true);
    });
    test('alarms, reminders and directions', () async {
      final v = make();
      expect((await v.handle('set an alarm for 7:30 am', pcReachable: false))!.reply, 'Alarm set for 7:30 AM.');
      expect(d.sent.last.extras, containsPair('android.intent.extra.alarm.HOUR', 7));
      final r = (await v.handle('remind me in 20 minutes to take the bread out', pcReachable: false))!;
      expect(r.reply, "I'll remind you to take the bread out in 20 minutes.");
      expect(d.sent.last.extras['android.intent.extra.alarm.MESSAGE'], 'Reminder: Take the bread out');
      await v.handle('remind me to pay rent at 5 pm', pcReachable: false);
      expect(d.sent.last.action, 'android.intent.action.SET_ALARM');
      expect(d.sent.last.extras['android.intent.extra.alarm.HOUR'], 17);
      await v.handle('navigate to the airport', pcReachable: true);
      expect(d.sent.last.data, 'google.navigation:q=airport');
      expect(d.sent.last.package, 'com.google.android.apps.maps');
    });
    test('a reminder days away goes in the calendar, after asking for permission', () async {
      final v = make();
      final r = (await v.handle('remind me to pay rent tomorrow at 11 pm', pcReachable: false))!;
      expect(r.status, 'done');
      expect(d.reminders.single, ('Pay rent', DateTime(2026, 12, 26, 23)));
      expect(d.asked, contains('calendar'));
      d.allowed = {};
      expect((await v.handle('remind me to pay rent tomorrow at 11 pm', pcReachable: false))!.reply, contains('Calendar permission'));
    });
    test('music: search in the named app, and play/pause keys', () async {
      final v = make();
      await v.handle('play taylor swift on spotify', pcReachable: true);
      expect(d.sent.last.action, 'android.media.action.MEDIA_PLAY_FROM_SEARCH');
      expect(d.sent.last.extras['query'], 'taylor swift');
      expect(d.sent.last.package, 'com.spotify.music');
      await v.handle('pause the music', pcReachable: true);
      await v.handle('play some music', pcReachable: true);
      await v.handle('next song', pcReachable: true);
      expect(d.keys, ['pause', 'play', 'next']);
    });
    test('notes are saved on the phone, with or without the PC', () async {
      final r = (await make().handle('take a note buy milk', pcReachable: false))!;
      expect(notes, ['Buy milk']);
      expect(r.reply, contains('syncs when'));
    });
    test('time, date and sums are answered on the phone', () async {
      final v = make();
      expect((await v.handle('what time is it', pcReachable: true))!.reply, "It's 2:10 PM.");
      expect((await v.handle("what's the date", pcReachable: true))!.reply, "It's Friday, December 25.");
      expect((await v.handle('what is 10 divided by 4', pcReachable: true))!.reply, "That's 2.5.");
    });
    test('no app for it: a clear message', () async {
      d.hasApps = false;
      expect((await make().handle('set a timer for 1 minute', pcReachable: true))!.status, 'error');
    });
  });

  group('apps', () {
    test('a phone app opens; an Omnex screen or unknown app goes to the PC', () async {
      final v = make();
      expect((await v.handle('open spotify', pcReachable: true))!.reply, 'Opening Spotify.');
      expect((await v.handle('open maps', pcReachable: true))!.reply, 'Opening Google Maps.');
      expect(d.launched, ['com.spotify.music', 'com.google.android.apps.maps']);
      expect(await v.handle('open notes', pcReachable: true), isNull);
      expect(await v.handle('open visual studio', pcReachable: true), isNull);
      expect(await v.handle('open spotify on my pc', pcReachable: true), isNull);
      expect((await v.handle('open visual studio', pcReachable: false))!.reply, contains("couldn't find an app"));
    });
    test('matching app names', () {
      const apps = [AppEntry('WhatsApp', 'w'), AppEntry('Google Photos', 'p')];
      expect(matchApp('whats app', apps)?.package, 'w');
      expect(matchApp('photos', apps)?.package, 'p');
      expect(matchApp('calculator', apps), isNull);
    });
  });

  group('calls and texts wait for a confirm', () {
    test('nothing is dialled before confirm; confirm works once', () async {
      final v = make();
      final ask = (await v.handle('call mom', pcReachable: true))!;
      expect(ask.status, 'confirm');
      expect(ask.reply, 'Call Mom (mobile)? Say confirm or cancel.');
      expect(LocalVoice.isLocal(ask.confirmId), isTrue);
      expect(d.calls, isEmpty);
      final done = await v.confirm(ask.confirmId!, true);
      expect(done.reply, 'Calling Mom.');
      expect(d.calls, ['+1 555 0100'], reason: 'the mobile number');
      expect((await v.confirm(ask.confirmId!, true)).status, 'error');
      expect(d.calls.length, 1);
    });
    test('cancel and a late answer send nothing', () async {
      final v = make();
      final a = (await v.handle('text sarah saying running late', pcReachable: true))!;
      expect(a.reply, 'Text Sarah Lee (mobile): “Running late”? Say confirm or cancel.');
      expect((await v.confirm(a.confirmId!, false)).reply, contains('Nothing was done'));
      final b = (await v.handle("text dad i'll be home at six", pcReachable: true))!;
      expect(b.reply, contains("“I'll be home at 6”"));
      clock = clock.add(const Duration(minutes: 2));
      expect((await v.confirm(b.confirmId!, true)).status, 'error');
      expect(d.texts, isEmpty);
    });
    test('with the permission the text is sent; without it Messages opens filled in', () async {
      final v = make();
      final a = (await v.handle('text sarah saying on my way', pcReachable: false))!;
      await v.confirm(a.confirmId!, true);
      expect(d.texts.single, ('555-0123', 'On my way'));
      d.allowed = {'contacts'};
      final b = (await v.handle('call dad', pcReachable: false))!;
      final r = await v.confirm(b.confirmId!, true);
      expect(r.reply, contains('Press Call'));
      expect(d.sent.last.action, 'android.intent.action.DIAL');
      expect(d.sent.last.data, 'tel:5550111');
      final c = (await v.handle('text sarah saying hi', pcReachable: false))!;
      await v.confirm(c.confirmId!, true);
      expect(d.sent.last.data, 'smsto:555-0123'.replaceAll('-', ''));
      expect(d.sent.last.extras['sms_body'], 'Hi');
    });
    test('unknown, ambiguous and permission-less names are explained', () async {
      final v = make();
      expect((await v.handle('call zebediah', pcReachable: true))!.reply, contains("couldn't find zebediah"));
      expect((await v.handle('call alex', pcReachable: true))!.reply, contains('Say the full name'));
      d.allowed = {};
      expect((await v.handle('call mom', pcReachable: true))!.reply, contains('Contacts permission'));
      expect((await v.handle('call 555 123 4567', pcReachable: true))!.status, 'confirm', reason: 'a number needs no contacts');
    });
  });

  group('where a spoken command goes', () {
    test('phone commands heard on the phone are checked by the PC, then done here', () {
      expect(routeCommand(phoneText: 'CALL MOM', pcUp: true), VoiceRoute.checkThenPhone);
      expect(routeCommand(phoneText: 'set a timer for five minutes', pcUp: true), VoiceRoute.checkThenPhone);
      expect(routeCommand(phoneText: 'open spotify', pcUp: true), VoiceRoute.checkThenPhone);
      expect(routeCommand(phoneText: 'summarize my last chat', pcUp: true), VoiceRoute.pc);
      expect(routeCommand(phoneText: null, pcUp: true), VoiceRoute.pc, reason: 'no phone model: the PC hears it');
      expect(routeCommand(phoneText: 'call mom', pcUp: false), VoiceRoute.offline);
    });
    test('the phone retries a phone command the PC did not understand', () {
      expect(phoneShouldRetry('nothing', 'text sam saying hi'), isTrue);
      expect(phoneShouldRetry('done', 'text sam saying hi'), isFalse);
      expect(phoneShouldRetry('nothing', 'what is the meaning of life'), isFalse);
    });
    test('the warm-up words are removed from what was heard', () {
      expect(primedSuffix('UCA Y HAY OMNEX OPEN NOTES', 'UCA'), 'Y HAY OMNEX OPEN NOTES');
      expect(primedSuffix('HAY OMNEX', ''), 'HAY OMNEX');
      expect(primedSuffix('OTHER', 'UCA'), 'OTHER');
    });
  });

  group('without the PC', () {
    test('questions go to the phone AI when it is downloaded', () async {
      expect(await make().handle('who wrote hamlet', pcReachable: true), isNull, reason: 'the PC answers when it can');
      final r = (await make(ai: (q) async => 'Shakespeare wrote Hamlet.').handle('who wrote hamlet', pcReachable: false))!;
      expect(r.reply, 'Shakespeare wrote Hamlet.');
      final none = (await make(ai: (q) async => null).handle('who wrote hamlet', pcReachable: false))!;
      expect(none.status, 'nothing');
      expect(none.reply, contains('Phone AI'));
    });
    test('wording helpers', () {
      expect(durationText(5400), '1 hour and 30 minutes');
      expect(durationText(45), '45 seconds');
      expect(clockText(0, 5), '12:05 AM');
      expect(tidyMessage("i'm late and i know it"), "I'm late and I know it");
      expect(spokenNumber('555 123 4567'), '5551234567');
      expect(spokenNumber('mom'), isNull);
      expect(matchContact('mum', const [ContactEntry('Mom', '1')]).single.name, 'Mom');
    });
  });
}
