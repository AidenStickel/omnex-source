// Phone voice 9.5: "Hey Omnex" trained on the owner (wake_profile.dart), measured on recorded clips.
// test/fixtures/wake_samples.json: 27 Kokoro voices (US and UK, women and men) saying "Hey Omnex" at five
// speeds, clean and with room noise at 20, 15 and 10 dB, plus one-breath commands and 30 near-miss phrases
// ("hey honey", "on next Monday", "I bought an omelette"…) from every voice. Each clip was transcribed
// exactly like the phone does it, by the same 20M streaming model: `text` the old way (silence first),
// `primed` with the warm-up clip (voice_route.dart primedSuffix). Made by tool/wake_samples.py.
import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:omnex_mobile/voice_wake.dart';
import 'package:omnex_mobile/wake_profile.dart';

class Clip {
  final String speaker, kind, phrase, text, primed;
  Clip(Map<String, dynamic> m)
      : speaker = m['speaker'] as String,
        kind = m['kind'] as String,
        phrase = m['phrase'] as String,
        text = m['text'] as String,
        primed = m['primed'] as String;
  bool get positive => kind != 'negative';
}

/// Misses (positives not woken) and false wakes (negatives woken), as fractions.
({double miss, double fake, int pos, int neg}) rates(List<Clip> pos, List<Clip> neg, bool Function(Clip) wakes) {
  final miss = pos.where((c) => !wakes(c)).length;
  final fake = neg.where(wakes).length;
  return (miss: miss / pos.length, fake: fake / neg.length, pos: pos.length, neg: neg.length);
}

String pct(double x) => '${(x * 100).toStringAsFixed(1)}%';

void main() {
  group('training', () {
    test('ten good takes make a profile with the owner\'s spellings', () {
      final heard = ['HAY OMNEX', 'HAY OMNAX', 'HEY OMNIX', 'HAY OMNEX', 'A OMNEX', 'HAY OM NEX', 'HEY OMNEX', 'HAY OMNECKS', 'HAY OMNIX', 'HAY OMNAX'];
      final r = enrollWake(heard);
      expect(r.profile, isNotNull);
      expect(r.good, 10);
      final p = r.profile!;
      expect(p.templates, contains('heyomnex'));
      expect(p.threshold, inInclusiveRange(0.72, 0.9));
      expect(p.match('HAY OMNAX OPEN NOTES').matched, isTrue);
      expect(p.match('HAY OMNAX OPEN NOTES').rest, 'open notes');
      expect(p.match('I BOUGHT AN OMELET').matched, isFalse);
      expect(p.match('HAY HONEY').matched, isFalse);
      expect(WakeProfile.fromJson(jsonEncode(p.toJson()))!.templates, p.templates);
    });
    test('too many takes that are not the phrase: try again', () {
      final r = enrollWake(['HAY OMNEX', 'HAY OMNEX', 'THE WEATHER IS NICE', '', 'COUGH', 'HELLO THERE', 'HAY OMNEX', 'YES', 'NO', 'MAYBE']);
      expect(r.profile, isNull);
      expect(r.message, contains('Try again'));
    });
    test('a damaged saved profile is ignored', () {
      expect(WakeProfile.fromJson('nope'), isNull);
      expect(WakeProfile.fromJson('{"phrase":"x","templates":[],"threshold":0.8,"takes":10}'), isNull);
      expect(wakeCheck('hey omnex', null).matched, isTrue, reason: 'untrained: the general check');
    });
  });

  group('measured on recorded clips', () {
    final file = File('test/fixtures/wake_samples.json');
    final clips = [for (final m in jsonDecode(file.readAsStringSync()) as List) Clip(m as Map<String, dynamic>)];
    final negatives = clips.where((c) => !c.positive).toList();
    final speakers = clips.map((c) => c.speaker).toSet().toList();

    test('the fixture covers many voices and near misses', () {
      expect(speakers.length, greaterThanOrEqualTo(20));
      expect(negatives.length, greaterThanOrEqualTo(500));
    });

    test('warm-up clip + training: fewer misses and fewer false wakes', () {
      final pos = clips.where((c) => c.positive).toList();
      final before = rates(pos, negatives, (c) => matchWake(c.text).matched);
      final primed = rates(pos, negatives, (c) => matchWake(c.primed).matched);
      // Training per voice: 10 of its "Hey Omnex" takes, tested on its other takes and on every near miss.
      var miss = 0, fake = 0, posN = 0, negN = 0;
      var thresholds = <double>[];
      var untrained = 0;
      for (final s in speakers) {
        final wake = clips.where((c) => c.speaker == s && c.kind == 'wake').toList();
        final train = [for (var i = 0; i < wake.length; i += 2) wake[i]].take(enrollTakes).toList();
        final test = [...wake.where((c) => !train.contains(c)), ...clips.where((c) => c.speaker == s && c.kind == 'breath')];
        final p = enrollWake([for (final c in train) c.primed]).profile;
        // Training that didn't take (the app asks to try again) leaves the general check in use.
        if (p == null) untrained++;
        if (p != null) thresholds.add(p.threshold);
        final r = rates(test, negatives, (c) => wakeCheck(c.primed, p).matched);
        miss += (r.miss * r.pos).round();
        posN += r.pos;
        fake += (r.fake * r.neg).round();
        negN += r.neg;
      }
      final trained = (miss: miss / posN, fake: fake / negN);
      // ignore: avoid_print
      print('wake check on ${pos.length} "Hey Omnex" clips and ${negatives.length} near misses (${speakers.length} voices):\n'
          '  before (silence first, general check): missed ${pct(before.miss)}, false wakes ${pct(before.fake)}\n'
          '  warm-up clip, general check:          missed ${pct(primed.miss)}, false wakes ${pct(primed.fake)}\n'
          '  warm-up clip, trained on the voice:   missed ${pct(trained.miss)}, false wakes ${pct(trained.fake)} '
          '(${speakers.length - untrained} of ${speakers.length} voices trained, thresholds ${thresholds.reduce((a, b) => a < b ? a : b).toStringAsFixed(2)}-${thresholds.reduce((a, b) => a > b ? a : b).toStringAsFixed(2)})');
      expect(primed.miss, lessThan(before.miss));
      expect(trained.miss, lessThan(primed.miss * 0.7), reason: 'training cuts misses by at least 30%');
      expect(trained.fake, lessThan(before.fake * 0.6), reason: 'and false wakes by at least 40%');
    });

    test('one-breath commands keep what came after the phrase', () {
      var woke = 0, kept = 0;
      for (final s in speakers) {
        final wake = clips.where((c) => c.speaker == s && c.kind == 'wake').toList();
        final p = enrollWake([for (var i = 0; i < wake.length; i += 2) wake[i].primed].take(enrollTakes).toList()).profile;
        for (final c in clips.where((c) => c.speaker == s && c.kind == 'breath')) {
          final m = wakeCheck(c.primed, p);
          if (!m.matched) continue;
          woke++;
          final last = c.phrase.toLowerCase().split(' ').last;
          if (m.rest.split(' ').any((w) => similarity(w, last) >= 0.5)) kept++;
        }
      }
      expect(kept / woke, greaterThan(0.8));
    });
  });
}
