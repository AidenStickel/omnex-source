// CRT Bot's camera games on the phone: rock paper scissors, Simon says and "show me N fingers", read from the phone's
// front camera by the on-device hand model (hand_camera.dart) and the signs ported from the PC (signs.dart). He plays
// on the phone, and with "Also on my PC" his moves play on the PC's CRT Bot too (over the live link).
import 'dart:async';

import 'package:camera/camera.dart';
import 'package:material_ui/material_ui.dart';

import '../theme.dart';
import '../ui.dart';
import 'games.dart';
import 'hand_camera.dart';
import 'signs.dart';
import 'sprite.dart';

enum PhoneGame {
  rps('Rock paper scissors', Icons.back_hand_outlined),
  simon('Simon says', Icons.record_voice_over_outlined),
  fingers('Show me fingers', Icons.front_hand_outlined);

  final String label;
  final IconData icon;
  const PhoneGame(this.label, this.icon);
}

class GamesScreen extends StatefulWidget {
  final PhoneGame game;
  const GamesScreen({super.key, required this.game});
  @override
  State<GamesScreen> createState() => _GamesScreenState();
}

class _GamesScreenState extends State<GamesScreen> {
  final _cam = HandCamera();
  final _tracker = SignTracker(holdMs: 350);
  StreamSubscription<List<List<P>>>? _sub;
  Timer? _tick;
  final _clock = Stopwatch()..start();
  List<P>? _hand;
  Sign? _settled;
  String _status = 'Opening the camera…';
  bool _ready = false, _linked = false;
  GameView _view = const GameView('', '', 'idle');
  String _sentClip = '';
  late RpsGame _rps;
  late SimonGame _simon;
  late FingerGame _fingers;

  @override
  void initState() {
    super.initState();
    _newGame();
    _start();
  }

  void _newGame() {
    _rps = RpsGame(brain: RpsBrain.smart);
    _simon = SimonGame();
    _fingers = FingerGame();
  }

  Future<void> _start() async {
    try {
      setState(() => _status = 'Getting the hand model ready (the first time it downloads about 8 MB)…');
      await _cam.start();
      _sub = _cam.hands.listen((hands) {
        _hand = hands.isEmpty ? null : hands.first;
        final s = _tracker.update(_hand, _clock.elapsedMilliseconds);
        if (s != null) _settled = s;
      });
      _tick = Timer.periodic(const Duration(milliseconds: 60), (_) => _step());
      if (mounted) setState(() => _ready = true);
    } catch (e) {
      if (mounted) setState(() => _status = "The camera or the hand model didn't start: ${friendlyError(e)}");
    }
  }

  void _step() {
    final now = _clock.elapsedMilliseconds;
    final settled = _settled;
    _settled = null;
    final v = switch (widget.game) {
      PhoneGame.rps => _rps.tick(now, _tracker.majority(now) ?? _tracker.current),
      PhoneGame.simon => _simon.tick(now, settled),
      PhoneGame.fingers => _fingers.tick(now, _hand == null ? null : fingerCount(_hand!)),
    };
    if (_linked && v.clip != _sentClip && v.clip != 'idle') {
      _sentClip = v.clip;
      unawaited(HubScope.of(context).companionPlay(v.clip).then((_) => null, onError: (_) => null));
    }
    if (mounted) setState(() => _view = v);
  }

  void _play() {
    final now = _clock.elapsedMilliseconds;
    if (_view.over) _newGame();
    switch (widget.game) {
      case PhoneGame.rps:
        _rps.start(now);
      case PhoneGame.simon:
        _simon.start(now);
      case PhoneGame.fingers:
        _fingers.start(now);
    }
  }

  String get _phase => switch (widget.game) { PhoneGame.rps => _rps.phase, PhoneGame.simon => _simon.phase, PhoneGame.fingers => _fingers.phase };

  @override
  void dispose() {
    _tick?.cancel();
    _sub?.cancel();
    _cam.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final p = PaletteScope.of(context);
    final c = _cam.controller;
    final hub = HubScope.of(context);
    final idle = _phase == 'ready' || _view.over;
    final seen = _hand == null ? 'No hand in view' : '${signLabel[signOf(_hand!)]} · ${fingerCount(_hand!)} fingers';
    return Scaffold(
      appBar: AppBar(title: Text(widget.game.label)),
      body: ListView(padding: const EdgeInsets.all(16), children: [
        Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Expanded(child: CrtBotView(clip: _view.clip, size: 168)),
          const SizedBox(width: 12),
          SizedBox(
            width: 120,
            height: 160,
            child: ClipRRect(
              borderRadius: BorderRadius.circular(10),
              child: c != null && c.value.isInitialized
                  ? Transform(alignment: Alignment.center, transform: Matrix4.diagonal3Values(-1, 1, 1), child: CameraPreview(c))
                  : ColoredBox(color: p.panel, child: const Center(child: Icon(Icons.videocam_off_outlined))),
            ),
          ),
        ]),
        const SizedBox(height: 10),
        Text(_ready ? _view.line : _status, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
        if (_view.score.isNotEmpty) Muted(_view.score),
        if (_ready) Muted('I see: $seen'),
        const SizedBox(height: 12),
        FilledButton.icon(onPressed: _ready && idle ? _play : null, icon: const Icon(Icons.play_arrow), label: Text(_view.over ? 'Play again' : 'Play')),
        if (hub.live)
          SwitchListTile(
            value: _linked,
            onChanged: (v) => setState(() => _linked = v),
            title: const Text('Also on my PC'),
            subtitle: const Text("CRT Bot on your PC plays the same moves"),
          ),
        const SizedBox(height: 8),
        Muted(switch (widget.game) {
          PhoneGame.rps => 'Fist = rock, open hand = paper, V = scissors. Throw on "Shoot!". First to 3 wins.',
          PhoneGame.simon => "Make the hand sign only when Simon says. Three lives.",
          PhoneGame.fingers => 'Hold up as many fingers as he asks, on one hand. Ten rounds.',
        }),
      ]),
    );
  }
}
