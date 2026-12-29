// CRT Bot on the phone (row 9 of docs/superpowers/specs/2026-12-26-camera-companion-next.md): the same character,
// moods and animations as on the PC (the PC's own pixel frames, sprite.dart). He mirrors what he's doing at home,
// or, after the hand-off, lives here ("he walked over to your phone": the PC shows him walking off). Remote check-in:
// his mood, what he's doing, the last time you were at the desk and his alerts; poke him, wave or say hi and he acts
// it out on the PC. From here: camera games on the phone's camera and the phone as the PC's camera.
import 'dart:async';
import 'dart:math' as math;

import 'package:material_ui/material_ui.dart';

import '../live_link.dart';
import '../theme.dart';
import '../ui.dart';
import 'bot_status.dart';
import 'bot_widget.dart';
import 'games_screen.dart';
import 'sprite.dart';
import 'webcam_screen.dart';

/// Little things he does by himself while he's with you on the phone.
const _rareIdles = ['coffee', 'reading', 'juggle', 'headphones', 'sit', 'robodance', 'rare1', 'rare2'];

class CompanionScreen extends StatefulWidget {
  const CompanionScreen({super.key});
  @override
  State<CompanionScreen> createState() => _CompanionScreenState();
}

class _CompanionScreenState extends State<CompanionScreen> {
  BotStatus? _s;
  CrtSheet? _sheet;
  String? _error;
  bool _loading = true, _first = true, _busy = false;
  Timer? _poll, _life;
  String? _oneShot;
  int _nonce = 0;
  double _walk = 0;
  final _rnd = math.Random();

  @override
  void initState() {
    super.initState();
    CrtSheet.load().then((s) {
      if (mounted) setState(() => _sheet = s);
    });
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
    _poll = Timer.periodic(const Duration(seconds: 4), (_) {
      if (onScreen(this)) _load();
    });
    _life = Timer.periodic(const Duration(seconds: 11), (_) {
      if (mounted && (_s?.onPhone ?? false) && _oneShot == null && _rnd.nextDouble() < 0.6) _play(_rareIdles[_rnd.nextInt(_rareIdles.length)]);
    });
  }

  @override
  void dispose() {
    _poll?.cancel();
    _life?.cancel();
    super.dispose();
  }

  void _play(String clip) => setState(() {
        _oneShot = clip;
        _nonce++;
      });

  Future<void> _load() async {
    final hub = HubScope.of(context);
    try {
      BotStatus? s;
      if (hub.live) {
        s = BotStatus.parse(await hub.companion());
      } else {
        s = BotStatus.fromSnapshot(await hub.status());
      }
      if (s != null) {
        unawaited(BotWidget.update(s));
        unawaited(BotAlerts.notify(s));
      }
      // Hand-off: you've been away from the PC a while and opened him here, so he walks over to the phone.
      if (_first && s != null && shouldHandOff(s, DateTime.now().millisecondsSinceEpoch, enabled: true)) {
        _first = false;
        await _op('handoff', quiet: true);
        return;
      }
      _first = false;
      if (!mounted) return;
      setState(() {
        _s = s;
        _error = null;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e is LiveError && e.status == 404 ? 'Update Omnex on your PC to see CRT Bot here.' : friendlyError(e);
        _loading = false;
      });
    }
  }

