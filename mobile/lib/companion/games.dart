// Phone camera games against CRT Bot: rock paper scissors, Simon says (hand signs) and "show me N fingers". The
// rules are ported from the PC (src/lib/camera/games/rps.ts and simon.ts); the game flow is a small clocked state
// machine (no camera, no widgets) so tests drive it with fake hands and times. Each game says which CRT Bot clip
// to play (the same animations as the PC: countdown, rps_rock…, windance, soreloser, tiegame, simonpoint, trophy).
import 'dart:math' as math;

import 'signs.dart';

// ---------------------------------------------------------------- rock paper scissors (rps.ts)

const moves = [Rps.rock, Rps.paper, Rps.scissors];
const _beats = {Rps.rock: Rps.scissors, Rps.paper: Rps.rock, Rps.scissors: Rps.paper};

/// The move that beats [m].
Rps counter(Rps m) => moves.firstWhere((x) => _beats[x] == m);

/// 'win' when [a] beats [b].
String judge(Rps a, Rps b) => a == b ? 'tie' : (_beats[a] == b ? 'win' : 'lose');

/// What you will probably throw next, from what usually followed your last throw (and your favorite overall).
Rps? predict(List<Rps> history) {
  if (history.length < 3) return null;
  final last = history.last;
  final after = <Rps, int>{}, all = <Rps, int>{};
  for (var i = 0; i < history.length; i++) {
    all[history[i]] = (all[history[i]] ?? 0) + 1;
    if (i > 0 && history[i - 1] == last) after[history[i]] = (after[history[i]] ?? 0) + 1;
  }
  MapEntry<Rps, int>? top(Map<Rps, int> m) => m.isEmpty ? null : (m.entries.toList()..sort((a, b) => b.value.compareTo(a.value))).first;
  final a = top(after);
  if (a != null && a.value >= 2) return a.key;
  final b = top(all);
  return b != null && b.value / history.length > 0.4 ? b.key : null;
}

enum RpsBrain { fair, smart, cheeky }

/// His throw. [yours] is known only to the cheeky brain when it peeks.
({Rps move, bool peeked}) pickMove(RpsBrain brain, List<Rps> history, double Function() rnd, [Rps? yours]) {
  final random = moves[(rnd() * 3).floor() % 3];
  if (brain == RpsBrain.cheeky && yours != null && rnd() < 0.25) return (move: counter(yours), peeked: true);
  if (brain == RpsBrain.smart) {
    final p = predict(history);
    if (p != null && rnd() < 0.75) return (move: counter(p), peeked: false);
  }
  return (move: random, peeked: false);
}

const countdown = [(word: 'Rock…', at: 0), (word: 'Paper…', at: 700), (word: 'Scissors…', at: 1400), (word: 'Shoot!', at: 2100)];
const shootAt = 2100;
const readMs = 1200;
const resultMs = 2600;

/// One frame of a game for the screen: the big line, the score, CRT Bot's clip and whether it's over.
class GameView {
  final String line, score, clip;
  final bool over;
  const GameView(this.line, this.score, this.clip, {this.over = false});
}

/// Best of five against CRT Bot. Call [tick] with the time and the sign the camera sees.
class RpsGame {
  final RpsBrain brain;
  final double Function() rnd;
  final int to;
  int me = 0, him = 0;
  final history = <Rps>[];
  int _start = -1;
  String _phase = 'ready';
  Rps? _yours, _his;
  String _result = '', _note = '';
  final _votes = <Rps, int>{};

  RpsGame({this.brain = RpsBrain.fair, double Function()? rnd, this.to = 3}) : rnd = rnd ?? math.Random().nextDouble;

  String get phase => _phase;

  void start(int now) {
    _start = now;
    _phase = 'count';
    _votes.clear();
    _yours = _his = null;
    _note = '';
  }

