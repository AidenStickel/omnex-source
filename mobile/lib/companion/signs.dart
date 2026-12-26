// Phone camera games: hand signs from the hand landmarker's 21 points, ported from the PC's pure rules
// (src/lib/camera/gestures.ts and signs.ts: handSize, fingerOut, fingerIn, thumbOut, handPose, tipsTouch, signOf,
// fingerCount, rpsOf) and the vote that turns pictures over time into steady signs (src/lib/camera/track/vote.ts).
// Only the one-picture rules come over (not the PC's learned hand reader). Points are 0..1 of the picture, y down.
// Indices: 0 wrist · thumb 1–4 · index 5–8 · middle 9–12 · ring 13–16 · pinky 17–20.
import 'dart:math' as math;

class P {
  final double x, y;
  const P(this.x, this.y);
}

enum Sign { fist, palm, peace, ok, rockOn, point, pinch, thumbsUp, thumbsDown, three, other }

enum Rps { rock, paper, scissors }

const signLabel = {
  Sign.fist: 'Fist',
  Sign.palm: 'Open hand',
  Sign.peace: 'Peace / V',
  Sign.ok: 'OK',
  Sign.rockOn: 'Rock on',
  Sign.point: 'Point',
  Sign.pinch: 'Pinch',
  Sign.thumbsUp: 'Thumbs up',
  Sign.thumbsDown: 'Thumbs down',
  Sign.three: 'Three fingers',
  Sign.other: 'Other',
};

double _d(P a, P b) => math.sqrt((a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y));

/// How long the hand is (wrist to middle knuckle), the unit for every distance.
double handSize(List<P> h) {
  final s = _d(h[0], h[9]);
  return s == 0 ? 1e-6 : s;
}

/// A finger (1 = index … 4 = pinky) is straight: its tip is well past its middle joint, seen from the wrist.
bool fingerOut(List<P> h, int f) => _d(h[0], h[4 + f * 4]) > _d(h[0], h[2 + f * 4]) * 1.25;

/// A finger is curled: its tip is no farther from the wrist than its middle joint.
bool fingerIn(List<P> h, int f) => _d(h[0], h[4 + f * 4]) < _d(h[0], h[2 + f * 4]) * 1.08;

/// The thumb sticks out (its tip is far from the index knuckle).
bool thumbOut(List<P> h) => _d(h[4], h[5]) > handSize(h) * 0.55;

/// The thumb and index tips touch, with the index reaching past its knuckle (OK, pinch).
bool tipsTouch(List<P> h) => _d(h[4], h[8]) < handSize(h) * 0.35 && _d(h[0], h[8]) > _d(h[0], h[5]);

/// Thumbs up / down or not (the PC's handPose, the part signOf needs).
Sign? _thumbs(List<P> h) {
  final s = handSize(h);
  final curled = [1, 2, 3, 4].every((f) => fingerIn(h, f));
  if (curled && thumbOut(h)) {
    final ys = [h[5].y, h[9].y, h[13].y, h[17].y];
    final top = ys.reduce(math.min), bottom = ys.reduce(math.max);
    if (h[4].y < top - 0.35 * s) return Sign.thumbsUp;
    if (h[4].y > bottom + 0.35 * s) return Sign.thumbsDown;
  }
  return null;
}

/// One hand's sign in one picture.
Sign signOf(List<P> h) {
  if (h.length < 21) return Sign.other;
  final t = _thumbs(h);
  if (t != null) return t;
  final out = [for (final f in [1, 2, 3, 4]) fingerOut(h, f)];
  final curled = [for (final f in [1, 2, 3, 4]) fingerIn(h, f)];
  final i = out[0], m = out[1], r = out[2], p = out[3];
  if (tipsTouch(h)) {
    if (m && r && p) return Sign.ok;
    if (!m && !r && !p) return Sign.pinch;
  }
  if (i && m && r && p) return Sign.palm;
  if (curled.every((c) => c)) return Sign.fist;
  if (i && m && r && !p && curled[3]) return Sign.three;
  if (i && m && curled[2] && curled[3]) return Sign.peace;
  if (i && p && curled[1] && curled[2]) return Sign.rockOn;
  if (i && curled[1] && curled[2] && curled[3]) return Sign.point;
  return Sign.other;
}