  /// Sends a poke, wave, hi, handoff or back to the PC and plays it here too.
  Future<void> _op(String op, {bool quiet = false}) async {
    if (_busy) return;
    setState(() => _busy = true);
    try {
      await HubScope.of(context).companionOp(op);
      if (op == 'handoff') {
        // He walks in from the side, then waves.
        setState(() {
          _walk = -18;
          _oneShot = 'moving';
          _nonce++;
        });
        Future.delayed(const Duration(milliseconds: 1500), () {
          if (mounted) {
            setState(() => _walk = 0);
            _play('waving');
          }
        });
      } else if (op == 'back') {
        _play('waving');
      } else {
        _play(op == 'poke' ? 'poke' : 'waving');
      }
      await Future.delayed(const Duration(milliseconds: 400));
      await _load();
    } catch (e) {
      if (mounted && !quiet) toast(context, e is LiveError && e.status == 404 ? 'Update Omnex on your PC for this.' : friendlyError(e));
      if (quiet) await _load();
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  String _clip() {
    final s = _s, sheet = _sheet;
    if (_oneShot != null) return _oneShot!;
    if (s == null || sheet == null) return 'idle';
    if (s.onPhone) return s.moody && sheet.has('mood_${s.emo}') ? 'mood_${s.emo}' : 'idle';
    return clipFor(s, sheet.has);
  }

  void _tapBot() {
    final s = _s;
    if (s == null) return;
    // With you on the phone: a local poke. At home: poke him on the PC.
    if (s.onPhone || !HubScope.of(context).live) {
      _play('poke');
    } else {
      _op('poke');
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = PaletteScope.of(context);
    final hub = HubScope.of(context);
    final s = _s;
    final now = DateTime.now().millisecondsSinceEpoch;
    final canPoke = hub.live && (s?.on ?? false);
    return Scaffold(
      appBar: AppBar(title: const Text('CRT Bot')),
      body: RefreshIndicator(
        onRefresh: () async {
          await hub.refreshLink();
          await _load();
        },
        child: ListView(padding: const EdgeInsets.all(16), children: [
          Card(
            child: Padding(
              padding: const EdgeInsets.all(12),
              child: Column(children: [
                Semantics(
                  label: 'CRT Bot. Tap to poke him.',
                  button: true,
                  child: GestureDetector(
                    onTap: _tapBot,
                    child: CrtBotView(
                      clip: _clip(),
                      nonce: _nonce,
                      size: 208,
                      walkFrom: _walk,
                      onDone: () {
                        if (mounted && _oneShot != 'moving') setState(() => _oneShot = null);
                      },
                    ),
                  ),
                ),
                const SizedBox(height: 6),
                Text(s == null ? (_loading ? 'Looking for CRT Bot…' : 'CRT Bot') : moodLine(s), textAlign: TextAlign.center, style: const TextStyle(fontWeight: FontWeight.w700)),
                if (s != null && deskLine(s, now).isNotEmpty) Muted(deskLine(s, now)),
                const SizedBox(height: 4),
                Muted(s == null
                    ? ''
                    : s.onPhone
                        ? "He's here with you. He goes back when you use your PC."
                        : hub.live
                            ? 'Live from your PC'
                            : 'Through the sync server: pokes and the live view need Tailscale or the same Wi-Fi.'),
              ]),
            ),
          ),
          if (_error != null) ErrorText(_error!),
          if (s != null && !s.on) const Muted('Turn CRT Bot on in Omnex on your PC (Companion page) to poke him and see him live.'),
          const SectionTitle('Say hello'),
          Wrap(spacing: 8, runSpacing: 8, children: [
            FilledButton.tonalIcon(onPressed: canPoke && !_busy ? () => _op('poke') : null, icon: const Icon(Icons.touch_app_outlined), label: const Text('Poke')),
            FilledButton.tonalIcon(onPressed: canPoke && !_busy ? () => _op('wave') : null, icon: const Icon(Icons.waving_hand_outlined), label: const Text('Wave')),
            FilledButton.tonalIcon(onPressed: canPoke && !_busy ? () => _op('hi') : null, icon: const Icon(Icons.chat_bubble_outline), label: const Text('Say hi')),
            if (s != null && !s.onPhone)
              OutlinedButton.icon(onPressed: canPoke && !_busy ? () => _op('handoff') : null, icon: const Icon(Icons.phone_android), label: const Text('Bring him here')),
            if (s != null && s.onPhone)
              OutlinedButton.icon(onPressed: hub.live && !_busy ? () => _op('back') : null, icon: const Icon(Icons.computer), label: const Text('Send him home')),
          ]),
          if (s != null && s.alerts.isNotEmpty) ...[
            const SectionTitle('His alerts'),
            for (final a in s.alerts.take(6))
              Card(
                child: ListTile(
                  leading: Icon(a.urgent ? Icons.priority_high : Icons.campaign_outlined, color: a.urgent ? p.bad : p.accent),
                  title: Text(a.say),
                  subtitle: Text(agoText(a.at)),
                ),
              ),
          ],
          const SectionTitle('Camera games'),
          const Muted("Play with the phone's camera. Your hands are read on the phone; nothing is sent anywhere."),
          const SizedBox(height: 6),
          Wrap(spacing: 8, runSpacing: 8, children: [
            for (final g in PhoneGame.values)
              OutlinedButton.icon(
                onPressed: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => GamesScreen(game: g))),
                icon: Icon(g.icon),
                label: Text(g.label),
              ),
          ]),
          const SectionTitle("Be the PC's camera"),
          Card(
            child: ListTile(
              leading: Icon(Icons.videocam_outlined, color: p.accent),
              title: const Text("Use this phone as your PC's camera"),
              subtitle: const Text('For tracking, gestures, games and calibration on the PC. Pick "Phone camera" in the PC\'s Camera page.'),
              trailing: const Icon(Icons.chevron_right),
              onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const WebcamScreen())),
            ),
          ),
        ]),
      ),
    );
  }
}
