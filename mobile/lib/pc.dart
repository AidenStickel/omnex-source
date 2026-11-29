// PC: automation on/off and dry run, local AI servers, hardware, emergency
// stop. Notifications: the PC's latest notices and how to get push alerts.
import 'dart:async';

import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import 'home.dart';
import 'omnex_api.dart';
import 'theme.dart';
import 'ui.dart';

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

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
    _timer = Timer.periodic(const Duration(seconds: 30), (_) => _load());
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
  String? _topicUrl, _error;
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
      final n = await OmnexApi().settingJson('mobile.ntfy');
      if (!mounted) return;
      setState(() {
        _notes = (s?['notifications'] ?? const []) as List;
        _topicUrl = n is Map && n['server'] != null && n['topic'] != null ? '${n['server']}/${n['topic']}' : null;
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
          const SectionTitle('Push alerts on this phone'),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(14),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                if (_topicUrl == null)
                  const Muted('Not set up yet. On your PC: Omnex → Settings → Omnex Mobile → Phone notifications → Set up.')
                else ...[
                  const Text('1. Install the free ntfy app from the Play Store.\n2. In ntfy, tap + and paste this address (Use another server is filled in for you).\n3. Keep Tailscale on.'),
                  const SizedBox(height: 10),
                  SelectableText(_topicUrl!, style: const TextStyle(fontFamily: 'monospace', fontSize: 12)),
                  const SizedBox(height: 6),
                  OutlinedButton.icon(
                    onPressed: () async {
                      await Clipboard.setData(ClipboardData(text: _topicUrl!));
                      if (context.mounted) toast(context, 'Copied.');
                    },
                    icon: const Icon(Icons.copy, size: 18),
                    label: const Text('Copy address'),
                  ),
                ],
              ]),
            ),
          ),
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
