// Phone voice 9.5: what a spoken command means when the phone does it itself (timers, alarms, notes,
// reminders, calls, texts, music, directions, opening apps, the time). Pure text rules, no plugins and
// no AI (tested in phone_intents_test.dart). local_voice.dart carries them out, with a confirm before
// any call or text.

/// One command the phone understood.
sealed class PhoneIntent {
  const PhoneIntent();
}

class TimerIntent extends PhoneIntent {
  final int seconds;
  final String label;
  const TimerIntent(this.seconds, [this.label = '']);
}

class AlarmIntent extends PhoneIntent {
  final int hour, minute;
  final String label;
  const AlarmIntent(this.hour, this.minute, [this.label = '']);
}

class ReminderIntent extends PhoneIntent {
  final String text;
  final DateTime at;
  /// True for "in 20 minutes" (a timer rings), false for a clock time (an alarm or a calendar alert).
  final bool relative;
  const ReminderIntent(this.text, this.at, {this.relative = false});
}

class NoteIntent extends PhoneIntent {
  final String text;
  const NoteIntent(this.text);
}

class OpenAppIntent extends PhoneIntent {
  final String name;
  /// "on my phone" was said, so it never goes to the PC.
  final bool onPhone;
  const OpenAppIntent(this.name, {this.onPhone = false});
}

class CallIntent extends PhoneIntent {
  final String who;
  const CallIntent(this.who);
}

/// [who] is null when the recipient and the message weren't split by "saying"/"that"; the contact
/// list splits them then (splitRecipient in local_voice.dart).
class TextIntent extends PhoneIntent {
  final String? who;
  final String message;
  const TextIntent(this.who, this.message);
}

class PlayIntent extends PhoneIntent {
  final String query;
  final String? app;
  const PlayIntent(this.query, [this.app]);
}

/// pause, play, next, previous.
class MediaIntent extends PhoneIntent {
  final String op;
  const MediaIntent(this.op);
}

class NavigateIntent extends PhoneIntent {
  final String destination;
  const NavigateIntent(this.destination);
}

/// time, date, or math (with [answer]).
class FactIntent extends PhoneIntent {
  final String kind;
  final num? answer;
  const FactIntent(this.kind, [this.answer]);
}

/// Anything else: the PC's AI, or the phone AI when the PC can't be reached.
class AskIntent extends PhoneIntent {
  final String question;
  const AskIntent(this.question);
}

/// Done by the phone even when the PC is there (it's about the phone, and quicker here).
bool phoneNative(PhoneIntent i) => i is! AskIntent && i is! OpenAppIntent;

// ---------------------------------------------------------------- text clean-up

const _small = {
  'zero': 0, 'oh': 0, 'one': 1, 'two': 2, 'three': 3, 'four': 4, 'five': 5, 'six': 6, 'seven': 7, 'eight': 8, 'nine': 9, 'ten': 10,
  'eleven': 11, 'twelve': 12, 'thirteen': 13, 'fourteen': 14, 'fifteen': 15, 'sixteen': 16, 'seventeen': 17, 'eighteen': 18, 'nineteen': 19,
};
const _tens = {'twenty': 20, 'thirty': 30, 'forty': 40, 'fifty': 50, 'sixty': 60, 'seventy': 70, 'eighty': 80, 'ninety': 90};

/// "twenty five" → "25", "seven thirty" → "7 30", "a hundred" → "100".
String wordsToNumbers(String s) {
  final out = <String>[];
  final w = s.split(' ');
  for (var i = 0; i < w.length; i++) {
    final t = w[i];
    if (_tens.containsKey(t)) {
      var n = _tens[t]!;
      if (i + 1 < w.length && (_small[w[i + 1]] ?? 10) < 10 && w[i + 1] != 'oh' && w[i + 1] != 'zero') n += _small[w[++i]]!;
      out.add('$n');
    } else if (_small.containsKey(t) && !(t == 'oh' && (out.isEmpty || int.tryParse(out.last) == null))) {
      out.add('${_small[t]}');
    } else if (t == 'hundred' && out.isNotEmpty && int.tryParse(out.last) != null) {
      out.last = '${int.parse(out.last) * 100}';
    } else {
      out.add(t);
    }
  }
  // "7 0 5" (seven oh five) → "7 05"
  return out.join(' ').replaceAllMapped(RegExp(r'\b(\d{1,2}) 0 (\d)\b'), (m) => '${m[1]} 0${m[2]}');
}

