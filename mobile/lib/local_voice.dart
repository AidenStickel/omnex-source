// Phone voice 9.5: voice commands the phone carries out itself, with or without the PC.
// - Always on the phone: timers, alarms, reminders, notes (saved on the phone and synced when the sync
//   server is back), calls, texts, music, directions, the time and simple sums.
// - Apps: "open Spotify" opens a phone app when one has that name; Omnex screens ("open notes") and
//   anything else go to the PC while it's reachable.
// - Calls and texts always wait for "confirm" (spoken or tapped), once, within a minute. Nothing is
//   sent or dialled before that. Android asks for each permission the first time it's needed; without
//   it, the dialer or the messages app opens with everything filled in and you press Call or Send.
// - With no PC, questions go to the phone AI (Settings → Phone AI) when it's downloaded.
// Pure logic with the phone behind PhoneDevice (tested in local_voice_test.dart).
import 'phone_actions.dart';
import 'phone_intents.dart';

/// What the phone can do (phone_bridge.dart on Android; a fake in tests).
abstract class PhoneDevice {
  Future<List<AppEntry>> apps();
  Future<List<ContactEntry>> contacts();
  /// Asks Android for 'contacts', 'call', 'sms' or 'calendar' when needed. True when allowed.
  Future<bool> permission(String name);
  Future<bool> launchApp(String package);
  Future<bool> intent(IntentSpec spec);
  /// Places the call (needs the 'call' permission).
  Future<bool> call(String number);
  /// Sends the text (needs the 'sms' permission).
  Future<bool> sendSms(String number, String text);
  /// play, pause, next, previous.
  Future<bool> mediaKey(String op);
  /// A calendar event with an alert (reminders more than a day away).
  Future<bool> addReminder(String title, DateTime at);
}

/// The phone's answer, shaped like the PC's (VoiceReply fields).
class LocalReply {
  final String status, reply;
  final String? confirmId;
  final List<String> actions;
  const LocalReply(this.status, this.reply, {this.confirmId, this.actions = const []});
}

class _Pending {
  final String what;
  final Future<LocalReply> Function() run;
  final DateTime at;
  _Pending(this.what, this.run, this.at);
}

String _two(int n) => n.toString().padLeft(2, '0');

/// "7:05 PM".
String clockText(int hour, int minute) => '${hour % 12 == 0 ? 12 : hour % 12}:${_two(minute)} ${hour < 12 ? 'AM' : 'PM'}';

/// "5 minutes", "1 hour and 30 minutes", "45 seconds".
String durationText(int seconds) {
  final h = seconds ~/ 3600, m = (seconds % 3600) ~/ 60, s = seconds % 60;
  String u(int n, String w) => '$n $w${n == 1 ? '' : 's'}';
  final parts = [if (h > 0) u(h, 'hour'), if (m > 0) u(m, 'minute'), if (s > 0 && h == 0) u(s, 'second')];
  return parts.isEmpty ? '0 seconds' : parts.join(' and ');
}

/// Speech-to-text writes in lower case: "i'll be late" → "I'll be late".
String tidyMessage(String m) {
  final t = m.trim().replaceAllMapped(RegExp(r"\bi\b(?=$|\s|')"), (_) => 'I');
  return t.isEmpty ? t : t[0].toUpperCase() + t.substring(1);
}

const _days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const _months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

class LocalVoice {
  final PhoneDevice device;
  /// Saves a note (straight to the sync server when it's up, else kept on the phone and sent later).
  final Future<void> Function(String text) saveNote;
  /// The phone AI's answer, or null when it isn't downloaded.
  final Future<String?> Function(String question)? ai;
  final DateTime Function() now;
  final Duration confirmTtl;
  final _pending = <String, _Pending>{};
  var _n = 0;

  LocalVoice({required this.device, required this.saveNote, this.ai, DateTime Function()? now, this.confirmTtl = const Duration(minutes: 1)}) : now = now ?? DateTime.now;

  static const offlineHelp = "Your PC isn't reachable, so I can do phone things: timers, alarms, reminders, notes, calls, texts, music, directions and opening apps.";

