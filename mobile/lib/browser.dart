// 5.11 (N166): browser tasks from the phone. Claude or ChatGPT does a task in the
// browser on your PC through the Omnex extension; from here you start tasks,
// watch their steps and answer when one needs you (Allow / Deny, a purchase,
// a sign-in, a blocked site or a question). Every action is one POST /v1/chrome
// over the live link (Hub.browser), the same actions the PC's Browser page runs
// (src-tauri/src/chrome/mod.rs, dispatch).
import 'dart:async';

import 'package:material_ui/material_ui.dart';

import 'theme.dart';
import 'ui.dart';

String? _str(dynamic v) => v is String && v.trim().isNotEmpty ? v : null;
List<Map<String, dynamic>> _maps(dynamic v) => [
      for (final x in (v is List ? v : const []))
        if (x is Map) Map<String, dynamic>.from(x)
    ];
Map<String, dynamic>? _mapOrNull(dynamic v) => v is Map ? Map<String, dynamic>.from(v) : null;

/// Label for a task's status, like the desktop (src/lib/chrome.ts, STATUS_LABEL).
String browserStatus(dynamic s) => switch (s) {
      'queued' => 'Queued',
      'running' => 'Working',
      'waiting' => 'Needs you',
      'done' => 'Done',
      'stopped' => 'Stopped by you',
      _ => 'Stopped',
    };

class BrowserScreen extends StatefulWidget {
  const BrowserScreen({super.key});
  @override
  State<BrowserScreen> createState() => _BrowserScreenState();
}

class _BrowserScreenState extends State<BrowserScreen> {
  Map<String, dynamic>? _state;
  String? _error;
  Timer? _timer;
  final _goal = TextEditingController();
  /// 5.12: a task start on the way (Run waits, so a double tap can't start two).
  bool _starting = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
    // 5.12: only while this screen is on top and the app is open.
    _timer = Timer.periodic(const Duration(seconds: 4), (_) {
      if (onScreen(this)) _load();
    });
  }

  @override
  void dispose() {
    _timer?.cancel();
    _goal.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    if (!mounted) return;
    final hub = HubScope.of(context);
    try {
      final s = await hub.browser({'type': 'state'});
      if (mounted) setState(() { _state = _mapOrNull(s); _error = null; });
    } catch (e) {
      if (mounted) setState(() => _error = friendlyError(e));
    }
  }

  /// Runs one action. True when it worked.
  Future<bool> _act(Map<String, dynamic> action) async {
    final hub = HubScope.of(context);
    try {
      await hub.browser(action);
      await _load();
      return true;
    } catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(friendlyError(e))));
      return false;
    }
  }

  Future<void> _start() async {
    final g = _goal.text.trim();
    if (g.isEmpty || _starting) return;
    setState(() => _starting = true);
    // 5.12: the goal stays in the box until the PC has accepted it.
    if (await _act({'type': 'taskStart', 'goal': g}) && mounted && _goal.text.trim() == g) _goal.clear();
    if (mounted) setState(() => _starting = false);
  }

  @override
  Widget build(BuildContext context) {
    final tasks = _maps(_state?['tasks']);
    final browsers = _maps(_state?['browsers']);
    return Scaffold(
      appBar: AppBar(title: const Text('Browser tasks')),
      body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(padding: const EdgeInsets.all(16), children: [
          if (_error != null) Card(child: ListTile(leading: const Icon(Icons.wifi_off), title: Text(_error!))),
          // 5.12: a spinner until the PC first answers, instead of claiming the extension is off.
          if (_state == null && _error == null) const Padding(padding: EdgeInsets.all(16), child: Center(child: CircularProgressIndicator())),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(12),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                if (_state != null)
                  Text(browsers.isEmpty ? 'The Omnex extension isn\'t connected on your PC.' : 'Connected: ${browsers.map((b) => _str(b['browser']) ?? 'Browser').join(', ')}',
                      style: TextStyle(color: browsers.isEmpty ? Colors.orange : PaletteScope.of(context).muted)),
                const SizedBox(height: 8),
                TextField(controller: _goal, minLines: 2, maxLines: 4, decoration: const InputDecoration(hintText: 'What should the AI do in your browser?', border: OutlineInputBorder())),
                const SizedBox(height: 8),
                Align(
                  alignment: Alignment.centerRight,
                  child: FilledButton.icon(
                    onPressed: _starting ? null : _start,
                    icon: _starting ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2)) : const Icon(Icons.travel_explore),
                    label: Text(_starting ? 'Starting…' : 'Run in browser'),
                  ),
                ),
              ]),
            ),
          ),
          if (_state != null && tasks.isEmpty) const Padding(padding: EdgeInsets.all(24), child: Center(child: Text('No browser tasks yet.'))),
          // 5.12: keyed by task id, so a new task arriving doesn't move typed answers onto another task.
          for (final t in tasks) _TaskTile(key: ValueKey(_str(t['id']) ?? t.hashCode), t: t, onAct: _act),
        ]),
      ),
    );
  }
}