/// Lower case, plain words, numbers as digits, "a.m." as "am", polite words and the wake phrase gone.
String cleanCommand(String s) {
  var t = s.toLowerCase().replaceAll(RegExp(r"[’`]"), "'");
  t = t.replaceAllMapped(RegExp(r'(\d)\.(\d\d)\b'), (m) => '${m[1]}:${m[2]}');
  t = t.replaceAll(RegExp(r'\ba\.? ?m\.?(?=\s|$)'), 'am').replaceAll(RegExp(r'\bp\.? ?m\.?(?=\s|$)'), 'pm');
  t = t.replaceAll(RegExp(r"[^a-z0-9:'%+*/ -]+"), ' ').replaceAll(RegExp(r'\s+'), ' ').trim();
  t = wordsToNumbers(t);
  t = t.replaceFirst(RegExp(r'^(hey |hay |ok |okay )?omnex '), '');
  t = t.replaceFirst(RegExp(r'^(please |can you |could you |would you |will you |i want you to |go ahead and )+'), '');
  t = t.replaceFirst(RegExp(r' please$'), '');
  return t.trim();
}

// ---------------------------------------------------------------- times and durations

final _unit = RegExp(r'(\d+(?:\.\d+)?|an?|half an?)\s*(hours?|hrs?|minutes?|mins?|seconds?|secs?)\b(?:\s+and\s+a\s+half)?');

/// "5 minutes", "an hour and a half", "1 hour 30 minutes", "90 seconds" → seconds (0 when none).
int parseDuration(String s) {
  var total = 0.0;
  for (final m in _unit.allMatches(s)) {
    final q = m[1]!;
    var n = q.startsWith('half') ? 0.5 : (q == 'a' || q == 'an') ? 1.0 : double.parse(q);
    if (m[0]!.endsWith('and a half')) n += 0.5;
    final u = m[2]!;
    total += n * (u.startsWith('h') ? 3600 : u.startsWith('m') ? 60 : 1);
  }
  // "one and a half hours"
  final ah = RegExp(r'(\d+) and a half (hours?|minutes?)').firstMatch(s);
  if (ah != null) total += (int.parse(ah[1]!) + 0.5) * (ah[2]!.startsWith('h') ? 3600 : 60);
  return total.round();
}

/// A clock time in [s] ("7", "7:30", "7 30 pm", "noon", "half past 6", "quarter to 9") as
/// (hour 0-23, minute, whether am/pm was said), or null.
({int hour, int minute, bool fixed})? parseClock(String s) {
  if (RegExp(r'\bnoon\b|\bmidday\b').hasMatch(s)) return (hour: 12, minute: 0, fixed: true);
  if (RegExp(r'\bmidnight\b').hasMatch(s)) return (hour: 0, minute: 0, fixed: true);
  final past = RegExp(r'\b(half|quarter|\d{1,2}) (past|after|to|before) (\d{1,2})\b').firstMatch(s);
  int? h, m;
  if (past != null) {
    final amount = past[1] == 'half' ? 30 : past[1] == 'quarter' ? 15 : int.parse(past[1]!);
    h = int.parse(past[3]!);
    m = past[2] == 'past' || past[2] == 'after' ? amount : 60 - amount;
    if (past[2] == 'to' || past[2] == 'before') h = h == 1 ? 12 : h - 1;
  } else {
    final c = RegExp(r'\b(\d{1,2})(?::(\d{2})| (\d{2})\b)?\s*(am|pm)?\b').firstMatch(s);
    if (c == null) return null;
    h = int.parse(c[1]!);
    m = int.tryParse(c[2] ?? c[3] ?? '') ?? 0;
    final ampm = c[4];
    if (h > 23 || m > 59) return null;
    if (ampm != null) {
      if (h == 0 || h > 12) return null;
      return (hour: ampm == 'pm' ? (h % 12) + 12 : h % 12, minute: m, fixed: true);
    }
    return (hour: h, minute: m, fixed: h > 12 || h == 0);
  }
  final ampm = RegExp(r'\b(am|pm)\b').firstMatch(s.substring(past.end))?.group(1);
  if (ampm != null) return (hour: ampm == 'pm' ? (h % 12) + 12 : h % 12, minute: m, fixed: true);
  return (hour: h, minute: m, fixed: false);
}

