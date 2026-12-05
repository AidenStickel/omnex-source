// Statistics: the same usage report as the desktop Analytics page, for this
// month, 7 days, 30 days or all time.
import 'package:material_ui/material_ui.dart';

import 'omnex_api.dart';
import 'theme.dart';
import 'ui.dart';

class StatsTab extends StatefulWidget {
  const StatsTab({super.key});
  @override
  State<StatsTab> createState() => _StatsTabState();
}

class _StatsTabState extends State<StatsTab> {
  String _range = 'month';
  Map<String, dynamic>? _r;
  String? _error;
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final r = await HubScope.of(context).stats(_range);
      if (!mounted) return;
      setState(() {
        _r = r;
        _error = null;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = friendlyError(e);
        _loading = false;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = PaletteScope.of(context);
    final r = _r;
    final f = (r?['forecast'] ?? const {}) as Map;
    final sv = (r?['savings'] ?? const {}) as Map;
    final models = (r?['models'] ?? const []) as List;
    final projects = (r?['projects'] ?? const []) as List;
    final convs = (r?['conversations'] ?? const []) as List;
    final daily = (r?['daily'] ?? const []) as List;
    final heat = (r?['heatmap'] ?? const []) as List;
    return RefreshIndicator(
      onRefresh: _load,
      child: ListView(padding: const EdgeInsets.all(16), children: [
        SegmentedButton<String>(
          segments: const [
            ButtonSegment(value: 'month', label: Text('Month')),
            ButtonSegment(value: '7d', label: Text('7 days')),
            ButtonSegment(value: '30d', label: Text('30 days')),
            ButtonSegment(value: 'all', label: Text('All')),
          ],
          selected: {_range},
          showSelectedIcon: false,
          onSelectionChanged: (s) {
            _range = s.first;
            _load();
          },
        ),
        if (_error != null) ErrorText(_error!),
        if (_loading && r == null) const Padding(padding: EdgeInsets.all(24), child: Center(child: CircularProgressIndicator())),
        if (!_loading && r == null && _error == null)
          const Padding(padding: EdgeInsets.all(24), child: Muted('No statistics yet. Your PC publishes them every 10 minutes, or right away over the live link.')),
        if (r != null) ...[
          if (r['snapshotAt'] != null) Padding(padding: const EdgeInsets.only(top: 8), child: Muted('From your PC ${agoText(r['snapshotAt'] as int)}')),
          const SizedBox(height: 8),
          tileGrid([
            StatTile('Spent', money(r['costUsd'] as num?), sub: (r['unpriced'] ?? 0) as int > 0 ? '${r['unpriced']} unpriced' : null),
            StatTile('Requests', compact(r['requests'] as num?)),
            StatTile('Tokens in', compact(r['inputTokens'] as num?)),
            StatTile('Tokens out', compact(r['outputTokens'] as num?)),
          ]),
          if (_range == 'month') ...[
            const SectionTitle('This month'),
            tileGrid([
              StatTile('Projected', money(f['projectedUsd'] as num?),
                  color: f['overBudget'] == true ? p.bad : null, sub: 'day ${f['daysElapsed'] ?? 0} of ${f['daysInMonth'] ?? 30}'),
              StatTile('Budget', f['budgetUsd'] == null ? 'None' : money(f['budgetUsd'] as num?), sub: f['overBudget'] == true ? 'On track to go over' : 'On track'),
            ]),
          ],
          tileGrid([
            StatTile('Saved by local AI', money(sv['savedUsd'] as num?), color: p.ok,
                sub: '${compact(((sv['localInputTokens'] ?? 0) as num) + ((sv['localOutputTokens'] ?? 0) as num))} local tokens'),
            StatTile('Subscriptions', '${money(r['subscriptionsMonthlyUsd'] as num?)}/mo'),
          ]),
          if (daily.isNotEmpty) ...[
            const SectionTitle('Spending by day'),
            Card(child: Padding(padding: const EdgeInsets.all(12), child: SizedBox(height: 120, child: DailyBars(daily, color: p.accent)))),
          ],
          if (models.isNotEmpty) ...[
            const SectionTitle('Models'),
            for (final m in models.take(12))
              Card(
                child: ListTile(
                  dense: true,
                  title: Text('${m['model']}', overflow: TextOverflow.ellipsis),
                  subtitle: Text('${providerLabel((m['providerId'] ?? '') as String)} · ${compact(m['requests'] as num?)} requests · ${compact(((m['inputTokens'] ?? 0) as num) + ((m['outputTokens'] ?? 0) as num))} tokens'),
                  trailing: Text(money(m['costUsd'] as num?), style: const TextStyle(fontWeight: FontWeight.w700)),
                ),
              ),
          ],
          if (projects.isNotEmpty) ...[
            const SectionTitle('Projects'),
            for (final x in projects.take(8)) _named(x as Map),
          ],
          if (convs.isNotEmpty) ...[
            const SectionTitle('Most expensive chats'),
            for (final x in convs.take(8)) _named(x as Map),
          ],
          if (heat.length == 7) ...[
            const SectionTitle('When you use AI'),
            Card(child: Padding(padding: const EdgeInsets.all(12), child: Heatmap(heat, color: p.accent, muted: p.muted))),
          ],
        ],
      ]),
    );
  }

  Widget _named(Map x) => Card(
        child: ListTile(
          dense: true,
          title: Text('${x['name']}', overflow: TextOverflow.ellipsis),
          subtitle: Text('${compact(x['requests'] as num?)} requests · ${compact(x['tokens'] as num?)} tokens'),
          trailing: Text(money(x['costUsd'] as num?), style: const TextStyle(fontWeight: FontWeight.w700)),
        ),
      );
}

class DailyBars extends StatelessWidget {
  final List days;
  final Color color;
  const DailyBars(this.days, {super.key, required this.color});
  @override
  Widget build(BuildContext context) {
    final shown = days.length > 31 ? days.sublist(days.length - 31) : days;
    final cost = [for (final d in shown) ((d['costUsd'] ?? 0) as num).toDouble()];
    final reqs = [for (final d in shown) ((d['requests'] ?? 0) as num).toDouble()];
    // Spending when there is any, otherwise requests (all-local usage costs nothing).
    final vals = cost.any((v) => v > 0) ? cost : reqs;
    final max = vals.fold<double>(0, (a, b) => b > a ? b : a);
    return Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
      for (var i = 0; i < vals.length; i++)
        Expanded(
          child: Tooltip(
            message: '${shown[i]['day']}: ${money(cost[i])} · ${reqs[i].toInt()} requests',
            child: Container(
              margin: const EdgeInsets.symmetric(horizontal: 1),
              height: max == 0 ? 2 : (2 + 110 * vals[i] / max),
              decoration: BoxDecoration(color: color, borderRadius: BorderRadius.circular(2)),
            ),
          ),
        ),
    ]);
  }
}