class _TaskTile extends StatefulWidget {
  final Map<String, dynamic> t;
  final Future<bool> Function(Map<String, dynamic>) onAct;
  const _TaskTile({super.key, required this.t, required this.onAct});
  @override
  State<_TaskTile> createState() => _TaskTileState();
}

class _TaskTileState extends State<_TaskTile> {
  final _answer = TextEditingController();
  bool _open = false;

  @override
  void dispose() {
    _answer.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final t = widget.t;
    final id = _str(t['id']) ?? '';
    final status = _str(t['status']) ?? '';
    final p = _mapOrNull(t['pending']);
    final steps = _maps(t['steps']);
    final live = status == 'running' || status == 'waiting' || status == 'queued';
    Future<bool> decide(bool allow, [String? text]) => widget.onAct({'type': 'taskDecide', 'id': id, 'allow': allow, 'text': text});
    final muted = PaletteScope.of(context).muted;
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Row(children: [
            Chip(label: Text(browserStatus(status)), visualDensity: VisualDensity.compact),
            const SizedBox(width: 8),
            Expanded(child: Text(_str(t['goal']) ?? '', maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(fontWeight: FontWeight.w600))),
            if (live) IconButton(tooltip: 'Stop', onPressed: () => widget.onAct({'type': 'taskStop', 'id': id}), icon: const Icon(Icons.stop_circle_outlined)),
          ]),
          if (p != null) ...[
            const SizedBox(height: 8),
            Container(
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(border: Border.all(color: Colors.orange), borderRadius: BorderRadius.circular(10)),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(p['kind'] == 'buy' ? 'Buy ${_str(p['item']) ?? '(not shown)'} for ${_str(p['total']) ?? '(not shown)'} with the card ending ${_str(p['card']) ?? '????'}?' : (_str(p['text']) ?? 'This task needs you.')),
                const SizedBox(height: 8),
                if (p['kind'] == 'ask') ...[
                  TextField(controller: _answer, decoration: const InputDecoration(hintText: 'Your answer', isDense: true)),
                  const SizedBox(height: 8),
                  Wrap(spacing: 8, children: [FilledButton(onPressed: () => decide(true, _answer.text), child: const Text('Send')), OutlinedButton(onPressed: () => decide(false), child: const Text('Stop'))]),
                ] else
                  Wrap(spacing: 8, children: [
                    FilledButton(
                        onPressed: () => decide(true),
                        child: Text(switch (p['kind']) { 'buy' => 'Buy', 'signin' => 'Continue', 'blocked' => 'Allow ${_str(p['host']) ?? 'site'}', _ => 'Allow' })),
                    OutlinedButton(onPressed: () => decide(false), child: Text(p['kind'] == 'buy' ? 'Don\'t buy' : p['kind'] == 'risky' ? 'Deny' : 'Stop')),
                  ]),
              ]),
            ),
          ],
          if ((status == 'done' || status == 'failed') && _str(t['result']) != null) Padding(padding: const EdgeInsets.only(top: 8), child: Text(_str(t['result'])!)),
          if (steps.isNotEmpty)
            TextButton(onPressed: () => setState(() => _open = !_open), child: Text(_open ? 'Hide steps' : '${steps.length} steps')),
          if (_open)
            for (final s in steps)
              Padding(
                padding: const EdgeInsets.only(bottom: 4),
                child: Text('${_str(s['action']) ?? ''} ${_str(s['detail']) ?? ''}${_str(s['msg']) != null ? ' — ${s['msg']}' : ''}', style: TextStyle(fontSize: 13, color: s['ok'] == false ? Colors.redAccent : muted)),
              ),
        ]),
      ),
    );
  }
}