/// The next time [c] comes round after [now] (an unspecified "7" is whichever of 7:00 and 19:00 comes
/// first). [tomorrow]: on the next day.
DateTime nextAt(({int hour, int minute, bool fixed}) c, DateTime now, {bool tomorrow = false}) {
  DateTime at(int h, int addDays) => DateTime(now.year, now.month, now.day + addDays, h, c.minute);
  if (tomorrow) {
    final h = c.fixed || c.hour >= 12 ? c.hour : (c.hour < 7 ? c.hour + 12 : c.hour);
    return at(h, 1);
  }
  final options = c.fixed ? [at(c.hour, 0)] : [at(c.hour % 12, 0), at(c.hour % 12 + 12, 0)];
  for (final o in options) {
    if (o.isAfter(now)) return o;
  }
  return options.first.add(const Duration(days: 1));
}

// ---------------------------------------------------------------- math

num? _calc(String s) {
  final m = RegExp(r'^(?:what is|whats|what s|calculate|how much is) (-?\d+(?:\.\d+)?) (plus|\+|minus|-|times|x|\*|multiplied by|divided by|over|/|percent of|% of) (-?\d+(?:\.\d+)?)$').firstMatch(s);
  if (m == null) return null;
  final a = num.parse(m[1]!), b = num.parse(m[3]!);
  return switch (m[2]) {
    'plus' || '+' => a + b,
    'minus' || '-' => a - b,
    'times' || 'x' || '*' || 'multiplied by' => a * b,
    'percent of' || '% of' => a * b / 100,
    _ => b == 0 ? null : a / b,
  };
}

// ---------------------------------------------------------------- the parser

/// "remind me to X at 5", "remind me in 20 minutes to X", "in an hour remind me to X" → (X, when).
(String, String)? _reminderParts(String s) {
  RegExpMatch? m;
  if ((m = RegExp(r'^remind me (in .+?|at .+?|tomorrow(?: at .+?)?|tonight) (?:to |about )(.+)$').firstMatch(s)) != null) return (m![2]!, m[1]!);
  if ((m = RegExp(r'^remind me (?:to |about )?(.+?) (in .+|at .+|tomorrow.*|tonight.*)$').firstMatch(s)) != null) return (m![1]!, m[2]!);
  if ((m = RegExp(r'^(in .+?|at .+?|tomorrow(?: at .+?)?) remind me (?:to |about )?(.+)$').firstMatch(s)) != null) return (m![2]!, m[1]!);
  return null;
}

const _apps = r'(spotify|youtube music|youtube|pandora|apple music|amazon music|soundcloud|deezer|tidal)';

