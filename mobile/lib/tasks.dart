// Tasks: every automation task on your PC (approve, pause, resume, cancel,
// retry) and the prompts you queued from this phone.
import 'dart:async';

import 'package:material_ui/material_ui.dart';

import 'omnex_api.dart';
import 'theme.dart';
import 'ui.dart';

/// Which actions the PC accepts in each state (automation::task_action).
List<(String, String, IconData)> actionsFor(String s) => [
      if (['blocked', 'paused', 'queued', 'ready'].contains(s)) ('approve', 'Approve', Icons.check),
      if (['queued', 'ready', 'waiting_limit', 'blocked'].contains(s)) ('pause', 'Pause', Icons.pause),
      if (['paused', 'blocked'].contains(s)) ('resume', 'Resume', Icons.play_arrow),
      if (['failed', 'unknown_submission', 'cancelled', 'completed'].contains(s)) ('retry', 'Retry', Icons.replay),
      if (['queued', 'ready', 'waiting_limit', 'paused', 'blocked', 'unknown_submission', 'failed'].contains(s)) ('cancel', 'Cancel', Icons.close),
    ];

class TasksTab extends StatefulWidget {
  const TasksTab({super.key});
  @override
  State<TasksTab> createState() => _TasksTabState();
}

class _TasksTabState extends State<TasksTab> {
  final _api = OmnexApi();
  int _view = 0;
  List<Map<String, dynamic>> _all = [];
  List<PhoneRequest> _requests = [];
  Map<String, TaskInfo> _tasks = {};
  String? _error;
  bool _loading = true;
  String _filter = 'active';
  Timer? _timer;
  bool _shown = true;
  /// 5.12: tasks with an action on the way (their buttons wait).
  final Set<String> _busy = {};

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => refresh());
    // 5.12: only while the Tasks tab is on screen.
    _timer = Timer.periodic(const Duration(seconds: 20), (_) {
      if (onScreen(this)) refresh();
    });
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final shown = TabActive.of(context);
    if (shown && !_shown) refresh();
    _shown = shown;
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  Future<void> refresh() async {
    try {
      // 5.12: up to 100 tasks over the live link (the sync snapshot carries the 40 newest).
      final all = await HubScope.of(context).tasks();
      final reqs = await _api.requests();
      final tasks = await _api.tasks([for (final r in reqs) if (r.taskId != null) r.taskId!]);
      if (!mounted) return;
      setState(() {
        _all = all;
        _requests = reqs;
        _tasks = tasks;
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

  Future<void> _act(String id, String action) async {
    if (_busy.contains(id)) return;
    setState(() => _busy.add(id));
    try {
      await HubScope.of(context).control({'type': 'task', 'action': action, 'id': id});
      if (mounted) toast(context, 'Done.');
    } catch (e) {
      if (mounted) toast(context, friendlyError(e));
    } finally {
      if (mounted) setState(() => _busy.remove(id));
    }
    await refresh();
  }

  @override
  Widget build(BuildContext context) {
    final p = PaletteScope.of(context);
    const done = ['completed', 'cancelled'];
    final shown = _all.where((t) => switch (_filter) {
          'active' => !done.contains(t['state']),
          'done' => done.contains(t['state']),
          _ => true,
        });
    return Scaffold(
      floatingActionButton: FloatingActionButton.extended(
        onPressed: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const QueueScreen())).then((_) => refresh()),
        icon: const Icon(Icons.schedule_send),
        label: const Text('Queue'),
      ),
      body: RefreshIndicator(
        onRefresh: refresh,
        child: ListView(padding: const EdgeInsets.fromLTRB(16, 16, 16, 96), children: [
          SegmentedButton<int>(
            segments: const [ButtonSegment(value: 0, label: Text('All tasks')), ButtonSegment(value: 1, label: Text('From this phone'))],
            selected: {_view},
            showSelectedIcon: false,
            onSelectionChanged: (s) => setState(() => _view = s.first),
          ),
          if (_error != null) ErrorText(_error!),
          if (_loading) const Padding(padding: EdgeInsets.all(24), child: Center(child: CircularProgressIndicator())),
          if (_view == 0 && !_loading) ...[
            const SizedBox(height: 8),
            Wrap(spacing: 8, children: [
              for (final (v, l) in const [('active', 'Active'), ('done', 'Finished'), ('all', 'Everything')])
                ChoiceChip(label: Text(l), selected: _filter == v, onSelected: (_) => setState(() => _filter = v)),
            ]),
            if (shown.isEmpty) const Padding(padding: EdgeInsets.all(24), child: Muted('No tasks here.')),
            for (final t in shown)
              Card(
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(14, 12, 8, 6),
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text(((t['title'] ?? '') as String).isNotEmpty ? t['title'] as String : (t['prompt'] ?? '') as String,
                        maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(fontWeight: FontWeight.w600)),
                    const SizedBox(height: 4),
                    Row(children: [
                      Icon(Icons.circle, size: 9, color: stateColor((t['state'] ?? '') as String, p)),
                      const SizedBox(width: 6),
                      Expanded(
                        child: Text(
                          [
                            stateLabel((t['state'] ?? '') as String),
                            if (t['state'] == 'waiting_limit' && (t['nextRunAt'] ?? 0) as int > 0) untilText(t['nextRunAt'] as int),
                            if (t['dryRun'] == true) 'dry run',
                            '${providerLabel((t['providerId'] ?? '') as String)} · ${t['model'] ?? ''}',
                          ].join(' · '),
                          style: TextStyle(fontSize: 12, color: p.muted),
                        ),
                      ),
                    ]),
                    if (t['lastError'] != null) Padding(padding: const EdgeInsets.only(top: 4), child: Text('${t['lastError']}', style: TextStyle(color: p.bad, fontSize: 12))),
                    if (t['statusNote'] != null && t['lastError'] == null)
                      Padding(padding: const EdgeInsets.only(top: 4), child: Muted('${t['statusNote']}')),
                    // 5.6 live view: a running task expands into its answer as it's written.
                    if (['running', 'submitting'].contains(t['state']) && t['conversationId'] != null) LiveAnswer(conversationId: t['conversationId'] as String),
                    Wrap(crossAxisAlignment: WrapCrossAlignment.center, children: [
                      for (final (a, l, icon) in actionsFor((t['state'] ?? '') as String))
                        TextButton.icon(onPressed: _busy.contains(t['id']) ? null : () => _act(t['id'] as String, a), icon: Icon(icon, size: 18), label: Text(l)),
                      if (_busy.contains(t['id'])) const Padding(padding: EdgeInsets.all(8), child: SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2))),
                    ]),
                  ]),
                ),
              ),
          ],
          if (_view == 1 && !_loading) ...[
            if (_requests.isEmpty) const Padding(padding: EdgeInsets.all(24), child: Muted('Nothing queued from this phone yet. Tap Queue to send a prompt to your computer.')),
            for (final r in _requests)
              Card(
                child: ListTile(
                  title: Text(r.title.isNotEmpty ? r.title : r.prompt, maxLines: 2, overflow: TextOverflow.ellipsis),
                  subtitle: Padding(
                    padding: const EdgeInsets.only(top: 4),
                    child: Row(children: [
                      Icon(Icons.circle, size: 9, color: stateColor(_tasks[r.taskId]?.state ?? r.state, p)),
                      const SizedBox(width: 6),
                      Expanded(child: Text(_status(r))),
                    ]),
                  ),
                  trailing: const Icon(Icons.chevron_right),
                  onTap: () => Navigator.of(context)
                      .push(MaterialPageRoute(builder: (_) => TaskDetail(request: r, task: r.taskId == null ? null : _tasks[r.taskId])))
                      .then((_) => refresh()),
                ),
              ),
          ],
        ]),
      ),
    );
  }

  String _status(PhoneRequest r) {
    final t = r.taskId == null ? null : _tasks[r.taskId];
    if (t == null) return stateLabel(r.state);
    if (t.state == 'waiting_limit' && t.nextRunAt > 0) return '${stateLabel(t.state)} · ${untilText(t.nextRunAt)}';
    return stateLabel(t.state);
  }
}

