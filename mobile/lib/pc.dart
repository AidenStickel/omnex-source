// PC: automation on/off and dry run, local AI servers, hardware, emergency
// stop. Notifications: the PC's latest notices and how to get push alerts.
import 'dart:async';
import 'dart:convert';

import 'package:material_ui/material_ui.dart';

import 'home.dart';
import 'phone_notify.dart';
import 'phone_push.dart';
import 'theme.dart';
import 'ui.dart';
import 'home_pc.dart';

class PcTab extends StatefulWidget {
  const PcTab({super.key});
  @override
  State<PcTab> createState() => _PcTabState();
}

class _PcTabState extends State<PcTab> {
  Map<String, dynamic>? _s;
  String? _error, _busy;
  bool _loading = true;
  Timer? _timer;
  bool _shown = true;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
    // 5.12: only while the PC tab is on screen.
    _timer = Timer.periodic(const Duration(seconds: 30), (_) {
      if (onScreen(this)) _load();
    });
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final shown = TabActive.of(context);
    if (shown && !_shown) _load();
    _shown = shown;
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  Future<void> _load() async {
    try {
      final s = await HubScope.of(context).status();
      if (!mounted) return;
      setState(() {
        _s = s;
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

  Future<void> _do(String label, Map<String, dynamic> action) async {
    setState(() => _busy = label);
    try {
      await HubScope.of(context).control(action);
      if (mounted) toast(context, '$label: done.');
    } catch (e) {
      if (mounted) toast(context, friendlyError(e));
    } finally {
      if (mounted) setState(() => _busy = null);
    }
    await _load();
  }

  Future<void> _emergency() async {
    final yes = await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        title: const Text('Emergency stop?'),
        content: const Text('Stops every running task and turns automation off on your PC. You can turn it back on here.'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Cancel')),
          FilledButton(style: FilledButton.styleFrom(backgroundColor: bad), onPressed: () => Navigator.pop(c, true), child: const Text('Stop everything')),
        ],
      ),
    );
    if (yes == true) await _do('Emergency stop', {'type': 'emergencyStop'});
  }

  @override
  Widget build(BuildContext context) {
    final p = PaletteScope.of(context);
    final s = _s;
    final auto = (s?['automation'] ?? const {}) as Map;
    final servers = (s?['servers'] ?? const []) as List;
    final hw = (s?['hardware'] ?? const {}) as Map;
    final on = auto['enabled'] == true, dry = auto['dryRun'] == true;
    String gb(num? b) => b == null ? '?' : '${(b / 1073741824).toStringAsFixed(1)} GB';
    return RefreshIndicator(
      onRefresh: _load,
      child: ListView(padding: const EdgeInsets.all(16), children: [
        if (_error != null) ErrorText(_error!),
        if (_loading) const Padding(padding: EdgeInsets.all(24), child: Center(child: CircularProgressIndicator())),
        if (!_loading && s == null && _error == null) const Muted('Your PC has not published its status yet.'),
        if (s != null) ...[
          Text((s['name'] ?? 'Your PC') as String, style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w800)),
          Muted('Omnex ${s['version'] ?? ''} · updated ${agoText((s['at'] ?? 0) as int)}'),
          if (_busy != null) Padding(padding: const EdgeInsets.only(top: 8), child: LinearProgressIndicator(color: p.accent)),
          const SectionTitle('Automation'),
          Card(
            child: Column(children: [
              SwitchListTile(
                title: const Text('Run tasks automatically'),
                subtitle: Text(auto['healthy'] == false && on ? 'Not responding · ${auto['lastError'] ?? 'check the PC'}' : (auto['busy'] == true ? 'Working on a task' : 'Idle')),
                value: on,
                onChanged: _busy != null ? null : (v) => _do(v ? 'Automation on' : 'Automation off', {'type': 'automation', 'enabled': v}),
              ),
              SwitchListTile(
                title: const Text('Dry run'),
                subtitle: const Text('Rehearse tasks without sending them to an AI'),
                value: dry,
                onChanged: _busy != null ? null : (v) => _do(v ? 'Dry run on' : 'Dry run off', {'type': 'automation', 'dryRun': v}),
              ),
            ]),
          ),
          // Phone voice update: home AI engines, graphics card mode and Learn.
          const SectionTitle('Home AI'),
          const HomePcCard(),
          const SectionTitle('Workflows'),
          const WorkflowsCard(),
          const SectionTitle('Local AI servers'),
          for (final sv in servers)
            Card(
              child: ListTile(
                leading: Icon(Icons.dns, color: sv['running'] == true ? ok : p.muted),
                title: Text('${sv['label']}'),
                subtitle: Text(sv['running'] == true ? 'Running' : (sv['installed'] == false ? 'Not installed' : 'Stopped')),
                trailing: sv['installed'] == false
                    ? null
                    : TextButton(
                        onPressed: _busy != null
                            ? null
                            : () => _do('${sv['label']} ${sv['running'] == true ? 'stop' : 'start'}',
                                {'type': 'server', 'provider': sv['id'], 'action': sv['running'] == true ? 'stop' : 'start'}),
                        child: Text(sv['running'] == true ? 'Stop' : 'Start'),
                      ),
              ),
            ),
          if (hw.isNotEmpty) ...[
            const SectionTitle('Hardware'),
            tileGrid([
              StatTile('Processor', '${hw['cores'] ?? '?'} cores', sub: '${hw['cpu'] ?? ''}'),
              StatTile('Memory free', gb(hw['availableRam'] as num?), sub: 'of ${gb(hw['totalRam'] as num?)}'),
            ]),
          ],
          const SectionTitle('Safety'),
          FilledButton.icon(
            style: FilledButton.styleFrom(backgroundColor: bad, foregroundColor: Colors.white),
            onPressed: _busy != null ? null : _emergency,
            icon: const Icon(Icons.front_hand),
            label: const Padding(padding: EdgeInsets.all(12), child: Text('Emergency stop')),
          ),
          const SizedBox(height: 8),
          const Muted('Every control from the phone is written to the audit log on your PC.'),
        ],
      ]),
    );
  }
}

class NotificationsScreen extends StatefulWidget {
  const NotificationsScreen({super.key});
  @override
  State<NotificationsScreen> createState() => _NotificationsScreenState();
}

class _NotificationsScreenState extends State<NotificationsScreen> {
  List _notes = [];
  String? _error;
  bool _on = true;
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    try {
      final hub = HubScope.of(context);
      final s = await hub.status();
      final on = await PhoneNotify.enabled();
      if (!mounted) return;
      setState(() {
        _notes = (s?['notifications'] ?? const []) as List;
        _on = on;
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
    return Scaffold(
      appBar: AppBar(title: const Text('Notifications')),
      body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(padding: const EdgeInsets.all(16), children: [
          const SectionTitle('Alerts on this phone'),
          Card(
            child: SwitchListTile(
              title: const Text('Show notifications'),
              subtitle: const Text('Task finished, usage out or back, spending and update alerts from your PC, as normal Android notifications. No extra app needed. Checked about every 15 minutes in the background and whenever Omnex is open.'),
              value: _on,
              onChanged: (v) async {
                await PhoneNotify.setEnabled(v);
                setState(() => _on = v);
              },
            ),
          ),
          const InstantAlertsCard(), // N204
          const SectionTitle('Latest from your PC'),
          if (_error != null) ErrorText(_error!),
          if (_loading) const Padding(padding: EdgeInsets.all(24), child: Center(child: CircularProgressIndicator())),
          if (!_loading && _notes.isEmpty && _error == null) const Muted('No notifications.'),
          for (final n in _notes) NotificationTile(n as Map),
        ]),
      ),
    );
  }
}

/// 5.6: run a saved workflow (AI team) on your PC from the phone.
class WorkflowsCard extends StatefulWidget {
  const WorkflowsCard({super.key});
  @override
  State<WorkflowsCard> createState() => _WorkflowsCardState();
}

class _WorkflowsCardState extends State<WorkflowsCard> {
  List<Map<String, dynamic>> _defs = [];
  String? _busy;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    try {
      final rows = await HubScope.of(context).api.settingsWithPrefix('workflow.def.');
      final defs = <Map<String, dynamic>>[];
      for (final v in rows.values) {
        try {
          defs.add(Map<String, dynamic>.from(jsonDecode(v) as Map));
        } catch (_) {}
      }
      defs.sort((a, b) => '${a['graph']?['name']}'.compareTo('${b['graph']?['name']}'));
      if (mounted) setState(() => _defs = defs);
    } catch (_) {}
  }