  /// Handles [text] on the phone, or returns null when the PC should (only when [pcReachable]).
  Future<LocalReply?> handle(String text, {required bool pcReachable}) async {
    final intent = parsePhoneCommand(text, now: now());
    final said = text.toLowerCase();
    if (pcReachable && RegExp(r'\bon (my|the) (pc|computer|desktop)\b').hasMatch(said)) return null;
    switch (intent) {
      case TimerIntent(:final seconds, :final label):
        return _intent(timerSpec(seconds, label), 'Timer set for ${durationText(seconds)}.', 'Timer: ${durationText(seconds)}');
      case AlarmIntent(:final hour, :final minute, :final label):
        return _intent(alarmSpec(hour, minute, label), 'Alarm set for ${clockText(hour, minute)}.', 'Alarm: ${clockText(hour, minute)}');
      case ReminderIntent():
        return _reminder(intent);
      case NoteIntent(text: final note):
        await saveNote(tidyMessage(note));
        return LocalReply('done', pcReachable ? 'Saved to your notes.' : "Saved to your notes. It syncs when your PC's sync server is back.", actions: ['Note saved']);
      case CallIntent(:final who):
        return _call(who);
      case TextIntent(:final who, :final message):
        return _text(who, message);
      case PlayIntent(:final query, :final app):
        if (query.isEmpty) return _media('play');
        return _intent(playSpec(query, app), 'Playing $query.', 'Play: $query');
      case MediaIntent(:final op):
        return _media(op);
      case NavigateIntent(:final destination):
        return _intent(navigateSpec(destination), 'Starting directions to $destination.', 'Directions: $destination');
      case FactIntent(:final kind, :final answer):
        return LocalReply('done', _fact(kind, answer));
      case OpenAppIntent(:final name, :final onPhone):
        return _open(name, onPhone: onPhone, pcReachable: pcReachable);
      case AskIntent(:final question):
        if (pcReachable) return null;
        final f = ai;
        final answer = f == null ? null : await f(question);
        if (answer != null && answer.trim().isNotEmpty) return LocalReply('done', answer.trim());
        return LocalReply('nothing', "$offlineHelp To answer questions without the PC, download the phone AI in Settings → Phone AI.");
    }
  }

  Future<LocalReply> _intent(IntentSpec spec, String ok, String action) async =>
      await device.intent(spec) ? LocalReply('done', ok, actions: [action]) : const LocalReply('error', "This phone has no app that can do that.");

  Future<LocalReply> _media(String op) async {
    final ok = await device.mediaKey(op);
    final say = switch (op) { 'pause' => 'Paused.', 'next' => 'Next track.', 'previous' => 'Previous track.', _ => 'Playing.' };
    return ok ? LocalReply('done', say) : const LocalReply('error', "Nothing is playing that I can control.");
  }

  String _fact(String kind, num? answer) {
    final t = now();
    if (kind == 'time') return "It's ${clockText(t.hour, t.minute)}.";
    if (kind == 'date') return "It's ${_days[t.weekday - 1]}, ${_months[t.month - 1]} ${t.day}.";
    final a = answer ?? 0;
    final s = a == a.roundToDouble() ? a.toInt().toString() : a.toStringAsFixed(2).replaceFirst(RegExp(r'0+$'), '');
    return "That's $s.";
  }

  Future<LocalReply> _reminder(ReminderIntent r) async {
    final what = tidyMessage(r.text);
    final wait = r.at.difference(now());
    if (r.relative && wait.inSeconds > 0 && wait.inHours < 24) {
      return _intent(timerSpec(wait.inSeconds, 'Reminder: $what'), "I'll remind you to ${r.text} in ${durationText(wait.inSeconds)}.", 'Reminder: $what');
    }
    if (wait.inHours < 24) {
      return _intent(alarmSpec(r.at.hour, r.at.minute, 'Reminder: $what'), "I'll remind you to ${r.text} at ${clockText(r.at.hour, r.at.minute)}.", 'Reminder: $what');
    }
    if (!await device.permission('calendar')) return const LocalReply('error', 'Omnex needs Calendar permission for reminders more than a day away. Allow it in Android settings → Apps → Omnex → Permissions.');
    final ok = await device.addReminder(what, r.at);
    return ok
        ? LocalReply('done', "I'll remind you to ${r.text} on ${_days[r.at.weekday - 1]} at ${clockText(r.at.hour, r.at.minute)}.", actions: ['Reminder: $what'])
        : const LocalReply('error', "I couldn't add that to your calendar.");
  }