class QueueScreen extends StatefulWidget {
  const QueueScreen({super.key});
  @override
  State<QueueScreen> createState() => _QueueScreenState();
}

class _QueueScreenState extends State<QueueScreen> {
  final _api = OmnexApi();
  final _prompt = TextEditingController(), _title = TextEditingController();
  List<Project> _projects = [];
  List<ModelChoice> _models = [];
  String? _project;
  ModelChoice? _model;
  bool _busy = false;
  String? _msg;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    try {
      final hub = HubScope.of(context);
      final projects = await _api.projects();
      final groups = await hub.models();
      final models = [
        for (final g in groups)
          if (g.available)
            for (final m in g.models) ModelChoice(g.providerId, m.id)
      ];
      if (!mounted) return;
      setState(() {
        _projects = projects;
        _models = models;
        _project ??= _projects.isEmpty ? null : _projects.first.id;
      });
    } catch (e) {
      if (mounted) setState(() => _msg = friendlyError(e));
    }
  }

  Future<void> _queue() async {
    setState(() {
      _busy = true;
      _msg = null;
    });
    try {
      await _api.queue(prompt: _prompt.text, title: _title.text, projectId: _project, model: _model);
      if (!mounted) return;
      toast(context, 'Sent to your computer. It runs as soon as it can.');
      Navigator.of(context).pop();
    } catch (e) {
      if (mounted) setState(() => _msg = friendlyError(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Queue a task')),
      body: ListView(padding: const EdgeInsets.all(16), children: [
        const Muted('It runs on your computer, even after a usage limit resets. The answer shows up in Tasks.'),
        const SizedBox(height: 16),
        TextField(controller: _prompt, minLines: 5, maxLines: 12, decoration: const InputDecoration(hintText: 'What should Omnex do?')),
        const SizedBox(height: 12),
        TextField(controller: _title, decoration: const InputDecoration(labelText: 'Title (optional)')),
        const SizedBox(height: 12),
        DropdownButtonFormField<String>(
          initialValue: _project,
          decoration: const InputDecoration(labelText: 'Project'),
          items: [for (final p in _projects) DropdownMenuItem(value: p.id, child: Text(p.name))],
          onChanged: (v) => setState(() => _project = v),
        ),
        const SizedBox(height: 12),
        DropdownButtonFormField<ModelChoice?>(
          initialValue: _model,
          isExpanded: true,
          decoration: const InputDecoration(labelText: 'Model'),
          items: [
            const DropdownMenuItem<ModelChoice?>(value: null, child: Text("Project's default model")),
            for (final m in _models) DropdownMenuItem<ModelChoice?>(value: m, child: Text(m.label, overflow: TextOverflow.ellipsis)),
          ],
          onChanged: (v) => setState(() => _model = v),
        ),
        if (_msg != null) ErrorText(_msg!),
        const SizedBox(height: 20),
        FilledButton.icon(
          onPressed: _busy ? null : _queue,
          icon: const Icon(Icons.send),
          label: Padding(padding: const EdgeInsets.all(12), child: Text(_busy ? 'Sending…' : 'Send to my computer')),
        ),
      ]),
    );
  }
}

class TaskDetail extends StatefulWidget {
  final PhoneRequest request;
  final TaskInfo? task;
  const TaskDetail({super.key, required this.request, this.task});
  @override
  State<TaskDetail> createState() => _TaskDetailState();
}

class _TaskDetailState extends State<TaskDetail> {
  final _api = OmnexApi();
  String? _answer, _error;
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final id = widget.request.taskId;
      final a = id == null ? null : await _api.answer(id);
      if (!mounted) return;
      setState(() {
        _answer = a;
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
    final r = widget.request, t = widget.task;
    return Scaffold(
      appBar: AppBar(title: const Text('Task')),
      body: ListView(padding: const EdgeInsets.all(16), children: [
        Text(stateLabel(t?.state ?? r.state), style: TextStyle(fontSize: 18, fontWeight: FontWeight.w700, color: p.accent)),
        if (r.reason != null) ErrorText(r.reason!),
        if (t?.lastError != null) ErrorText(t!.lastError!),
        if (t?.statusNote != null) Padding(padding: const EdgeInsets.only(top: 6), child: Muted(t!.statusNote!)),
        const SectionTitle('Prompt'),
        Card(child: Padding(padding: const EdgeInsets.all(12), child: SelectableText(r.prompt))),
        const SectionTitle('Answer'),
        if (_loading) const Padding(padding: EdgeInsets.all(16), child: Center(child: CircularProgressIndicator())),
        if (_error != null) ErrorText(_error!),
        if (!_loading && _error == null)
          Card(
            child: Padding(
              padding: const EdgeInsets.all(12),
              child: SelectableText(_answer ?? 'No answer yet. It appears here after your computer runs the task.',
                  style: TextStyle(color: _answer == null ? p.muted : null)),
            ),
          ),
        if (r.state == 'new') ...[
          const SizedBox(height: 20),
          OutlinedButton(
            onPressed: () async {
              // 5.12: a failed withdraw says so instead of failing silently.
              try {
                await _api.withdraw(r.id);
                if (context.mounted) Navigator.of(context).pop();
              } catch (e) {
                if (context.mounted) toast(context, friendlyError(e));
              }
            },
            child: const Text('Withdraw (not picked up yet)'),
          ),
        ],
      ]),
    );
  }
}

/// 5.6: progress card for a running task that expands into its live answer
/// (refreshed every 2 seconds while open).
class LiveAnswer extends StatefulWidget {
  final String conversationId;
  const LiveAnswer({super.key, required this.conversationId});
  @override
  State<LiveAnswer> createState() => _LiveAnswerState();
}

class _LiveAnswerState extends State<LiveAnswer> {
  bool _open = false;
  String _text = '';
  final _started = DateTime.now();
  Timer? _timer;

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  Future<void> _poll() async {
    try {
      final msgs = await HubScope.of(context).messages(widget.conversationId);
      final last = msgs.lastWhere((m) => m['role'] == 'assistant', orElse: () => const {});
      if (mounted) setState(() => _text = (last['content'] ?? '') as String);
    } catch (_) {}
  }

  void _toggle() {
    setState(() => _open = !_open);
    _timer?.cancel();
    if (_open) {
      _poll();
      _timer = Timer.periodic(const Duration(seconds: 2), (_) => _poll());
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = PaletteScope.of(context);
    final secs = DateTime.now().difference(_started).inSeconds;
    return Padding(
      padding: const EdgeInsets.only(top: 6),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        LinearProgressIndicator(color: p.accent, minHeight: 3),
        TextButton.icon(
          onPressed: _toggle,
          icon: Icon(_open ? Icons.expand_less : Icons.visibility_outlined, size: 18),
          label: Text(_open ? 'Hide live answer' : 'Watch live (${secs ~/ 60}m ${secs % 60}s)'),
        ),
        if (_open)
          Container(
            width: double.infinity,
            constraints: const BoxConstraints(maxHeight: 260),
            padding: const EdgeInsets.all(10),
            decoration: BoxDecoration(color: p.bg, borderRadius: BorderRadius.circular(8)),
            child: SingleChildScrollView(reverse: true, child: Text(_text.isEmpty ? 'Waiting for the first words…' : _text, style: TextStyle(color: _text.isEmpty ? p.muted : p.text, height: 1.4))),
          ),
      ]),
    );
  }
}
