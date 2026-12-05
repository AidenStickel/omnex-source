// 5.8.4 (N107): phone parity for agents. Claude Code permission prompts with
// Allow / Deny, live plan meters with reset countdowns, and the coding agents
// working on your PC right now. Everything comes from the PC's status snapshot
// (live link, or the sync server when away).
import 'package:material_ui/material_ui.dart';

import 'theme.dart';
import 'ui.dart';

String _ai(String id) => switch (id) { 'claude-cli' => 'Claude', 'codex-cli' => 'ChatGPT', _ => id };

/// The tightest window per AI: (label, percent, resetsAt) for meters (pure, for tests).
List<({String ai, String label, double percent, int? resetsAt})> meterRows(dynamic plans) {
  final out = <({String ai, String label, double percent, int? resetsAt})>[];
  for (final p in (plans is List ? plans : const [])) {
    if (p is! Map || p['source'] == 'unavailable') continue;
    for (final w in (p['windows'] as List? ?? const [])) {
      if (w is! Map) continue;
      out.add((ai: _ai((p['providerId'] ?? '') as String), label: (w['label'] ?? '') as String, percent: ((w['percent'] ?? 0) as num).toDouble(), resetsAt: w['resetsAt'] as int?));
    }
  }
  return out;
}

class AgentsSection extends StatefulWidget {
  final Map<String, dynamic> status;
  final Future<void> Function() onChanged;
  const AgentsSection({super.key, required this.status, required this.onChanged});
  @override
  State<AgentsSection> createState() => _AgentsSectionState();
}

class _AgentsSectionState extends State<AgentsSection> {
  final _busy = <String>{};

  Future<void> _decide(Map a, bool allow) async {
    final id = a['id'] as String;
    setState(() => _busy.add(id));
    try {
      await HubScope.of(context).control({'type': 'approval', 'id': id, 'allow': allow});
      if (mounted) toast(context, allow ? 'Allowed on your PC.' : 'Denied on your PC.');
      await widget.onChanged();
    } catch (e) {
      if (mounted) toast(context, friendlyError(e));
    }
    if (mounted) setState(() => _busy.remove(id));
  }

  @override
  Widget build(BuildContext context) {
    final p = PaletteScope.of(context);
    final s = widget.status;
    final approvals = (s['approvals'] as List?) ?? const [];
    final agents = ((s['agents'] as List?) ?? const []).whereType<Map>().toList();
    final meters = meterRows(s['plans']);
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      if (approvals.isNotEmpty) ...[
        SectionTitle('Waiting for you (${approvals.length})'),
        for (final a in approvals.whereType<Map>())
          Card(
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12), side: BorderSide(color: warn.withValues(alpha: 0.6))),
            child: Padding(
              padding: const EdgeInsets.all(12),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text('Claude Code wants to use ${a['tool'] ?? 'a tool'}', style: const TextStyle(fontWeight: FontWeight.w700)),
                const SizedBox(height: 4),
                Text((a['summary'] ?? '') as String, maxLines: 4, overflow: TextOverflow.ellipsis),
                Muted('${a['project'] ?? 'a project'} · ${agoText((a['at'] ?? 0) as int)}'),
                const SizedBox(height: 8),
                Row(children: [
                  Expanded(child: OutlinedButton(onPressed: _busy.contains(a['id']) ? null : () => _decide(a, false), child: const Text('Deny'))),
                  const SizedBox(width: 10),
                  Expanded(child: FilledButton(onPressed: _busy.contains(a['id']) ? null : () => _decide(a, true), child: const Text('Allow'))),
                ]),
              ]),
            ),
          ),
      ],
      if (meters.isNotEmpty) ...[
        const SectionTitle('Plan usage'),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(12),
            child: Column(children: [
              for (final m in meters)
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 6),
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Row(children: [
                      Expanded(child: Text('${m.ai} · ${m.label}', style: const TextStyle(fontWeight: FontWeight.w600))),
                      Text('${m.percent.round()}%', style: TextStyle(color: m.percent >= 90 ? p.bad : (m.percent >= 75 ? p.warn : p.text))),
                    ]),
                    const SizedBox(height: 4),
                    ClipRRect(
                      borderRadius: BorderRadius.circular(3),
                      child: LinearProgressIndicator(
                          value: (m.percent / 100).clamp(0, 1),
                          minHeight: 6,
                          backgroundColor: p.muted.withValues(alpha: 0.15),
                          color: m.percent >= 90 ? p.bad : (m.percent >= 75 ? p.warn : p.accent)),
                    ),
                    if (m.resetsAt != null) Padding(padding: const EdgeInsets.only(top: 3), child: Muted('Resets ${untilText(m.resetsAt!)}')),
                  ]),
                ),
            ]),
          ),
        ),
      ],
      if (agents.isNotEmpty) ...[
        SectionTitle('Agents on your PC${s['approvalsOn'] == true ? '' : ''}'),
        for (final a in agents.take(8))
          Card(
            child: ListTile(
              leading: Icon(
                switch (a['status']) { 'working' || 'tool' => Icons.autorenew, 'waiting' => Icons.front_hand_outlined, 'finished' => Icons.task_alt, _ => Icons.pause_circle_outline },
                color: switch (a['status']) { 'waiting' => p.warn, 'working' || 'tool' => p.accent, _ => p.muted },
              ),
              title: Text('${_ai((a['ai'] ?? '') as String)} · ${a['project'] ?? 'session'}'),
              subtitle: Text([
                switch (a['status']) { 'working' => 'Working', 'tool' => 'Running a tool', 'waiting' => 'Waiting for you', 'finished' => 'Finished', _ => 'Idle' },
                if ((a['detail'] ?? '').toString().isNotEmpty) a['detail'].toString(),
                '${a['toolCalls'] ?? 0} tool calls · ${agoText((a['updatedAt'] ?? 0) as int)}',
              ].join(' · '), maxLines: 2, overflow: TextOverflow.ellipsis),
            ),
          ),
      ],
      if (approvals.isEmpty && s['approvalsOn'] != true && agents.isNotEmpty)
        const Muted('To approve Claude Code prompts from here, turn on "Approve from Omnex" in Omnex on your PC (Inbox).'),
    ]);
  }
}
