// Phone voice update: "Hey Omnex" text checks, with no audio and no plugins (tested in voice_test.dart).
// The phone's own speech model turns a short burst of speech into text; this decides whether it was the
// wake phrase. Speech models spell the name many ways ("hay omnax", "om necks", "o next"), so the
// check is fuzzy, like the desktop's matchWake in src/lib/voice/text.ts.

String normalizeSpeech(String s) => s.toLowerCase().replaceAll(RegExp(r"['\u2019`]"), '').replaceAll(RegExp(r'[^a-z0-9]+'), ' ').trim();

int levenshtein(String a, String b) {
  if (a == b) return 0;
  if (a.isEmpty) return b.length;
  if (b.isEmpty) return a.length;
  var prev = List<int>.generate(b.length + 1, (i) => i);
  for (var i = 1; i <= a.length; i++) {
    final cur = List<int>.filled(b.length + 1, 0)..[0] = i;
    for (var j = 1; j <= b.length; j++) {
      final cost = a.codeUnitAt(i - 1) == b.codeUnitAt(j - 1) ? 0 : 1;
      cur[j] = [prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost].reduce((x, y) => x < y ? x : y);
    }
    prev = cur;
  }
  return prev[b.length];
}

double similarity(String a, String b) {
  final n = a.length > b.length ? a.length : b.length;
  return n == 0 ? 1 : 1 - levenshtein(a, b) / n;
}

const greetings = {'hey', 'hay', 'hei', 'hi', 'hello', 'ok', 'okay', 'k', 'y', 'yo', 'a', 'eh'};

/// "cks", "ks" and "x" sound the same; so do "hay"/"hey".
String foldSounds(String s) => s.replaceAll('cks', 'x').replaceAll('ks', 'x').replaceAll(RegExp(r'^(hay|hei|hi)'), 'hey');

class WakeMatch {
  final bool matched;
  /// What was said after the wake phrase ("open notes").
  final String rest;
  final double score;
  const WakeMatch(this.matched, this.rest, this.score);
  static const none = WakeMatch(false, '', 0);
}

/// Fuzzy wake check. [phrase] is the owner's wake phrase ("Hey Omnex").
WakeMatch matchWake(String heard, {String phrase = 'Hey Omnex'}) {
  final want = normalizeSpeech(phrase).split(' ').where((w) => w.isNotEmpty).toList();
  final toks = normalizeSpeech(heard).split(' ').where((w) => w.isNotEmpty).toList();
  if (want.isEmpty || toks.isEmpty) return WakeMatch.none;
  final full = foldSounds(want.join());
  final nameStart = want.indexWhere((w) => !greetings.contains(w));
  final name = foldSounds(nameStart < 0 ? want.join() : want.sublist(nameStart).join());
  double best = 0;
  var end = -1;
  // The phrase must start within the first few words (speech models add a stray word or two).
  for (var s = 0; s < toks.length && s < 4; s++) {
    for (var len = 1; len <= want.length + 2 && s + len <= toks.length; len++) {
      final cand = foldSounds(toks.sublist(s, s + len).join());
      var score = 0.0;
      final sf = similarity(cand, full);
      if (sf >= 0.75) score = sf;
      // After a greeting the name may be a little further off ("hay o next"); alone it must be close.
      final greeted = s > 0 && greetings.contains(toks[s - 1]);
      final sn = similarity(cand, name);
      if (name != full && name.length >= 4 && (greeted ? sn >= 0.6 : (s == 0 && sn >= 0.8))) score = score > sn ? score : sn - 0.001;
      if (score > best) {
        best = score;
        end = s + len;
      }
    }
  }
  if (end < 0) return WakeMatch.none;
  return WakeMatch(true, toks.sublist(end).join(' '), best);
}

/// A spoken answer to "Say confirm or cancel": 'yes', 'no' or null (unclear).
String? confirmReply(String heard) {
  final t = normalizeSpeech(heard);
  if (t.isEmpty) return null;
  if (RegExp(r'\b(cancel|no|nope|stop|dont|do not|never mind|nevermind|abort)\b').hasMatch(t)) return 'no';
  if (RegExp(r'\b(confirm|confirmed|yes|yeah|yep|sure|ok|okay|do it|go ahead|go|affirmative|please do)\b').hasMatch(t)) return 'yes';
  return null;
}