  Future<void> _run(Map<String, dynamic> d) async {
    final input = TextEditingController(text: (d['input'] ?? '') as String);
    final ok = await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        title: Text('Run ${d['graph']?['name'] ?? 'workflow'}'),
        content: TextField(controller: input, minLines: 2, maxLines: 6, decoration: const InputDecoration(labelText: 'What should the team work on?')),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Cancel')),
          FilledButton(onPressed: () => Navigator.pop(c, true), child: const Text('Run on my PC')),
        ],
      ),
    );
    if (ok != true || !mounted) return;
    setState(() => _busy = d['id'] as String?);
    try {
      await HubScope.of(context).control({'type': 'workflow', 'id': d['id'], 'input': input.text});
      if (mounted) toast(context, 'Started. Follow the steps in Tasks.');
    } catch (e) {
      if (mounted) toast(context, friendlyError(e));
    } finally {
      if (mounted) setState(() => _busy = null);
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_defs.isEmpty) {
      return const Card(child: ListTile(leading: Icon(Icons.account_tree_outlined), title: Text('No saved workflows'), subtitle: Text('Build an AI team in Omnex on your PC: Automation → Workflows → Save.')));
    }
    return Card(
      child: Column(children: [
        for (final d in _defs)
          ListTile(
            leading: const Icon(Icons.account_tree_outlined),
            title: Text('${d['graph']?['name'] ?? 'Workflow'}'),
            subtitle: Text('${(d['graph']?['nodes'] as List?)?.length ?? 0} steps${(d['scheduleTime'] ?? '') != '' ? ' · ${d['scheduleDays'] == 'weekdays' ? 'weekdays' : 'daily'} at ${d['scheduleTime']}' : ''}'),
            trailing: _busy == d['id'] ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2)) : const Icon(Icons.play_arrow),
            onTap: _busy == null ? () => _run(d) : null,
          ),
      ]),
    );
  }
}
