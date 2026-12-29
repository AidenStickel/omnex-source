// Phone voice 9.5: train "Hey Omnex" on the owner's voice (wake_profile.dart). Say the phrase 10 times;
// the phone keeps how its speech model hears you, sets its threshold from your takes, then lets you check
// it with a few more tries. Everything stays on the phone.
import 'package:material_ui/material_ui.dart';

import 'theme.dart';
import 'ui.dart';
import 'voice_engine.dart';
import 'wake_profile.dart';

class WakeEnrollScreen extends StatefulWidget {
  final VoiceEngine engine;
  const WakeEnrollScreen(this.engine, {super.key});
  @override
  State<WakeEnrollScreen> createState() => _WakeEnrollScreenState();
}

class _WakeEnrollScreenState extends State<WakeEnrollScreen> {
  final _heard = <String>[];
  final _checks = <(String, bool)>[];
  Enrollment? _result;
  bool _busy = false;
  bool _checking = false;
  String _status = '';

  VoiceEngine get e => widget.engine;

  Future<void> _record() async {
    setState(() {
      _busy = true;
      _heard.clear();
      _result = null;
      _checks.clear();
    });
    try {
      while (_heard.length < enrollTakes && mounted) {
        setState(() => _status = 'Say “Hey Omnex” (${_heard.length + 1} of $enrollTakes)');
        final t = await e.hearOnce();
        if (!mounted) return;
        if (t.trim().isEmpty) {
          setState(() => _status = "I didn't hear anything. Say “Hey Omnex” (${_heard.length + 1} of $enrollTakes)");
          continue;
        }
        setState(() => _heard.add(t));
      }
      final r = enrollWake(_heard);
      if (mounted) setState(() => _result = r);
    } catch (err) {
      if (mounted) setState(() => _status = friendlyError(err));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _check() async {
    final p = _result?.profile ?? e.wakeProfile;
    if (p == null) return;
    setState(() => _checking = true);
    try {
      for (var i = 0; i < 3 && mounted; i++) {
        setState(() => _status = 'Check ${i + 1} of 3: say “Hey Omnex” (or something else, to see it ignored)');
        final t = await e.hearOnce();
        if (!mounted) return;
        setState(() => _checks.add((t.isEmpty ? '(nothing)' : t, t.isNotEmpty && p.match(t).matched)));
      }
    } finally {
      if (mounted) setState(() => _checking = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = PaletteScope.of(context);
    final r = _result;
    final trained = e.wakeProfile;
    return Scaffold(
      appBar: AppBar(title: const Text('Train “Hey Omnex”')),
      body: ListView(padding: const EdgeInsets.all(20), children: [
        const Muted('Say “Hey Omnex” 10 times, the way you normally would, holding the phone as usual. '
            'The phone learns how its speech model hears your voice, so it wakes for you more reliably and ignores other words more. Nothing leaves the phone.'),
        const SizedBox(height: 12),
        if (!e.modelsReady) ErrorText('Get the wake word model on the Voice screen first.'),
        if (trained != null && r == null)
          Card(child: ListTile(leading: Icon(Icons.verified, color: p.ok), title: const Text('Trained on your voice'), subtitle: Text('${trained.takes} takes · threshold ${trained.threshold.toStringAsFixed(2)}'))),
        const SizedBox(height: 8),
        FilledButton.icon(
          onPressed: _busy || _checking || !e.modelsReady ? null : _record,
          icon: const Icon(Icons.mic),
          label: Text(_busy ? 'Listening…' : (trained == null ? 'Start' : 'Train again')),
        ),
        if (_status.isNotEmpty && (_busy || _checking)) Padding(padding: const EdgeInsets.only(top: 12), child: Text(_status, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600))),
        if (_heard.isNotEmpty) ...[
          const SizedBox(height: 12),
          LinearProgressIndicator(value: _heard.length / enrollTakes),
          const SizedBox(height: 8),
          for (final (i, h) in _heard.indexed) Muted('${i + 1}. “$h”'),
        ],
        if (r != null) ...[
          const SizedBox(height: 16),
          Text(r.message, style: TextStyle(color: r.profile == null ? p.bad : p.text)),
          if (r.profile != null)
            Padding(
              padding: const EdgeInsets.only(top: 8),
              child: Wrap(spacing: 8, children: [
                FilledButton(
                  onPressed: () async {
                    await e.saveWakeProfile(r.profile);
                    if (context.mounted) toast(context, 'Saved. “Hey Omnex” now listens for your voice.');
                  },
                  child: const Text('Use it'),
                ),
                OutlinedButton(onPressed: _checking ? null : _check, child: const Text('Check it first')),
              ]),
            ),
        ] else if (trained != null)
          Padding(padding: const EdgeInsets.only(top: 8), child: OutlinedButton(onPressed: _checking || _busy ? null : _check, child: const Text('Check it'))),
        for (final (t, ok) in _checks) ListTile(dense: true, leading: Icon(ok ? Icons.check_circle : Icons.cancel, color: ok ? p.ok : p.warn), title: Text('“$t”'), subtitle: Text(ok ? 'Would wake' : 'Ignored')),
        if (trained != null) ...[
          const SizedBox(height: 16),
          TextButton(
            onPressed: () async {
              await e.saveWakeProfile(null);
              if (mounted) setState(() {});
            },
            child: const Text('Forget my voice (use the general check)'),
          ),
        ],
      ]),
    );
  }
}