class Heatmap extends StatelessWidget {
  final List rows;
  final Color color, muted;
  const Heatmap(this.rows, {super.key, required this.color, required this.muted});
  @override
  Widget build(BuildContext context) {
    const names = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    var max = 0;
    for (final r in rows) {
      for (final v in (r as List)) {
        if ((v as int) > max) max = v;
      }
    }
    return Column(children: [
      for (var d = 0; d < 7; d++)
        Padding(
          padding: const EdgeInsets.symmetric(vertical: 1),
          child: Row(children: [
            SizedBox(width: 32, child: Text(names[d], style: TextStyle(fontSize: 10, color: muted))),
            for (var h = 0; h < 24; h++)
              Expanded(
                child: AspectRatio(
                  aspectRatio: 1,
                  child: Container(
                    margin: const EdgeInsets.all(0.8),
                    decoration: BoxDecoration(
                      color: max == 0 ? muted.withValues(alpha: 0.1) : color.withValues(alpha: 0.08 + 0.92 * ((rows[d] as List)[h] as int) / max),
                      borderRadius: BorderRadius.circular(2),
                    ),
                  ),
                ),
              ),
          ]),
        ),
      Row(children: [const SizedBox(width: 32), Muted('12 AM'), const Spacer(), Muted('12 PM'), const Spacer(), Muted('11 PM')]),
    ]);
  }
}