  GameView tick(int now, Sign? sign) {
    final t = now - _start;
    final score = 'You $me · CRT Bot $him';
    switch (_phase) {
      case 'ready':
        return GameView('Show your hand to the camera, then tap Play.', score, 'idle');
      case 'count':
        if (t < shootAt) return GameView(countdown.lastWhere((c) => t >= c.at).word, score, 'countdown');
        _phase = 'read';
        return tick(now, sign);
      case 'read':
        final r = sign == null ? null : rpsOf(sign);
        if (r != null) _votes[r] = (_votes[r] ?? 0) + (t > shootAt + 300 ? 2 : 1);
        if (t < shootAt + readMs) return GameView('Shoot!', score, 'countdown');
        _yours = _votes.isEmpty ? null : (_votes.entries.toList()..sort((a, b) => b.value.compareTo(a.value))).first.key;
        final pick = pickMove(brain, history, rnd, _yours);
        _his = pick.move;
        if (_yours == null) {
          _result = 'none';
          _note = "I didn't see a throw. Fist, open hand or a V!";
        } else {
          history.add(_yours!);
          _result = judge(_yours!, _his!);
          if (_result == 'win') me++;
          if (_result == 'lose') him++;
          _note = pick.peeked ? ' (I peeked. Sorry!)' : '';
        }
        _phase = 'result';
        _start = now - shootAt - readMs;
        return tick(now, sign);
      case 'result':
        final over = me >= to || him >= to;
        final his = _his!.name;
        final line = switch (_result) {
          'win' => 'You threw ${_yours!.name}, I threw $his. You win this one!$_note',
          'lose' => 'You threw ${_yours!.name}, I threw $his. I win!$_note',
          'tie' => 'We both threw $his. Tie!',
          _ => _note,
        };
        final clip = t < shootAt + readMs + 900 ? 'rps_$his' : switch (_result) { 'win' => 'soreloser', 'lose' => 'windance', 'tie' => 'tiegame', _ => 'shrug' };
        if (t >= shootAt + readMs + resultMs) {
          if (over) {
            _phase = 'over';
            return tick(now, sign);
          }
          start(now);
          return tick(now, sign);
        }
        return GameView(line, 'You $me · CRT Bot $him', clip);
      default:
        final won = me > him;
        return GameView(won ? 'You won the match $me to $him! 🏆' : 'I won the match $him to $me!', 'You $me · CRT Bot $him', won ? 'trophy' : 'victory', over: true);
    }
  }
}

// ---------------------------------------------------------------- Simon says (simon.ts, hand signs only)

class Act {
  final Sign sign;
  final String say;
  const Act(this.sign, this.say);
}

const acts = [
  Act(Sign.thumbsUp, 'give a thumbs up'),
  Act(Sign.peace, 'make a peace sign'),
  Act(Sign.palm, 'show an open hand'),
  Act(Sign.fist, 'make a fist'),
  Act(Sign.point, 'point a finger'),
  Act(Sign.ok, 'make an OK sign'),
  Act(Sign.rockOn, 'make the rock-on sign'),
];

enum SimonLevel { easy, normal, hard }

const levels = {
  SimonLevel.easy: (trap: 0.2, ms: 6000, maxSteps: 1, growEvery: 0),
  SimonLevel.normal: (trap: 0.3, ms: 4500, maxSteps: 2, growEvery: 5),
  SimonLevel.hard: (trap: 0.35, ms: 3200, maxSteps: 3, growEvery: 3),
};

class Round {
  final bool simon;
  final List<Act> acts;
  final int ms;
  final String text;
  const Round(this.simon, this.acts, this.ms, this.text);
}

/// The next order. Rounds get faster and (normal, hard) longer as you go.
Round nextRound(SimonLevel level, int round, double Function() rnd) {
  final l = levels[level]!;
  final steps = l.growEvery > 0 ? math.min(l.maxSteps, 1 + round ~/ l.growEvery) : 1;
  final list = <Act>[];
  while (list.length < steps) {
    final a = acts[(rnd() * acts.length).floor() % acts.length];
    if (!list.contains(a)) list.add(a);
  }
  final simon = round == 0 || rnd() >= l.trap;
  final ms = math.max(1800, (l.ms * math.pow(0.97, round)).round()) * steps;
  final body = list.map((a) => a.say).join(', then ');
  return Round(simon, list, ms, simon ? 'Simon says $body!' : '${body[0].toUpperCase()}${body.substring(1)}!');
}

/// How a round went from the signs you made in order. A trap is passed by doing nothing.
String checkRound(Round r, List<Sign> done) {
  if (!r.simon) return done.any((d) => r.acts.any((a) => a.sign == d)) ? 'fail' : 'pass';
  var i = 0;
  for (final d in done) {
    if (i < r.acts.length && r.acts[i].sign == d) i++;
  }
  return i >= r.acts.length ? 'pass' : 'fail';
}