/// What [raw] asks the phone to do (AskIntent when no rule fits).
PhoneIntent parsePhoneCommand(String raw, {DateTime? now}) {
  final s = cleanCommand(raw);
  final clock = now ?? DateTime.now();
  RegExpMatch? m;

  // Music controls first ("next song" isn't a question).
  if (RegExp(r'^(pause|stop)( the| my)? (music|song|playback|track|audio)$|^pause$').hasMatch(s)) return const MediaIntent('pause');
  if (RegExp(r'^(resume|unpause|continue)( the| my)?( music| song| playback)?$').hasMatch(s)) return const MediaIntent('play');
  if (RegExp(r'^(next|skip)( this)?( song| track)?$|^(play )?(the )?next (song|track)$').hasMatch(s)) return const MediaIntent('next');
  if (RegExp(r'^(previous|last|go back a)( song| track)$|^play (the )?previous (song|track)$').hasMatch(s)) return const MediaIntent('previous');

  final rem = _reminderParts(s);
  if (rem != null) {
    final (what, at) = rem;
    final secs = at.startsWith('in ') ? parseDuration(at) : 0;
    if (secs > 0) return ReminderIntent(what, clock.add(Duration(seconds: secs)), relative: true);
    final c = parseClock(at) ?? (at.startsWith('tonight') ? (hour: 20, minute: 0, fixed: true) : at.startsWith('tomorrow') ? (hour: 9, minute: 0, fixed: true) : null);
    if (c != null) return ReminderIntent(what, nextAt(c, clock, tomorrow: at.contains('tomorrow')));
  }

  if (s.contains('timer')) {
    final secs = parseDuration(s);
    if (secs > 0 && RegExp(r'^((set|start|make|create) )?(a |an )?(.+ )?timer\b|^timer for').hasMatch(s)) {
      final named = RegExp(r' (?:called|named) ([a-z ]+)$').firstMatch(s);
      return TimerIntent(secs, named?[1]?.trim() ?? '');
    }
  }

  if ((m = RegExp(r'^(?:(?:set|make|create) (?:an |a |my )?alarm|alarm|wake me up|wake me) (?:for |at )?(.+)$').firstMatch(s)) != null) {
    final inSecs = m![1]!.startsWith('in ') ? parseDuration(m[1]!) : 0;
    if (inSecs > 0) {
      final at = clock.add(Duration(seconds: inSecs));
      return AlarmIntent(at.hour, at.minute);
    }
    final c = parseClock(m[1]!);
    if (c != null) {
      final at = nextAt(c, clock, tomorrow: m[1]!.contains('tomorrow'));
      final label = RegExp(r'(?:called|named|labeled|to) ([a-z ]+)$').firstMatch(m[1]!)?.group(1)?.trim() ?? '';
      return AlarmIntent(at.hour, at.minute, label);
    }
  }

  if ((m = RegExp(r'^(?:take|make|add|write|create|save)(?: a| an| new)? note(?: that| saying| to say|:)? (.+)$').firstMatch(s)) != null ||
      (m = RegExp(r'^(?:note|note down|jot down|remember) (?:that )?(.+)$').firstMatch(s)) != null) {
    return NoteIntent(m![1]!.trim());
  }

  if ((m = RegExp(r'^(?:call|phone|ring|dial) (.+?)(?: on (?:his|her|their|the) (?:mobile|cell|phone))?(?: for me)?$').firstMatch(s)) != null) {
    return CallIntent(m![1]!.trim());
  }

  const verb = r'(?:send (?:a )?(?:text|message|sms|text message) to|text|message|sms|send (?:a )?text to)';
  if ((m = RegExp('^$verb (.+?) (?:saying|that says|that|to say|telling them) (.+)\$').firstMatch(s)) != null) return TextIntent(m![1]!.trim(), m[2]!.trim());
  if ((m = RegExp('^$verb (.+)\$').firstMatch(s)) != null) return TextIntent(null, m![1]!.trim());

  if ((m = RegExp(r'^(?:navigate|drive|take me|directions|get directions|give me directions|show me the way|how do i get|route me)(?: to)? (.+)$').firstMatch(s)) != null) {
    return NavigateIntent(m![1]!.replaceFirst(RegExp(r'^the '), '').trim());
  }

  if ((m = RegExp('^play (.+?)(?: on $_apps)?\$').firstMatch(s)) != null) {
    final q = m![1]!.trim();
    final generic = RegExp(r'^(some |my )?(music|songs|something)$').hasMatch(q);
    return PlayIntent(generic ? '' : q, m[2]);
  }
  if ((m = RegExp('^(?:open|launch|start) $_apps\$').firstMatch(s)) != null) return OpenAppIntent(m![1]!);

  if ((m = RegExp(r'^(?:open|launch|start|run) (?:the |my )?(.+?)(?: app)?( on (?:my|the|this) phone)?$').firstMatch(s)) != null) {
    return OpenAppIntent(m![1]!.trim(), onPhone: m[2] != null);
  }

  if (RegExp(r"^(what time is it|what'?s the time|what is the time|time|tell me the time|what time it is)( now| right now)?$").hasMatch(s)) return const FactIntent('time');
  if (RegExp(r"^(what'?s|what is) (the date|today'?s date)( today)?$|^what day is (it|today)$|^(the )?date$").hasMatch(s)) return const FactIntent('date');
  final n = _calc(s.replaceAll("'", ' ').replaceAll(RegExp(r'\s+'), ' '));
  if (n != null) return FactIntent('math', n);
  return AskIntent(s);
}