  /// The contact for [who]: (contact, null) or (null, what to say instead).
  Future<(ContactEntry?, String?)> _who(String who) async {
    final number = spokenNumber(who);
    if (number != null) return (ContactEntry(number, number), null);
    if (!await device.permission('contacts')) return (null, 'Omnex needs Contacts permission to find $who. Allow it when Android asks, or in Android settings → Apps → Omnex → Permissions. You can also say the number.');
    final found = matchContact(who, await device.contacts());
    if (found.isEmpty) return (null, "I couldn't find $who in your contacts.");
    if (found.length > 1) return (null, 'I found ${found.take(3).map((c) => c.name).join(' and ')}. Say the full name.');
    return (found.first, null);
  }

  String _label(ContactEntry c) => c.name == c.number ? c.number : '${c.name}${c.kind.isEmpty ? '' : ' (${c.kind})'}';

  Future<LocalReply> _call(String who) async {
    final (c, why) = await _who(who);
    if (c == null) return LocalReply('nothing', why!);
    return _ask('Call ${_label(c)}', () async {
      if (await device.permission('call') && await device.call(c.number)) return LocalReply('done', 'Calling ${c.name}.', actions: ['Call ${c.name}']);
      final opened = await device.intent(dialSpec(c.number));
      return opened ? LocalReply('done', 'I opened the dialer with ${c.name}. Press Call.', actions: ['Dialer: ${c.name}']) : const LocalReply('error', "This phone can't make calls.");
    });
  }

  Future<LocalReply> _text(String? who, String message) async {
    ContactEntry? c;
    var body = message;
    if (who == null) {
      final number = spokenNumber(message.split(' ').first);
      if (number != null) {
        c = ContactEntry(number, number);
        body = message.split(' ').skip(1).join(' ');
      } else {
        if (!await device.permission('contacts')) return const LocalReply('nothing', 'Omnex needs Contacts permission to text by name. Allow it in Android settings → Apps → Omnex → Permissions.');
        final split = splitRecipient(message, await device.contacts());
        if (split == null) return const LocalReply('nothing', "I couldn't tell who to text. Say: text Sam saying I'm on my way.");
        (c, body) = split;
      }
    } else {
      final (found, why) = await _who(who);
      if (found == null) return LocalReply('nothing', why!);
      c = found;
    }
    final text = tidyMessage(body);
    if (text.isEmpty) return LocalReply('nothing', 'What should the text to ${c.name} say?');
    final to = c;
    return _ask('Text ${_label(to)}: “$text”', () async {
      if (await device.permission('sms') && await device.sendSms(to.number, text)) return LocalReply('done', 'Sent to ${to.name}.', actions: ['Text ${to.name}']);
      final opened = await device.intent(composeSpec(to.number, text));
      return opened ? LocalReply('done', 'I opened Messages with your text to ${to.name}. Press Send.', actions: ['Messages: ${to.name}']) : const LocalReply('error', "This phone can't send texts.");
    });
  }

  Future<LocalReply?> _open(String name, {required bool onPhone, required bool pcReachable}) async {
    final key = name.toLowerCase().trim();
    if (pcReachable && !onPhone && omnexPages.contains(key)) return null;
    final app = matchApp(name, await device.apps());
    if (app == null) {
      if (pcReachable && !onPhone) return null;
      return LocalReply('nothing', "I couldn't find an app called $name on this phone.${pcReachable ? '' : " Your PC isn't reachable."}");
    }
    return await device.launchApp(app.package) ? LocalReply('done', 'Opening ${app.label}.', actions: ['Open ${app.label}']) : LocalReply('error', "${app.label} didn't open.");
  }

  /// A step that waits for "confirm".
  LocalReply _ask(String what, Future<LocalReply> Function() run) {
    _pending.removeWhere((_, p) => now().difference(p.at) > confirmTtl);
    final id = 'local-${++_n}';
    _pending[id] = _Pending(what, run, now());
    return LocalReply('confirm', '$what? Say confirm or cancel.', confirmId: id, actions: [what]);
  }

  /// Whether a confirm id belongs to the phone (not the PC).
  static bool isLocal(String? id) => id != null && id.startsWith('local-');

  /// The answer to a confirm question. Works once; cancel or a late answer does nothing.
  Future<LocalReply> confirm(String id, bool yes) async {
    final p = _pending.remove(id);
    if (p == null || now().difference(p.at) > confirmTtl) return const LocalReply('error', 'That question has expired, so nothing was done.');
    if (!yes) return const LocalReply('done', 'Cancelled. Nothing was done.');
    return p.run();
  }
}