/// A round can end early: every step done (Simon says), or the trap sign made.
bool decidedEarly(Round r, List<Sign> done) => r.simon ? checkRound(r, done) == 'pass' : done.any((d) => r.acts.any((a) => a.sign == d));

/// Simon says with three lives. [tick] takes the newly settled sign (null when none settled this picture).
class SimonGame {
  final SimonLevel level;
  final double Function() rnd;
  int round = 0, lives = 3, score = 0;
  Round? current;
  final done = <Sign>[];
  int _at = 0;
  String _phase = 'ready', _verdict = '';

  SimonGame({this.level = SimonLevel.normal, double Function()? rnd}) : rnd = rnd ?? math.Random().nextDouble;

  String get phase => _phase;

  void start(int now) {
    current = nextRound(level, round, rnd);
    done.clear();
    _at = now;
    _phase = 'watch';
  }

  GameView tick(int now, Sign? settled) {
    final score_ = 'Score $score · ${'♥' * lives}';
    final r = current;
    switch (_phase) {
      case 'ready':
        return GameView('Only do it when Simon says! Tap Play.', score_, 'idle');
      case 'watch':
        if (settled != null) done.add(settled);
        if (now - _at < r!.ms && !decidedEarly(r, done)) return GameView(r.text, score_, 'simonpoint');
        final ok = checkRound(r, done) == 'pass';
        if (ok) {
          score++;
        } else {
          lives--;
        }
        _verdict = ok ? (r.simon ? 'Nice!' : "Ha, you didn't fall for it!") : (r.simon ? 'Too slow, or not quite!' : "Simon didn't say!");
        _phase = 'result';
        _at = now;
        round++;
        return tick(now, null);
      case 'result':
        if (now - _at >= 1800) {
          if (lives <= 0) {
            _phase = 'over';
            return tick(now, null);
          } else {
            start(now);
            return tick(now, null);
          }
        }
        return GameView(_verdict, 'Score $score · ${'♥' * lives}', _verdict.startsWith('Nice') || _verdict.startsWith('Ha') ? 'thumbsup' : 'facepalm');
      default:
        return GameView('Game over! You scored $score.', 'Score $score', score >= 5 ? 'clap' : 'shrug', over: true);
    }
  }
}

// ---------------------------------------------------------------- show me N fingers

/// "Show me 3 fingers": hold the count for [holdMs] within [roundMs]. Ten rounds.
class FingerGame {
  final double Function() rnd;
  final int rounds, holdMs, roundMs;
  int round = 0, score = 0, target = 1;
  int _at = 0, _heldSince = -1;
  String _phase = 'ready', _verdict = '';

  FingerGame({double Function()? rnd, this.rounds = 10, this.holdMs = 600, this.roundMs = 6000}) : rnd = rnd ?? math.Random().nextDouble;

  String get phase => _phase;

  void start(int now) {
    target = 1 + (rnd() * 5).floor() % 5;
    _at = now;
    _heldSince = -1;
    _phase = 'watch';
  }

  /// [count] is the fingers seen in this picture (null: no hand).
  GameView tick(int now, int? count) {
    final s = 'Round ${math.min(round + 1, rounds)} of $rounds · Score $score';
    switch (_phase) {
      case 'ready':
        return GameView('Hold up as many fingers as I ask. Tap Play.', s, 'idle');
      case 'watch':
        if (count == target) {
          if (_heldSince < 0) _heldSince = now;
        } else {
          _heldSince = -1;
        }
        final got = _heldSince >= 0 && now - _heldSince >= holdMs;
        if (!got && now - _at < roundMs) return GameView('Show me $target finger${target == 1 ? '' : 's'}!', s, 'pointing');
        if (got) score++;
        _verdict = got ? 'Yes, $target!' : 'Time! That was $target.';
        round++;
        _phase = 'result';
        _at = now;
        return tick(now, count);
      case 'result':
        if (now - _at >= 1400) {
          if (round >= rounds) {
            _phase = 'over';
            return tick(now, null);
          } else {
            start(now);
            return tick(now, null);
          }
        }
        return GameView(_verdict, s, _verdict.startsWith('Yes') ? 'thumbsup' : 'shrug');
      default:
        return GameView('You got $score of $rounds!', 'Score $score', score >= 7 ? 'trophy' : 'clap', over: true);
    }
  }
}
