// Phone voice update: the Voice screen ("Hey Omnex" hands-free, push-to-talk, what was heard and done,
// confirm buttons) and pairing with the PC by code when the sync server is down.
import 'dart:async';

import 'package:material_ui/material_ui.dart';

import 'hub.dart';
import 'theme.dart';
import 'ui.dart';
import 'voice_api.dart';
import 'voice_engine.dart';
import 'voice_flow.dart';
import 'wake_enroll_screen.dart';

/// One engine per app, so hands-free keeps listening when you leave the screen.
VoiceEngine? _engine;
VoiceEngine voiceEngine(Hub hub) => _engine ??= (VoiceEngine(hub)..init());

/// Plain words for each phase.
String phaseLabel(VoicePhase p) => switch (p) {
      VoicePhase.off => 'Tap the mic and speak',
      VoicePhase.waiting => 'Listening for “Hey Omnex”',
      VoicePhase.command => 'Listening… speak now',
      VoicePhase.sending => 'Working on your PC…',
      VoicePhase.speaking => 'Replying',
      VoicePhase.confirm => 'Say “confirm” or “cancel”, or tap',
    };

class VoiceScreen extends StatefulWidget {
  const VoiceScreen({super.key});
  @override
  State<VoiceScreen> createState() => _VoiceScreenState();
}

class _VoiceScreenState extends State<VoiceScreen> {
  final _typed = TextEditingController();

  @override
  Widget build(BuildContext context) {
    final hub = HubScope.of(context);
    final p = PaletteScope.of(context);
    final e = voiceEngine(hub);
    return ListenableBuilder(
      listenable: e,
      builder: (context, _) {
        final f = e.flow;
        final r = f.last;
        final hot = f.phase == VoicePhase.command || f.phase == VoicePhase.confirm;
        return Scaffold(
          appBar: AppBar(title: const Text('Voice')),
          body: ListView(padding: const EdgeInsets.all(20), children: [
            if (!hub.live)
              Card(
                child: ListTile(
                  leading: Icon(Icons.link_off, color: p.warn),
                  title: const Text("Your PC isn't connected"),
                  subtitle: Text('${hub.paired == null ? 'Turn on Tailscale or join the same Wi-Fi. No sync server? Pair with a code.' : 'Turn on Tailscale or join the same Wi-Fi as ${hub.paired!.name}.'} Phone commands still work: timers, alarms, reminders, notes, calls, texts, music, directions and apps.'),
                  trailing: hub.paired == null
                      ? TextButton(onPressed: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const PairScreen())), child: const Text('Pair'))
                      : TextButton(onPressed: () => hub.refreshLink(), child: const Text('Retry')),
                ),
              ),
            const SizedBox(height: 12),
            Center(
              child: GestureDetector(
                onTap: f.phase == VoicePhase.sending ? null : () => e.talk(),
                child: AnimatedContainer(
                  duration: const Duration(milliseconds: 200),
                  width: hot ? 148 : 132,
                  height: hot ? 148 : 132,
                  decoration: BoxDecoration(shape: BoxShape.circle, color: hot ? p.accent : p.accent.withValues(alpha: 0.18)),
                  child: Icon(f.phase == VoicePhase.sending ? Icons.hourglass_top : Icons.mic, size: 64, color: hot ? Colors.white : p.accent),
                ),
              ),
            ),
            const SizedBox(height: 14),
            Center(child: Text(phaseLabel(f.phase), style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600))),
            if (f.heard.isNotEmpty) ...[const SizedBox(height: 8), Center(child: Muted('Heard: “${f.heard}”'))],
            if (e.error.isNotEmpty) ErrorText(e.error),
            if (r != null) ...[
              const SizedBox(height: 16),
              Card(
                child: Padding(
                  padding: const EdgeInsets.all(14),
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text(r.reply.isEmpty ? '(No reply)' : r.reply, style: const TextStyle(fontSize: 15)),
                    for (final a in r.actions) Padding(padding: const EdgeInsets.only(top: 6), child: Row(children: [Icon(Icons.check, size: 16, color: p.ok), const SizedBox(width: 6), Expanded(child: Text(a))])),
                    const SizedBox(height: 8),
                    Muted([
                      if (r.via != 'phone' && e.voiceNote.isEmpty) r.voiceLabel,
                      if (r.via.isNotEmpty) r.via,
                      if (r.timings['totalMs'] != null) '${(r.timings['totalMs']! / 1000).toStringAsFixed(1)} s on the PC',
                      if (e.voiceNote.isNotEmpty) e.voiceNote,
                    ].join(' · ')),
                  ]),
                ),
              ),
            ],
            if (f.pendingConfirm != null)
              Padding(
                padding: const EdgeInsets.only(top: 8),
                child: Row(children: [
                  Expanded(child: OutlinedButton(onPressed: () => e.answer(false), child: const Text('Cancel'))),
                  const SizedBox(width: 12),
                  Expanded(child: FilledButton(onPressed: () => e.answer(true), child: const Text('Confirm'))),
                ]),
              ),
            const SizedBox(height: 20),
            SwitchListTile(
              value: e.handsFree,
              onChanged: (v) => e.setHandsFree(v),
              title: const Text('Hands-free: “Hey Omnex”'),
              subtitle: const Text('The phone listens for the wake phrase itself; nothing leaves the phone until it hears it. Keeps working with the screen off while Omnex stays open (a notification shows). Uses more battery; off by default.'),
            ),
            if (!e.modelsReady)
              ListTile(
                leading: const Icon(Icons.download),
                title: Text(e.downloading != null ? 'Getting the wake word model… ${(e.downloading! * 100).round()}%' : 'Get the wake word model'),
                subtitle: Text('About ${(voiceModelBytes / 1e6).round()} MB, once, from the sherpa-onnx project (checked after download). Wi-Fi recommended.'),
                onTap: e.downloading != null ? null : () => e.getModels(),
              ),
            if (e.modelsReady)
              ListTile(
                leading: Icon(e.wakeProfile == null ? Icons.record_voice_over : Icons.verified),
                title: Text(e.wakeProfile == null ? 'Train “Hey Omnex” on my voice' : '“Hey Omnex” is trained on your voice'),
                subtitle: const Text('Say it 10 times, once. Fewer missed wakes and fewer false ones.'),
                onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => WakeEnrollScreen(e))),
              ),
            const SizedBox(height: 8),
            Row(children: [
              Expanded(child: TextField(controller: _typed, decoration: const InputDecoration(hintText: 'Or type a command, like “open notes”'), onSubmitted: (_) => _send(e))),
              IconButton(icon: const Icon(Icons.send), onPressed: () => _send(e)),
            ]),
            if (e.log.isNotEmpty) ...[
              const SizedBox(height: 16),
              const SectionTitle('Recent'),
              for (final l in e.log.take(8)) Padding(padding: const EdgeInsets.symmetric(vertical: 3), child: Muted(l)),
            ],
            const SizedBox(height: 16),
            const Muted('Try: “open notes”, “volume down”, “lock my PC” (asks first) on the PC; on the phone: “set an alarm for 7”, “remind me in 20 minutes to stretch”, “call Mom” and “text Sam saying I\'m on my way” (both ask first), “play jazz on Spotify”, “navigate home”, “take a note…”.'),
          ]),
        );
      },
    );
  }

  void _send(VoiceEngine e) {
    final t = _typed.text.trim();
    if (t.isEmpty) return;
    _typed.clear();
    unawaited(e.send(t));
  }
}

