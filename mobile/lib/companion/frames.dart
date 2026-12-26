// Phone camera pictures, the pure part: NV21 (what the camera streams on Android) to RGB for the hand model, and the
// pace of pictures sent to the PC when the phone is its camera. Tests: test/companion_test.dart.
import 'dart:math' as math;
import 'dart:typed_data';

/// NV21 (a Y plane, then V/U pairs at half resolution) to packed RGB, every [step]-th pixel each way.
Uint8List nv21ToRgb(Uint8List nv21, int w, int h, {int step = 1}) {
  final ow = w ~/ step, oh = h ~/ step;
  final out = Uint8List(ow * oh * 3);
  final uv = w * h;
  var o = 0;
  for (var y = 0; y < oh; y++) {
    final sy = y * step;
    final row = sy * w, uvRow = uv + (sy >> 1) * w;
    for (var x = 0; x < ow; x++) {
      final sx = x * step;
      final yy = nv21[row + sx];
      final i = uvRow + (sx & ~1);
      final v = nv21[i] - 128, u = nv21[i + 1] - 128;
      final c = yy - 16 < 0 ? 0 : yy - 16;
      int clamp(double n) => n < 0 ? 0 : (n > 255 ? 255 : n.round());
      out[o++] = clamp(1.164 * c + 1.596 * v);
      out[o++] = clamp(1.164 * c - 0.392 * u - 0.813 * v);
      out[o++] = clamp(1.164 * c + 2.017 * u);
    }
  }
  return out;
}

/// When to send the next picture to the PC: the last one has been answered (so a slow link never piles them up)
/// and at most [fps] a second.
class FramePacer {
  final int fps;
  bool _waiting = false;
  int _last = -1 << 30;
  int sent = 0, answered = 0, dropped = 0;
  FramePacer(this.fps);

  bool ready(int now) => !_waiting && now - _last >= 1000 ~/ math.max(1, fps);

  /// A picture went out.
  void sending(int now) {
    _waiting = true;
    _last = now;
    sent++;
  }

  /// The PC answered (or the request failed).
  void done({bool ok = true}) {
    _waiting = false;
    if (ok) {
      answered++;
    } else {
      dropped++;
    }
  }

  /// A camera picture that wasn't sent (the last one still on its way, or too soon).
  void skip() => dropped++;
}
