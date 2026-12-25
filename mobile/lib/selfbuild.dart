// N208: Build itself on the phone. The toggle (Stop), what it's doing, and up to five changes ready for you
// with Keep and Undo. Everything comes from the PC's status snapshot (`selfBuild`) and goes back as a
// `selfBuild` control; the PC does the work.
import 'package:material_ui/material_ui.dart';

import 'theme.dart';
import 'ui.dart';

/// The control the phone sends (pure, for tests).
Map<String, dynamic> selfBuildAction(String action, [String? id]) => {'type': 'selfBuild', 'action': action, 'id': ?id};

/// The ready changes in the snapshot: (id, title, isNewIdea) (pure, for tests).
List<({String id, String title, bool idea})> readyRows(dynamic card) {
  final out = <({String id, String title, bool idea})>[];
  if (card is! Map) return out;
  for (final r in (card['ready'] as List? ?? const [])) {
    if (r is! Map || r['id'] is! String) continue;
    final id = r['id'] as String;
    out.add((id: id, title: (r['title'] ?? '') as String, idea: id.startsWith('idea:')));
  }
  return out;
}

class SelfBuildCard extends StatefulWidget {
  final Map<String, dynamic> status;
  final Future<void> Function() onChanged;
  const SelfBuildCard({super.key, required this.status, required this.onChanged});
  @override
  State<SelfBuildCard> createState() => _SelfBuildCardState();
}

class _SelfBuildCardState extends State<SelfBuildCard> {
  String _busy = '';

  Future<void> _send(String action, [String? id]) async {
    setState(() => _busy = id ?? action);
    try {
      await HubScope.of(context).control(selfBuildAction(action, id));
      if (mounted) toast(context, switch (action) { 'off' => 'Build itself stopped.', 'on' => 'Build itself is on.', 'keep' => 'Kept for your Omnex.', _ => 'Taken out of Next.' });
      await widget.onChanged();
    } catch (e) {
      if (mounted) toast(context, friendlyError(e));
    }
    if (mounted) setState(() => _busy = '');
  }

  @override
  Widget build(BuildContext context) {
    final p = PaletteScope.of(context);
    final c = widget.status['selfBuild'];
    if (c is! Map || c['setUp'] != true) return const SizedBox.shrink();
    final on = c['on'] == true;
    final rows = readyRows(c);
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      const SectionTitle('Build itself'),
      Card(
        child: Padding(
          padding: const EdgeInsets.all(12),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Row(children: [
              Expanded(child: Text(on ? 'On' : 'Off', style: TextStyle(fontWeight: FontWeight.w700, color: on ? p.ok : p.muted))),
              FilledButton(
                onPressed: _busy.isNotEmpty ? null : () => _send(on ? 'off' : 'on'),
                child: Text(on ? 'Stop' : 'Turn on'),
              ),
            ]),
            if (on && (c['now'] ?? '').toString().isNotEmpty) Muted('Now: ${c['now']}'),
            Muted('Today: ${c['todayKept'] ?? 0} kept in Next, ${c['todayThrown'] ?? 0} thrown away'),
            if (rows.isNotEmpty) ...[
              const SizedBox(height: 8),
              Text('Ready for you (${c['readyCount'] ?? rows.length})', style: const TextStyle(fontWeight: FontWeight.w600)),
              for (final r in rows)
                Padding(
                  padding: const EdgeInsets.only(top: 6),
                  child: Row(children: [
                    Expanded(child: Text(r.idea ? '${r.title} (new idea)' : r.title, maxLines: 2, overflow: TextOverflow.ellipsis)),
                    TextButton(onPressed: _busy.isNotEmpty ? null : () => _send('undo', r.id), child: const Text('Undo')),
                    FilledButton(onPressed: _busy.isNotEmpty ? null : () => _send('keep', r.id), child: const Text('Keep')),
                  ]),
                ),
            ],
          ]),
        ),
      ),
    ]);
  }
}