// ---------------------------------------------------------------- pairing

class PairScreen extends StatefulWidget {
  const PairScreen({super.key});
  @override
  State<PairScreen> createState() => _PairScreenState();
}

class _PairScreenState extends State<PairScreen> {
  final _addr = TextEditingController();
  final _code = TextEditingController();
  String? _error;
  bool _busy = false;
  PairedPc? _done;

  Future<void> _pair() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    final hub = HubScope.of(context);
    try {
      final p = await pairWithPc(_addr.text, _code.text, name: 'Omnex phone');
      await hub.setPaired(p);
      if (mounted) setState(() => _done = p);
    } catch (e) {
      if (mounted) setState(() => _error = friendlyError(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final hub = HubScope.of(context);
    final paired = _done ?? hub.paired;
    return Scaffold(
      appBar: AppBar(title: const Text('Pair with your PC')),
      body: ListView(padding: const EdgeInsets.all(20), children: [
        const Muted('Use this when your sync server is down. On the PC: Server → Phone and PCs → Pair a phone. Type the address and the 6-digit code it shows.'),
        const SizedBox(height: 16),
        if (paired != null) ...[
          Card(
            child: ListTile(
              leading: const Icon(Icons.verified_user),
              title: Text('Paired with ${paired.name}'),
              subtitle: Text('${paired.ip}:${paired.port}\nCheck: ${paired.check} (the PC shows the same)'),
              isThreeLine: true,
            ),
          ),
          TextButton(
            onPressed: () async {
              await hub.setPaired(null);
              if (mounted) setState(() => _done = null);
            },
            child: const Text('Forget this PC'),
          ),
          const SizedBox(height: 12),
        ],
        TextField(controller: _addr, keyboardType: TextInputType.url, decoration: const InputDecoration(labelText: 'PC address (shown on the PC)', hintText: '100.101.102.103')),
        const SizedBox(height: 12),
        TextField(controller: _code, keyboardType: TextInputType.number, maxLength: 7, decoration: const InputDecoration(labelText: '6-digit code')),
        if (_error != null) ErrorText(_error!),
        const SizedBox(height: 8),
        FilledButton(onPressed: _busy ? null : _pair, child: Padding(padding: const EdgeInsets.all(12), child: Text(_busy ? 'Pairing…' : 'Pair'))),
        const SizedBox(height: 12),
        const Muted('Only works on Tailscale or your home Wi-Fi. The connection is encrypted; this phone remembers the PC\'s certificate. Remove the phone on the PC any time.'),
      ]),
    );
  }
}
