// N204: Improve on the phone. Whether it runs, Start or Stop, and up to five changes waiting for you
// with Approve and Reject. Everything comes from the PC's status snapshot (`improve`) and goes back as
// an `improve` control; the PC does the work.
import 'package:material_ui/material_ui.dart';

import 'theme.dart';
import 'ui.dart';

/// The control the phone sends (pure, for tests).
Map<String, dynamic> improveAction(String action, [String? id]) => {'type': 'improve', 'action': action, 'id': ?id};

/// The waiting changes in the snapshot: (id, title, area) (pure, for tests).
List<({String id, String title, String track})> waitingRows(dynamic card) {
  final out = <({String id, String title, String track})>[];
  if (card is! Map) return out;
  for (final r in (card['waiting'] as List? ?? const [])) {
    if (r is! Map || r['id'] is! String) continue;
    out.add((id: r['id'] as String, title: (r['title'] ?? '') as String, track: (r['track'] ?? '') as String));
  }
  return out;
}

class ImproveCard extends StatefulWidget {
  final Map<String, dynamic> status;
  final Future<void> Function() onChanged;
  const ImproveCard({super.key, required this.status, required this.onChanged});
  @override
  State<ImproveCard> createState() => _ImproveCardState();
}

class _ImproveCardState extends State<ImproveCard> {
  String _busy = '';

  Future<void> _send(String action, [String? id]) async {
    setState(() => _busy = id ?? action);
    try {
      await HubScope.of(context).control(improveAction(action, id));
      if (mounted) toast(context, switch (action) { 'stop' => 'Improve stopped.', 'start' => 'Improve is running.', 'approve' => 'Approved and put in use.', _ => 'Rejected.' });
      await widget.onChanged();
    } catch (e) {
      if (mounted) toast(context, friendlyError(e));
    }
    if (mounted) setState(() => _busy = '');
  }

  @override
  Widget build(BuildContext context) {
    final p = PaletteScope.of(context);
    final c = widget.status['improve'];
    if (c is! Map) return const SizedBox.shrink();
    final on = c['running'] == true;
    final rows = waitingRows(c);
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      const SectionTitle('Improve'),
      Card(
        child: Padding(
          padding: const EdgeInsets.all(12),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Row(children: [
              Expanded(child: Text(on ? 'Running' : 'Stopped', style: TextStyle(fontWeight: FontWeight.w700, color: on ? p.ok : p.muted))),
              FilledButton(onPressed: _busy.isNotEmpty ? null : () => _send(on ? 'stop' : 'start'), child: Text(on ? 'Stop' : 'Start')),
            ]),
            if (rows.isNotEmpty) ...[
              const SizedBox(height: 8),
              Text('Waiting for you (${c['waitingCount'] ?? rows.length})', style: const TextStyle(fontWeight: FontWeight.w600)),
              for (final r in rows)
                Padding(
                  padding: const EdgeInsets.only(top: 6),
                  child: Row(children: [
                    Expanded(child: Text(r.title, maxLines: 2, overflow: TextOverflow.ellipsis)),
                    TextButton(onPressed: _busy.isNotEmpty ? null : () => _send('reject', r.id), child: const Text('Reject')),
                    FilledButton(onPressed: _busy.isNotEmpty ? null : () => _send('approve', r.id), child: const Text('Approve')),
                  ]),
                ),
            ] else
              const Muted('Nothing waiting for you.'),
          ]),
        ),
      ),
    ]);
  }
}
