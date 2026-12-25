// Phone voice 9.5: "Hey Omnex" trained on the owner's voice. The owner says the phrase 10 times; the
// phone's speech model writes down how it hears each one ("hay omnex", "a om necks", ...). Those spellings
// become the owner's templates, and the match threshold is set from how alike the 10 takes are (each
// take checked against the other nine). Wake checks then compare what was heard with the owner's own
// templates instead of one fixed spelling: fewer misses for the owner's accent, and a stricter
// threshold, so fewer false wakes. Pure (tested in wake_profile_test.dart, with the numbers measured on
// recorded clips in test/fixtures/wake_samples.json).
import 'dart:convert';

import 'voice_wake.dart';

/// Takes needed before the phone trusts a profile.
const enrollTakes = 10;
const minGoodTakes = 8;

/// How the speech model writes the greeting ("he", "hay", "a"…): all count as "hey".
const _greetingSpellings = {'he', 'hay', 'hey', 'hei', 'hi', 'a', 'ay', 'eh', 'pay', 'hair', 'hate', 'hat', 'y'};

List<String> _words(String s) => normalizeSpeech(s).split(' ').where((w) => w.isNotEmpty).toList();
String _fold(List<String> w) => foldSounds([for (final (i, x) in w.indexed) i == 0 && _greetingSpellings.contains(x) ? 'hey' : x].join());

/// Phrases that sound like "Hey Omnex" to the phone's speech model but aren't (measured on the clips in
/// test/fixtures/wake_samples.json). A heard phrase closer to one of these than to the owner's own takes
/// doesn't wake the phone.
final confusables = [for (final p in ['hey next', 'hey im next', 'hey tom next', 'hey come next', 'hey on next', 'hey honey', 'hey man next', 'hey omelette', 'hey alexa', 'hey siri', 'hey nick', 'hey max', 'hey alex', 'hey mona', 'hey omar']) _fold(p.split(' '))];

class WakeProfile {
  final String phrase;
  /// How the speech model heard the owner (sounds folded, no spaces).
  final List<String> templates;
  final double threshold;
  final int takes;

  const WakeProfile({required this.phrase, required this.templates, required this.threshold, required this.takes});

  int get _maxWords => 4;

  /// Whether [heard] starts with the owner's wake phrase, and what came after it.
  WakeMatch match(String heard) {
    final toks = _words(heard);
    if (toks.isEmpty || templates.isEmpty) return WakeMatch.none;
    var best = 0.0, end = -1;
    var bestCand = '';
    // The phrase starts within the first few words (the model adds a stray sound or two).
    for (var s = 0; s < toks.length && s < 3; s++) {
      for (var len = 1; len <= _maxWords && s + len <= toks.length; len++) {
        final cand = _fold(toks.sublist(s, s + len));
        if (cand.length < 4) continue;
        for (final t in templates) {
          final sc = similarity(cand, t);
          if (sc > best || (sc == best && s + len > end)) {
            best = sc;
            end = s + len;
            bestCand = cand;
          }
        }
      }
    }
    if (best < threshold) return WakeMatch.none;
    // Closer to a known sound-alike than to the owner's takes: not the wake phrase.
    for (final c in confusables) {
      if (!templates.contains(c) && similarity(bestCand, c) > best) return WakeMatch.none;
    }
    return WakeMatch(true, toks.sublist(end).join(' '), best);
  }

  Map<String, dynamic> toJson() => {'phrase': phrase, 'templates': templates, 'threshold': threshold, 'takes': takes, 'v': 1};

  static WakeProfile? fromJson(String? raw) {
    if (raw == null || raw.isEmpty) return null;
    try {
      final v = jsonDecode(raw) as Map<String, dynamic>;
      final t = [for (final x in v['templates'] as List) x as String];
      final th = (v['threshold'] as num).toDouble();
      if (t.isEmpty || th < 0.5 || th > 1) return null;
      return WakeProfile(phrase: v['phrase'] as String, templates: t, threshold: th, takes: (v['takes'] as num).toInt());
    } catch (_) {
      return null;
    }
  }
}

/// The result of training: a profile, or why not.
class Enrollment {
  final WakeProfile? profile;
  final int good;
  final String message;
  const Enrollment(this.profile, this.good, this.message);
}

/// The phrase as the model writes it with no greeting confusion ("heyomnex").
String canonical(String phrase) => _fold(_words(phrase));

/// Builds the owner's profile from what the speech model heard on each take.
Enrollment enrollWake(List<String> heard, {String phrase = 'Hey Omnex'}) {
  final canon = canonical(phrase);
  // The part of each take that is the phrase: the best 1-4 word window near the start.
  final takes = <String>[];
  final cands = <(String, double)>[];
  for (final h in heard) {
    final toks = _words(h);
    String? bestCand;
    var bestScore = 0.0;
    for (var s = 0; s < toks.length && s < 3; s++) {
      for (var len = 1; len <= 4 && s + len <= toks.length; len++) {
        final c = _fold(toks.sublist(s, s + len));
        final sc = similarity(c, canon);
        if (c.length >= 4 && sc > bestScore) {
          bestScore = sc;
          bestCand = c;
        }
      }
    }
    if (bestCand != null) cands.add((bestCand, bestScore));
  }
  // A take that sounds nothing like the phrase or like the owner's other takes (a cough, someone else
  // talking) is left out.
  for (final (c, sc) in cands) {
    final alike = cands.where((o) => !identical(o.$1, c) && similarity(o.$1, c) >= 0.6).length;
    if (sc >= 0.45 || alike >= 3) takes.add(c);
  }
  if (takes.length < minGoodTakes) {
    return Enrollment(null, takes.length, 'Only ${takes.length} of ${heard.length} takes sounded like “$phrase”. Try again somewhere quiet, holding the phone as usual.');
  }
  final templates = {canon, ...takes}.toList();
  // Each take against all the others (and the written phrase): how close the owner's takes are.
  final loo = <double>[];
  for (var i = 0; i < takes.length; i++) {
    var best = similarity(takes[i], canon);
    for (var j = 0; j < takes.length; j++) {
      if (j != i) best = best > similarity(takes[i], takes[j]) ? best : similarity(takes[i], takes[j]);
    }
    loo.add(best);
  }
  loo.sort();
  // The second-lowest take (one odd take is allowed), less a margin, kept between 0.72 and 0.9.
  final threshold = (loo[1] - 0.06).clamp(0.7, 0.86).toDouble();
  final p = WakeProfile(phrase: phrase, templates: templates, threshold: double.parse(threshold.toStringAsFixed(3)), takes: takes.length);
  return Enrollment(p, takes.length, 'Trained on ${takes.length} takes (${templates.length - 1} ways the phone hears you). Wake checks now use your voice.');
}

/// The check the phone uses: the owner's profile when trained, else the general fuzzy match.
WakeMatch wakeCheck(String heard, WakeProfile? profile, {String phrase = 'Hey Omnex'}) => profile?.match(heard) ?? matchWake(heard, phrase: phrase);
