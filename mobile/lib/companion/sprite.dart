// CRT Bot's pixel frames on the phone. The frames are the PC's own: scripts/companion-phone-frames.mjs renders every
// clip with the PC sprite engine (src/lib/companion) into assets/companion/crt_frames.json, palette-indexed and
// run-length coded. Here they are decoded into horizontal spans (one rectangle per run of a color) and drawn with
// whole-pixel scaling, no smoothing, so he looks exactly like on the PC.
import 'dart:async';
import 'dart:convert';
import 'dart:math' as math;

import 'package:flutter/scheduler.dart';
import 'package:flutter/services.dart' show rootBundle;
import 'package:material_ui/material_ui.dart';

/// One run of a color on one row: x, y, length (stage cells) and the palette index.
typedef Span = ({int x, int y, int len, int color});

class CrtClip {
  final bool loop;
  final List<int> frames;
  const CrtClip(this.loop, this.frames);
}

class CrtSheet {
  final int w, h, fps;
  final List<Color> palette;
  final List<String> _codes;
  final Map<String, CrtClip> clips;
  final String _alphabet;
  final Map<int, List<Span>> _cache = {};

  CrtSheet._(this.w, this.h, this.fps, this.palette, this._codes, this.clips, this._alphabet);

  static CrtSheet parse(String json) {
    final v = jsonDecode(json) as Map<String, dynamic>;
    Color col(String hex) {
      final h = hex.substring(1);
      final r = int.parse(h.substring(0, 2), radix: 16), g = int.parse(h.substring(2, 4), radix: 16), b = int.parse(h.substring(4, 6), radix: 16);
      final a = h.length >= 8 ? int.parse(h.substring(6, 8), radix: 16) : 255;
      return Color.fromARGB(a, r, g, b);
    }

    final clips = <String, CrtClip>{
      for (final e in (v['clips'] as Map<String, dynamic>).entries)
        e.key: CrtClip((e.value as Map)['loop'] == true, [for (final f in (e.value as Map)['f'] as List) f as int]),
    };
    return CrtSheet._(v['w'] as int, v['h'] as int, v['fps'] as int, [for (final c in v['palette'] as List) col(c as String)],
        [for (final f in v['frames'] as List) f as String], clips, v['alphabet'] as String);
  }

  static CrtSheet? _loaded;
  static Future<CrtSheet>? _loading;

  /// The bundled sheet (loaded once).
  static Future<CrtSheet> load() {
    final l = _loaded;
    if (l != null) return Future.value(l);
    return _loading ??= rootBundle.loadString('assets/companion/crt_frames.json').then((s) => _loaded = parse(s));
  }

  bool has(String clip) => clips.containsKey(clip);

  /// A frame's opaque spans (decoded on first use).
  List<Span> spans(int frame) => _cache.putIfAbsent(frame, () => decode(_codes[frame], w, _alphabet));

  /// Runs of a color character then a length character, in row order; color 0 is clear (pure, tested).
  static List<Span> decode(String code, int w, String alphabet) {
    final out = <Span>[];
    var p = 0;
    for (var i = 0; i + 1 < code.length; i += 2) {
      final c = alphabet.indexOf(code[i]);
      var n = alphabet.indexOf(code[i + 1]) + 1;
      while (n > 0) {
        final x = p % w, y = p ~/ w;
        final take = math.min(n, w - x);
        if (c != 0) out.add((x: x, y: y, len: take, color: c));
        p += take;
        n -= take;
      }
    }
    return out;
  }

  /// The frame index to show [ms] into a clip (loops wrap, one-shots hold their last frame).
  int frameAt(String clip, int ms) {
    final c = clips[clip] ?? clips['idle']!;
    final k = (ms * fps) ~/ 1000;
    return c.frames[c.loop ? k % c.frames.length : math.min(k, c.frames.length - 1)];
  }

  /// How long a clip runs once (ms).
  int lengthMs(String clip) => ((clips[clip]?.frames.length ?? 1) * 1000) ~/ fps;
}

class _SpritePainter extends CustomPainter {
  final CrtSheet sheet;
  final int frame;
  final bool flip;
  final double dx;
  _SpritePainter(this.sheet, this.frame, this.flip, this.dx);

  @override
  void paint(Canvas canvas, Size size) {
    // Whole-number scale only, like the PC (no smoothing, no blurry pixels).
    final s = math.max(1, math.min(size.width / sheet.w, size.height / sheet.h).floor()).toDouble();
    final ox = ((size.width - sheet.w * s) / 2).floorToDouble() + dx * s;
    final oy = (size.height - sheet.h * s).floorToDouble();
    final paint = Paint()..isAntiAlias = false;
    for (final sp in sheet.spans(frame)) {
      paint.color = sheet.palette[sp.color];
      final x = flip ? sheet.w - sp.x - sp.len : sp.x;
      canvas.drawRect(Rect.fromLTWH(ox + x * s, oy + sp.y * s, sp.len * s, s), paint);
    }
  }

  @override
  bool shouldRepaint(_SpritePainter old) => old.frame != frame || old.flip != flip || old.dx != dx || old.sheet != sheet;
}

/// CRT Bot playing [clip]. A new [clip] (or a new [nonce]) starts it from the top; [onDone] fires when a one-shot
/// ends. [walkFrom] slides him in from the side (cells per second, sign = direction) while [clip] plays.
class CrtBotView extends StatefulWidget {
  final String clip;
  final int nonce;
  final bool flip;
  final double size;
  final VoidCallback? onDone;
  final double walkFrom;
  const CrtBotView({super.key, required this.clip, this.nonce = 0, this.flip = false, this.size = 192, this.onDone, this.walkFrom = 0});

  @override
  State<CrtBotView> createState() => _CrtBotViewState();
}

class _CrtBotViewState extends State<CrtBotView> with SingleTickerProviderStateMixin {
  CrtSheet? _sheet;
  late final Ticker _ticker;
  Duration _start = Duration.zero, _now = Duration.zero;
  bool _done = false;

  @override
  void initState() {
    super.initState();
    _ticker = createTicker((t) {
      _now = t;
      final s = _sheet;
      if (s == null) return;
      final ms = (_now - _start).inMilliseconds;
      if (!_done && !(s.clips[widget.clip]?.loop ?? true) && ms >= s.lengthMs(widget.clip)) {
        _done = true;
        widget.onDone?.call();
      }
      setState(() {});
    })
      ..start();
    CrtSheet.load().then((s) {
      if (mounted) setState(() => _sheet = s);
    });
  }

  @override
  void didUpdateWidget(CrtBotView old) {
    super.didUpdateWidget(old);
    if (old.clip != widget.clip || old.nonce != widget.nonce) {
      _start = _now;
      _done = false;
    }
  }

  @override
  void dispose() {
    _ticker.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final s = _sheet;
    if (s == null) return SizedBox(width: widget.size, height: widget.size);
    final ms = (_now - _start).inMilliseconds;
    // Walking in: from the side toward the middle over the first 1.5 s.
    final dx = widget.walkFrom == 0 ? 0.0 : (widget.walkFrom.sign * math.max(0, 24 - ms / 1000 * widget.walkFrom.abs())).roundToDouble();
    return SizedBox(
      width: widget.size,
      height: widget.size,
      child: CustomPaint(painter: _SpritePainter(s, s.frameAt(s.has(widget.clip) ? widget.clip : 'idle', ms), widget.flip, dx)),
    );
  }
}

/// Keeps a sheet in tests and previews without the asset bundle.
@visibleForTesting
void debugSetSheet(CrtSheet s) => CrtSheet._loaded = s;