/// Fingers held up on one hand (0–5; the thumb counts when it sticks out and doesn't touch the index tip).
int fingerCount(List<P> h) {
  if (h.length < 21) return 0;
  final four = [1, 2, 3, 4].where((f) => fingerOut(h, f)).length;
  return four + (thumbOut(h) && !tipsTouch(h) ? 1 : 0);
}

/// A sign as a rock-paper-scissors throw (a fist is rock, an open hand paper, a V scissors).
Rps? rpsOf(Sign s) => switch (s) { Sign.fist => Rps.rock, Sign.palm => Rps.paper, Sign.peace => Rps.scissors, _ => null };

/// The middle of the palm.
P palmCenter(List<P> h) {
  const ids = [0, 5, 9, 13, 17];
  return P(ids.fold(0.0, (a, i) => a + h[i].x) / 5, ids.fold(0.0, (a, i) => a + h[i].y) / 5);
}

/// Decisions over several pictures (vote.ts): an answer counts once it has most of the recent vote ([enter]) and
/// stays while it keeps a smaller share ([stay]), so one shaky picture can't flip it.
class Voter<T> {
  final int windowMs, minMs;
  final double enter, stay;
  T? current;
  int since = -1;
  final _hist = <({int t, T? v, double w})>[];
  Voter({this.windowMs = 450, this.enter = 0.6, this.stay = 0.4, this.minMs = 400});

  void reset() {
    _hist.clear();
    current = null;
    since = -1;
  }

  Map<T?, double> shares(int now, [int? ms]) {
    final win = ms ?? windowMs;
    final m = <T?, double>{};
    var total = 0.0;
    for (final h in _hist) {
      if (now - h.t > win) continue;
      m[h.v] = (m[h.v] ?? 0) + h.w;
      total += h.w;
    }
    if (total > 0) m.updateAll((k, v) => v / total);
    return m;
  }

  T? best(int now, [int? ms, double? need]) {
    T? top;
    var share = 0.0;
    shares(now, ms).forEach((k, v) {
      if (k != null && v > share) {
        top = k;
        share = v;
      }
    });
    return share >= (need ?? enter) ? top : null;
  }

  int covered(int now) => _hist.isEmpty ? 0 : now - _hist.first.t;

  /// One picture's answer ([w] = how sure). Returns the answer when it changes to a new one.
  T? push(T? v, int now, [double w = 1]) {
    _hist.add((t: now, v: v, w: math.max(0.05, w)));
    final keep = math.max(windowMs, 1500);
    while (_hist.isNotEmpty && now - _hist.first.t > keep) {
      _hist.removeAt(0);
    }
    final sh = shares(now);
    if (current != null && (sh[current] ?? 0) >= stay) return null;
    final top = best(now);
    if (top != null && top != current && covered(now) >= minMs) {
      current = top;
      since = now;
      return top;
    }
    if (current != null && top != current) {
      current = null;
      since = -1;
    }
    return null;
  }
}

/// Steady signs from hand pictures: a sign counts once it holds for [holdMs] (SignTracker on the PC).
class SignTracker {
  final Voter<Sign> _v;
  SignTracker({int holdMs = 450}) : _v = Voter<Sign>(windowMs: holdMs, minMs: (holdMs * 0.9).round());

  /// One picture: the first hand's points or null. Returns a sign when a new one settles.
  Sign? update(List<P>? hand, int now) {
    if (hand == null || hand.length < 21) {
      _v.reset();
      return null;
    }
    final s = signOf(hand);
    return _v.push(s == Sign.other ? null : s, now);
  }

  Sign? get current => _v.current;

  /// The most common sign in the last [ms] (a game reads a throw this way: a flicker doesn't count).
  Sign? majority(int now, [int ms = 350]) => _v.best(now, ms, 0.6);
}
