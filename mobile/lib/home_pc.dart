// Phone voice update: the newer desktop features that make sense on a phone (POST /v1/pcx,
// src-tauri/src/phone_extras.rs): home AI engines (N175), the graphics card mode (N176) and Learn (N188).
import 'dart:async';

import 'package:material_ui/material_ui.dart';

import 'theme.dart';
import 'ui.dart';

const engineLabels = {'strata': 'Strata', 'llamacpp': 'llama.cpp', 'ollama': 'Ollama', 'lmstudio': 'LM Studio'};
const modeLabels = {'code': 'Code', 'images': 'Images', 'game': 'Game'};

/// "ready" → "Ready", "external" → "Running (started outside Omnex)".
String stageLabel(String? s) => switch (s) {
      'ready' => 'Ready',
      'starting' => 'Starting…',
      'loading' => 'Loading the model…',
      'failed' => 'Failed',
      'external' => 'Running (started outside Omnex)',
      _ => 'Stopped',
    };

bool engineRunning(String? s) => s == 'ready' || s == 'starting' || s == 'loading' || s == 'external';

/// A 404 means the PC's Omnex is older than this phone feature.
String pcxError(Object e) => '$e'.contains('404') ? 'Update Omnex on your PC to see this here.' : friendlyError(e);

class HomePcCard extends StatefulWidget {
  const HomePcCard({super.key});
  @override
  State<HomePcCard> createState() => _HomePcCardState();
}

class _HomePcCardState extends State<HomePcCard> {
  Map<String, dynamic>? _s;
  String? _error;
  String? _busy;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _run('state', {'type': 'state'}));
  }

  Future<void> _run(String label, Map<String, dynamic> action) async {
    final hub = HubScope.of(context);
    if (!hub.live) {
      setState(() => _error = 'Needs the live link to your PC.');
      return;
    }
    setState(() => _busy = label);
    try {
      final v = await hub.pcx(action);
      if (mounted) {
        setState(() {
          _s = v is Map ? Map<String, dynamic>.from(v) : null;
          _error = null;
        });
      }
    } catch (e) {
      if (mounted) setState(() => _error = pcxError(e));
    } finally {
      if (mounted) setState(() => _busy = null);
    }
  }

  Future<bool> _sure(String title, String body) async =>
      await showDialog<bool>(
        context: context,
        builder: (c) => AlertDialog(title: Text(title), content: Text(body), actions: [
          TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Cancel')),
          FilledButton(onPressed: () => Navigator.pop(c, true), child: const Text('Switch')),
        ]),
      ) ==
      true;

  @override
  Widget build(BuildContext context) {
    final p = PaletteScope.of(context);
    final s = _s;
    final engines = [for (final e in (s?['engines'] as List? ?? const [])) if (e is Map) e];
    final gpu = s?['gpu'] is Map ? s!['gpu'] as Map : null;
    final learn = s?['learn'] is Map ? s!['learn'] as Map : null;
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Row(children: [
            const Expanded(child: Text('Home AI and graphics card', style: TextStyle(fontWeight: FontWeight.w700))),
            IconButton(icon: const Icon(Icons.refresh), onPressed: _busy != null ? null : () => _run('state', {'type': 'state'})),
          ]),
          if (_busy != null) LinearProgressIndicator(color: p.accent),
          if (_error != null) ErrorText(_error!),
          if (s != null && engines.isEmpty) const Muted('No home AI engines set up on the PC yet (AI & Setup → Engines).'),
          for (final e in engines)
            ListTile(
              contentPadding: EdgeInsets.zero,
              leading: Icon(Icons.memory, color: engineRunning(e['stage'] as String?) ? p.ok : p.muted),
              title: Text(engineLabels[e['kind']] ?? '${e['kind']}'),
              subtitle: Text([stageLabel(e['stage'] as String?), if ((e['model'] ?? '') != '') '${e['model']}', if (e['speed'] is num) '${(e['speed'] as num).toStringAsFixed(0)} tok/s'].join(' · ')),
              trailing: e['stage'] == 'external'
                  ? null
                  : TextButton(
                      onPressed: _busy != null
                          ? null
                          : () => _run('engine', {'type': engineRunning(e['stage'] as String?) ? 'engineStop' : 'engineStart', 'kind': e['kind']}),
                      child: Text(engineRunning(e['stage'] as String?) ? 'Stop' : 'Start'),
                    ),
            ),
          if (gpu != null) ...[
            const SizedBox(height: 6),
            const Text('Graphics card goes to'),
            const SizedBox(height: 6),
            Wrap(spacing: 8, children: [
              for (final m in modeLabels.entries)
                ChoiceChip(
                  label: Text(m.value),
                  selected: gpu['mode'] == m.key,
                  onSelected: _busy != null || gpu['mode'] == m.key
                      ? null
                      : (_) async {
                          if (await _sure('Switch to ${m.value}?', 'Your PC frees the graphics card for ${m.value.toLowerCase()} (home AI engines may stop or start).')) {
                            unawaited(_run('mode', {'type': 'gpuMode', 'mode': m.key}));
                          }
                        },
                ),
            ]),
            if (gpu['freeMb'] is num && gpu['totalMb'] is num) Muted('${((gpu['freeMb'] as num) / 1024).toStringAsFixed(1)} of ${((gpu['totalMb'] as num) / 1024).toStringAsFixed(1)} GB free'),
          ],
          if (learn != null) ...[
            const SizedBox(height: 8),
            Muted(learn['running'] == true
                ? 'Learn: reading about ${learn['topic'] ?? learn['topics'] ?? '…'} · ${learn['pages'] ?? 0} pages'
                : 'Learn: ${learn['pages'] ?? 0} pages your home AI can search'),
          ],
        ]),
      ),
    );
  }
}
