// CRT Bot's camera games on the phone: the rules ported from the PC (rps.ts, simon.ts) and each game's flow, driven
// with fake times and signs (no camera).
import 'package:flutter_test/flutter_test.dart';
import 'package:omnex_mobile/companion/games.dart';
import 'package:omnex_mobile/companion/signs.dart';

double Function() seq(List<double> v) {
  var i = 0;
  return () => v[i++ % v.length];
}

void main() {
  group('rock paper scissors rules', () {
    test('who beats whom', () {
      expect(judge(Rps.rock, Rps.scissors), 'win');
      expect(judge(Rps.rock, Rps.paper), 'lose');
      expect(judge(Rps.paper, Rps.paper), 'tie');
      expect(counter(Rps.rock), Rps.paper);
      expect(counter(Rps.scissors), Rps.rock);
    });

    test('the smart brain learns your habit, the cheeky one sometimes peeks', () {
      expect(predict([Rps.rock, Rps.rock]), isNull, reason: 'too few throws');
      expect(predict([Rps.rock, Rps.paper, Rps.rock, Rps.paper, Rps.rock]), Rps.paper, reason: 'paper follows rock');
      final smart = pickMove(RpsBrain.smart, [Rps.rock, Rps.paper, Rps.rock, Rps.paper, Rps.rock], seq([0.1]));
      expect(smart.move, Rps.scissors, reason: 'beats the predicted paper');
      final peek = pickMove(RpsBrain.cheeky, const [], seq([0.0, 0.1]), Rps.rock);
      expect(peek.peeked, isTrue);
      expect(peek.move, Rps.paper);
      expect(pickMove(RpsBrain.fair, const [], seq([0.5])).peeked, isFalse);
    });

    test('a match: countdown, your throw at "shoot", his answer, first to 3', () {
      // His throws: always rock (fair brain, random 0.0).
      final g = RpsGame(rnd: seq([0.0]));
      expect(g.tick(0, null).clip, 'idle');
      var now = 0;
      for (var round = 0; round < 3; round++) {
        g.start(now);
        expect(g.tick(now + 100, Sign.fist).line, 'Rock…');
        expect(g.tick(now + 800, Sign.fist).line, 'Paper…');
        expect(g.tick(now + 1500, null).clip, 'countdown');
        // You throw paper after "shoot".
        for (var t = shootAt; t < shootAt + readMs; t += 100) {
          g.tick(now + t, Sign.palm);
        }
        final v = g.tick(now + shootAt + readMs, Sign.palm);
        expect(v.line, startsWith('You threw paper, I threw rock. You win'));
        expect(v.clip, 'rps_rock', reason: 'he shows his throw first');
        expect(g.tick(now + shootAt + readMs + 1000, null).clip, 'soreloser');
        now += shootAt + readMs + resultMs;
        g.tick(now, null);
      }
      expect(g.me, 3);
      final end = g.tick(now + 10, null);
      expect(end.over, isTrue);
      expect(end.clip, 'trophy');
      expect(end.line, contains('You won the match 3 to 0'));
    });

    test('no hand at "shoot" is no throw', () {
      final g = RpsGame(rnd: seq([0.0]));
      g.start(0);
      final v = g.tick(shootAt + readMs, null);
      expect(v.line, contains("I didn't see a throw"));
      expect(g.me + g.him, 0);
    });
  });

  group('Simon says', () {
    test('orders, traps and checking', () {
      final r = nextRound(SimonLevel.easy, 0, seq([0.0]));
      expect(r.simon, isTrue, reason: 'the first order is always a real one');
      expect(r.text, 'Simon says give a thumbs up!');
      expect(checkRound(r, [Sign.thumbsUp]), 'pass');
      expect(checkRound(r, [Sign.fist]), 'fail');
      final trap = Round(false, const [Act(Sign.fist, 'make a fist')], 4000, 'Make a fist!');
      expect(checkRound(trap, []), 'pass', reason: 'a trap is passed by doing nothing');
      expect(checkRound(trap, [Sign.fist]), 'fail');
      expect(decidedEarly(trap, [Sign.fist]), isTrue);
      final hard = nextRound(SimonLevel.hard, 9, seq([0.1, 0.5, 0.9, 0.6]));
      expect(hard.acts.length, 3, reason: 'hard rounds grow to three steps');
    });

    test('a game: pass, miss, and game over after three lives', () {
      // 0.5: every order is a real one ("make a fist"), never a trap.
      final g = SimonGame(level: SimonLevel.easy, rnd: seq([0.5]));
      g.start(0);
      expect(g.tick(10, null).clip, 'simonpoint');
      expect(g.current!.text, 'Simon says make a fist!');
      final pass = g.tick(500, Sign.fist);
      expect(pass.line, 'Nice!');
      expect(g.score, 1);
      var now = 500;
      for (var i = 0; i < 3; i++) {
        now += 1800;
        g.tick(now, null); // next order
        now += 7000;
        g.tick(now, null); // time runs out: a real order missed
      }
      now += 1800;
      final end = g.tick(now, null);
      expect(end.over, isTrue);
      expect(g.lives, 0);
      expect(end.line, 'Game over! You scored 1.');
    });
  });

  group('show me fingers', () {
    test('hold the right count to score; time runs out otherwise', () {
      final g = FingerGame(rnd: seq([0.4]), rounds: 2); // target 3
      g.start(0);
      expect(g.tick(0, null).line, 'Show me 3 fingers!');
      g.tick(100, 3);
      expect(g.tick(800, 3).line, 'Yes, 3!');
      expect(g.score, 1);
      g.tick(2300, null); // next round
      final miss = g.tick(2300 + 6100, 2);
      expect(miss.line, 'Time! That was 3.');
      final end = g.tick(2300 + 6100 + 1500, null);
      expect(end.over, isTrue);
      expect(end.line, 'You got 1 of 2!');
    });
  });
}
