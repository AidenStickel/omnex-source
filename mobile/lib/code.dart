// 5.10 (N151): coding from the phone. The agent sessions of the Code page on
// your PC: a board (Needs you / Running / Done / Other), each session's live
// log with Allow / Deny, plan and question cards, the changes with line
// comments, commit, merge and pull requests, and new tasks. Every action is one
// POST /v1/code over the live link (Hub.code), the same actions the PC's own
// Code page runs (src-tauri/src/code/mod.rs, dispatch).
import 'dart:async';

import 'package:material_ui/material_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import 'theme.dart';
import 'ui.dart';

// ---------------------------------------------------------------- reading the PC's answers
// The PC may leave any field out (an older version, a session still starting),
// so every field is read through these.

String? _str(dynamic v) => v is String && v.trim().isNotEmpty ? v : null;
int _int(dynamic v) => v is num ? v.toInt() : 0;
int? _intOrNull(dynamic v) => v is num ? v.toInt() : null;
List<Map<String, dynamic>> _maps(dynamic v) => [
      for (final x in (v is List ? v : const []))
        if (x is Map) Map<String, dynamic>.from(x)
    ];
Map<String, dynamic> _map(dynamic v) => v is Map ? Map<String, dynamic>.from(v) : <String, dynamic>{};

/// N182 ACP agents ("acp:pi") by the names in the PC's agent list (the snapshot's `acp`).
final Map<String, String> _acpNames = {};

/// Remembers the ACP agents' names from a Code snapshot.
void rememberAcp(dynamic acp) {
  for (final a in (acp is Map && acp['agents'] is List ? acp['agents'] as List : const [])) {
    if (a is Map && a['id'] is String && a['name'] is String) _acpNames[a['id'] as String] = a['name'] as String;
  }
}

/// Claude Code, Codex, or an ACP agent's name (Pi, OpenCode, Gemini CLI…), like the desktop's agentName.
String agentName(dynamic agent) {
  if (agent is String && agent.startsWith('acp:')) {
    final known = _acpNames[agent];
    if (known != null) return known;
    final id = agent.substring(4);
    return id.isEmpty ? 'Agent' : id[0].toUpperCase() + id.substring(1);
  }
  return agent == 'codex' ? 'Codex' : 'Claude Code';
}

// ---------------------------------------------------------------- board

/// Board column for a session, like the desktop (src/lib/code.ts, stateOf):
/// need (waiting or out of usage), run, done (idle and not finished), fail, or idle.
/// N183: a running check counts as running and a failed one as failed (src/lib/proof.ts).
String boardState(Map s) {
  final st = s['status'];
  if (st == 'waiting' || st == 'limited') return 'need';
  if (st == 'running' || st == 'starting' || st == 'queued') return 'run';
  if (st == 'failed') return 'fail';
  if (st == 'idle' && s['finished'] == null) {
    final p = _proofState(s);
    if (p == 'running') return 'run';
    if (_checkFailed(p)) return 'fail';
    return 'done';
  }
  return 'idle';
}

String? _proofState(Map s) {
  final p = s['proof'];
  return p is Map ? _str(p['state']) : null;
}

bool _checkFailed(String? p) => p == 'fail' || p == 'timeout' || p == 'weakened';

/// N183: a stopped session says Done only with a passing check, otherwise a clear "No check".
String _doneLabel(Map s) => switch (_proofState(s)) {
      'pass' => 'Done ✓',
      'running' => 'Checking…',
      'fail' => 'Check failed',
      'timeout' => 'Check timed out',
      'weakened' => 'Tests weakened',
      'needsOk' => 'Done · Check needs your OK',
      _ => 'Done · No check',
    };

/// The board's groups in order. Other holds failed (first), stopped and finished sessions.
const boardGroups = [('need', 'Needs you'), ('run', 'Running'), ('done', 'Done'), ('other', 'Other')];

/// Sessions grouped for the board, newest first in each group; empty groups are left out.
List<({String id, String label, List<Map<String, dynamic>> sessions})> groupSessions(dynamic sessions) {
  final by = {for (final g in boardGroups) g.$1: <Map<String, dynamic>>[]};
  for (final s in _maps(sessions)) {
    if (_str(s['id']) == null) continue;
    final b = boardState(s);
    by[by.containsKey(b) ? b : 'other']!.add(s);
  }
  for (final e in by.entries) {
    e.value.sort((a, b) {
      if (e.key == 'other') {
        final f = (boardState(b) == 'fail' ? 1 : 0) - (boardState(a) == 'fail' ? 1 : 0);
        if (f != 0) return f;
      }
      return _int(b['updatedAt']).compareTo(_int(a['updatedAt']));
    });
  }
  return [
    for (final g in boardGroups)
      if (by[g.$1]!.isNotEmpty) (id: g.$1, label: g.$2, sessions: by[g.$1]!)
  ];
}

Color boardColor(String board, OmnexPalette p) => switch (board) { 'need' => warn, 'run' => p.accent, 'done' => ok, 'fail' => bad, _ => p.muted };

/// A session's status in plain words.
String sessionStatus(Map s) {
  switch (s['finished']) {
    case 'merged':
      return 'Merged';
    case 'kept':
      return 'Kept as branch';
    case 'discarded':
      return 'Discarded';
    case 'handedOff':
      return 'Moved to a new session';
  }
  return switch (s['status']) {
    'waiting' => 'Needs you',
    'limited' => 'Out of usage',
    'queued' => 'Queued',
    'starting' => 'Starting',
    'running' => 'Working',
    'idle' => _doneLabel(s),
    'failed' => 'Failed',
    'stopped' => 'Stopped',
    'finished' => 'Finished',
    _ => 'Idle',
  };
}

/// The agent is busy (queued, starting or running).
bool isWorking(Map s) => const ['running', 'starting', 'queued'].contains(s['status']);

/// N204 (CODE-23): the session is still being written in Claude Code or Codex on the PC (same rule as the
/// desktop's isLiveOutside: written there in the last 2 minutes).
bool isLiveOutside(Map s, int now) => (s['origin'] ?? '') != '' && s['liveAt'] is int && now - (s['liveAt'] as int) < 120000;

// ---------------------------------------------------------------- modes

typedef CodeMode = ({String id, String label, String desc});

const codeModes = <CodeMode>[
  (id: 'ask', label: 'Ask', desc: 'Asks before every edit or command.'),
  (id: 'acceptEdits', label: 'Accept edits', desc: 'Edits files freely; still asks before running commands.'),
  (id: 'plan', label: 'Plan', desc: 'Writes a plan you edit and approve before anything changes.'),
  (id: 'auto', label: 'Auto', desc: 'No prompts at all. Only inside a worktree.'),
];

String modeLabel(dynamic mode) => codeModes.where((m) => m.id == mode).firstOrNull?.label ?? 'Ask';

/// Modes a session can switch to: Auto only when it works in its own worktree.
List<CodeMode> modesFor(Map s) => [
      for (final m in codeModes)
        if (m.id != 'auto' || _str(s['worktree']) != null) m
    ];

// ---------------------------------------------------------------- the live log

/// Adds one `events` answer to the log kept so far. The PC sends the events
/// from `after` on and `next` (its log length); poll again with `after = next`.
/// Events already held are never added twice. When the PC's log got shorter (it
/// restarted), `reset` says to start over from 0.
({List<Map<String, dynamic>> events, int next, bool reset}) mergeEvents(List<Map<String, dynamic>> have, dynamic answer) {
  final a = _map(answer);
  final got = _maps(a['events']);
  final next = _intOrNull(a['next']) ?? have.length + got.length;
  if (next < have.length) return (events: <Map<String, dynamic>>[], next: 0, reset: true);
  // Index of the first event in this answer.
  final start = next - got.length;
  // A gap (events missing in between): keep what we have and ask again from there.
  if (start > have.length) return (events: have, next: have.length, reset: false);
  final out = [...have];
  for (var i = 0; i < got.length; i++) {
    if (start + i == out.length) out.add(got[i]);
  }
  return (events: out, next: out.length, reset: false);
}

/// Tool outputs by tool call id, so a tool row can show its result.
Map<String, Map<String, dynamic>> toolResults(List<Map<String, dynamic>> events) => {
      for (final e in events)
        if (e['t'] == 'toolResult' && _str(e['id']) != null) e['id'] as String: e
    };

/// Codex has no plan prompt: in Plan mode its last answer is the plan (approved with rid null).
({int index, String plan})? codexPlan(Map s, List<Map<String, dynamic>> events) {
  if (s['agent'] != 'codex' || s['mode'] != 'plan' || s['status'] != 'idle' || s['finished'] != null) return null;
  for (var i = events.length - 1; i >= 0; i--) {
    final t = _str(events[i]['text']);
    if (events[i]['t'] == 'text' && t != null) return (index: i, plan: t);
  }
  return null;
}

String askLine(Map e) => switch (e['kind']) {
      'plan' => 'Plan ready for your review',
      'question' => 'Asked you a question',
      _ => 'Asked to use ${_str(e['summary']) ?? _str(e['tool']) ?? 'a tool'}',
    };

String durationText(int ms) {
  final s = (ms / 1000).round();
  if (s < 1) return 'under a second';
  if (s < 60) return '${s}s';
  if (s < 3600) return '${s ~/ 60}m ${s % 60}s';
  return '${s ~/ 3600}h ${(s % 3600) ~/ 60}m';
}

// ---------------------------------------------------------------- actions sent to the PC

/// Allow or Deny a permission prompt (a Deny can carry a note for the agent).
Map<String, dynamic> decideAction(String id, String rid, bool allow, {String? message}) => {
      'type': 'decide',
      'id': id,
      'rid': rid,
      'allow': allow,
      if (message != null && message.trim().isNotEmpty) 'message': message.trim(),
    };

/// Answers a question prompt: every question with the labels you picked, in
/// option order, joined by ", " (like the desktop).
Map<String, dynamic> answerAction(String id, String rid, dynamic questions, Map<String, Set<String>> picked) {
  final qs = _maps(questions);
  return {
    'type': 'decide',
    'id': id,
    'rid': rid,
    'allow': true,
    'input': {
      'questions': qs,
      'answers': {
        for (final q in qs)
          if (_str(q['question']) != null)
            q['question'] as String: [
              for (final o in _maps(q['options']))
                if (o['label'] is String && (picked[q['question']]?.contains(o['label']) ?? false)) o['label'] as String
            ].join(', '),
      },
    },
  };
}

/// Approves a plan (as edited) and continues in Ask or Accept edits. Codex plans have no rid.
Map<String, dynamic> planApproveAction(String id, String? rid, String plan, String mode) => {'type': 'planApprove', 'id': id, 'rid': rid, 'plan': plan, 'mode': mode};

/// A review comment on one line of the changes.
class LineComment {
  final String path;
  final int? line;
  final String code, text;
  const LineComment(this.path, this.line, this.code, this.text);
  Map<String, dynamic> toJson() => {'path': path, 'line': line, 'code': code, 'text': text};
  String get where => line == null ? path : '$path:$line';
}

/// Every collected comment, sent to the agent as one task.
Map<String, dynamic> commentsAction(String id, List<LineComment> comments, {String? note}) => {
      'type': 'comments',
      'id': id,
      'comments': [for (final c in comments) c.toJson()],
      'note': (note ?? '').trim().isEmpty ? null : note!.trim(),
    };

/// "2 passed · 1 failed · 3 running" (zeros left out).
String checksText(Map pr) {
  final parts = [
    if (_int(pr['pass']) > 0) '${_int(pr['pass'])} passed',
    if (_int(pr['fail']) > 0) '${_int(pr['fail'])} failed',
    if (_int(pr['pending']) > 0) '${_int(pr['pending'])} running',
  ];
  return parts.isEmpty ? 'No checks yet' : parts.join(' · ');
}

// ---------------------------------------------------------------- diff lines

/// One diff line ready to show: line numbers, sign and text.
class DiffRow {
  /// add, del, ctx, or eol ("No newline at end of file", shown muted).
  final String kind;
  final int? oldNo, newNo;
  final String text;
  const DiffRow(this.kind, this.oldNo, this.newNo, this.text);

  String get sign => switch (kind) { 'add' => '+', 'del' => '-', 'eol' => '\\', _ => ' ' };

  /// The line a comment points at: the new file's, or the old one's for a removed line.
  int? get line => newNo ?? oldNo;

  /// Old and new line numbers, right-aligned to [width] digits.
  String numbers(int width) => '${(oldNo?.toString() ?? '').padLeft(width)} ${(newNo?.toString() ?? '').padLeft(width)}';

  /// Unified form: "  12   13 + text".
  String unified(int width) => '${numbers(width)} $sign $text';
}

/// Reads one `{t, old?, new?, s}` line. A trailing carriage return (CRLF files) is trimmed.
DiffRow diffRow(Map l) {
  final kind = switch (l['t']) { '+' => 'add', '-' => 'del', '\\' => 'eol', _ => 'ctx' };
  var s = (l['s'] is String ? l['s'] as String : '').replaceAll(RegExp(r'[\r\n]+$'), '');
  if (kind == 'eol') s = s.trim().isEmpty ? 'No newline at end of file' : s.trim();
  return DiffRow(kind, kind == 'eol' ? null : _intOrNull(l['old']), kind == 'eol' ? null : _intOrNull(l['new']), s);
}

/// Digits needed for the widest line number in [rows] (at least 1).
int numberWidth(List<DiffRow> rows) {
  var w = 1;
  for (final r in rows) {
    for (final n in [r.oldNo, r.newNo]) {
      if (n != null && '$n'.length > w) w = '$n'.length;
    }
  }
  return w;
}

String fileStatusLabel(dynamic s) => switch (s) { 'added' => 'Added', 'deleted' => 'Deleted', 'renamed' => 'Renamed', _ => 'Changed' };

// ---------------------------------------------------------------- shared helpers

const _mono = TextStyle(fontFamily: 'monospace', fontSize: 12, height: 1.35);

/// The app is on screen (timers pause while it is in the background).
bool _foreground() {
  final s = WidgetsBinding.instance.lifecycleState;
  return s == null || s == AppLifecycleState.resumed;
}

Future<void> openLink(BuildContext context, String url) async {
  var opened = false;
  try {
    final u = Uri.tryParse(url);
    if (u != null) opened = await launchUrl(u, mode: LaunchMode.externalApplication);
  } catch (_) {}
  if (!opened && context.mounted) toast(context, "Couldn't open $url");
}

Future<bool> _confirm(BuildContext context, String title, String body, String yes, {bool danger = false}) async =>
    await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        title: Text(title),
        content: Text(body),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Cancel')),
          FilledButton(
            style: danger ? FilledButton.styleFrom(backgroundColor: bad) : null,
            onPressed: () => Navigator.pop(c, true),
            child: Text(yes),
          ),
        ],
      ),
    ) ??
    false;

/// A dialog with one text box. Returns the text, or null when cancelled.
Future<String?> _askText(BuildContext context, {required String title, String? body, String initial = '', String hint = '', required String yes, int minLines = 2, int maxLines = 8}) {
  final c = TextEditingController(text: initial);
  return showDialog<String>(
    context: context,
    builder: (d) => AlertDialog(
      title: Text(title),
      content: SizedBox(
        width: double.maxFinite,
        child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
          if (body != null) Padding(padding: const EdgeInsets.only(bottom: 8), child: Text(body)),
          TextField(controller: c, autofocus: true, minLines: minLines, maxLines: maxLines, decoration: InputDecoration(hintText: hint)),
        ]),
      ),
      actions: [
        TextButton(onPressed: () => Navigator.pop(d), child: const Text('Cancel')),
        FilledButton(onPressed: () => Navigator.pop(d, c.text), child: Text(yes)),
      ],
    ),
  );
}

// ---------------------------------------------------------------- board screen

/// The Code tab: every coding session on your PC, grouped by what it needs.
class CodeTab extends StatefulWidget {
  /// False while another tab is showing; the board then stops refreshing.
  final bool active;
  const CodeTab({super.key, this.active = true});
  @override
  State<CodeTab> createState() => _CodeTabState();
}

class _CodeTabState extends State<CodeTab> {
  Map<String, dynamic>? _state;
  String? _error;
  bool _loading = true;
  Timer? _timer;

  @override
  void initState() {
    super.initState();
    // A hidden tab loads when it is first shown (didUpdateWidget).
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (widget.active) _load();
    });
    _timer = Timer.periodic(const Duration(seconds: 5), (_) {
      if (_visible()) _load();
    });
  }

  @override
  void didUpdateWidget(CodeTab old) {
    super.didUpdateWidget(old);
    if (widget.active && !old.active) _load();
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  bool _visible() => mounted && widget.active && (ModalRoute.isCurrentOf(context) ?? true) && _foreground();

  /// [user]: pulled to refresh or tapped (errors show in a SnackBar too).
  Future<void> _load({bool user = false}) async {
    if (!mounted) return;
    final hub = HubScope.of(context);
    try {
      if (user && !hub.live) await hub.refreshLink();
      final s = await hub.code({'type': 'state'});
      if (!mounted) return;
      setState(() {
        _state = _map(s);
        rememberAcp(_state?['acp']);
        _error = null;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = friendlyError(e);
        _loading = false;
      });
      if (user) toast(context, friendlyError(e));
    }
  }

  Map<String, String> get _envNames => {
        for (final e in _maps(_state?['envs']))
          if (_str(e['id']) != null) e['id'] as String: _str(e['name']) ?? 'Project'
      };

  void _open(Map<String, dynamic> s) => Navigator.of(context)
      .push(MaterialPageRoute(builder: (_) => SessionScreen(id: s['id'] as String, session: s, envName: _envNames[s['envId']])))
      .then((_) => _load());

  void _newTask() {
    final st = _state;
    if (st == null) {
      toast(context, _error ?? 'Still loading your projects.');
      return;
    }
    Navigator.of(context).push(MaterialPageRoute(builder: (_) => NewTaskScreen(state: st))).then((_) => _load());
  }

  @override
  Widget build(BuildContext context) {
    final hub = HubScope.of(context);
    final st = _state;
    final envs = _envNames;
    final groups = groupSessions(st?['sessions']);
    return Scaffold(
      floatingActionButton: FloatingActionButton.extended(onPressed: _newTask, icon: const Icon(Icons.add), label: const Text('New task')),
      body: RefreshIndicator(
        onRefresh: () => _load(user: true),
        child: ListView(padding: const EdgeInsets.fromLTRB(16, 16, 16, 96), children: [
          if (!hub.live)
            Card(
              child: ListTile(
                leading: const Icon(Icons.bolt, color: warn),
                title: const Text('Live link needed'),
                subtitle: const Text('Coding from the phone needs the live link: same Wi-Fi or Tailscale. Turn on Tailscale or join your home Wi-Fi, then pull to refresh.'),
                trailing: TextButton(onPressed: hub.connecting ? null : () => _load(user: true), child: const Text('Retry')),
              ),
            )
          else if (_error != null)
            ErrorText(_error!),
          if (_loading && hub.live) const Padding(padding: EdgeInsets.all(24), child: Center(child: CircularProgressIndicator())),
          if (st != null) Muted('${_str(st['device']) ?? 'Your PC'} · ${hub.routeLabel}'),
          if (st != null && groups.isEmpty)
            Padding(
              padding: const EdgeInsets.all(24),
              child: Muted(envs.isEmpty
                  ? 'No projects yet. Add a project folder in Omnex → Code on your PC, then start a task here.'
                  : 'No coding sessions yet. Start one with New task.'),
            ),
          for (final g in groups) ...[
            SectionTitle('${g.label} (${g.sessions.length})'),
            for (final s in g.sessions) SessionTile(s, env: envs[s['envId']], onTap: () => _open(s)),
          ],
        ]),
      ),
    );
  }
}

/// The board as its own screen (opened from Home when Code isn't a tab).
class CodeScreen extends StatelessWidget {
  const CodeScreen({super.key});
  @override
  Widget build(BuildContext context) => Scaffold(appBar: AppBar(title: const Text('Code')), body: const CodeTab());
}

/// One session on the board: dot, title, project, agent and age.
class SessionTile extends StatelessWidget {
  final Map<String, dynamic> s;
  final String? env;
  final VoidCallback? onTap;
  const SessionTile(this.s, {super.key, this.env, this.onTap});

  @override
  Widget build(BuildContext context) {
    final p = PaletteScope.of(context);
    final b = boardState(s);
    final note = switch (b) { 'need' => _str(s['waiting']) ?? _str(s['limit']), 'fail' => _str(s['error']), _ => null };
    final adds = _int(s['adds']), dels = _int(s['dels']);
    return Card(
      child: ListTile(
        minLeadingWidth: 10,
        leading: Padding(padding: const EdgeInsets.only(top: 6), child: Icon(Icons.circle, size: 10, color: boardColor(b, p))),
        title: Text(_str(s['title']) ?? 'Session', maxLines: 1, overflow: TextOverflow.ellipsis),
        subtitle: Text(
          [env ?? 'Project', agentName(s['agent']), agoText(_int(s['updatedAt']))].join(' · ') + (note == null ? '' : '\n$note'),
          maxLines: note == null ? 1 : 3,
          overflow: TextOverflow.ellipsis,
        ),
        trailing: adds + dels > 0 ? Text('+$adds −$dels', style: TextStyle(fontSize: 12, color: p.muted)) : null,
        onTap: onTap,
      ),
    );
  }
}

// ---------------------------------------------------------------- session screen

/// One session: the live log, prompts waiting for you, and a message box.
class SessionScreen extends StatefulWidget {
  final String id;
  final Map<String, dynamic>? session;
  final String? envName;
  const SessionScreen({super.key, required this.id, this.session, this.envName});
  @override
  State<SessionScreen> createState() => _SessionScreenState();
}

class _SessionScreenState extends State<SessionScreen> {
  final _input = TextEditingController();
  final _scroll = ScrollController();
  var _events = <Map<String, dynamic>>[];
  int _next = 0;
  String _liveText = '';
  late Map<String, dynamic> _s = widget.session ?? {'id': widget.id};
  String? _error;
  bool _loaded = false, _polling = false, _busy = false;

  /// Prompts answered here, hidden until the PC's next answer drops them.
  final _answered = <String>{};
  Timer? _timer;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _poll());
    _timer = Timer.periodic(const Duration(milliseconds: 1500), (_) {
      if (mounted && (ModalRoute.isCurrentOf(context) ?? true) && _foreground()) _poll();
    });
  }

  @override
  void dispose() {
    _timer?.cancel();
    _input.dispose();
    _scroll.dispose();
    super.dispose();
  }

  bool _nearEnd() => !_scroll.hasClients || _scroll.position.maxScrollExtent - _scroll.offset < 160;

  void _toEnd() => WidgetsBinding.instance.addPostFrameCallback((_) {
        if (_scroll.hasClients) _scroll.jumpTo(_scroll.position.maxScrollExtent);
      });

  Future<void> _poll() async {
    if (_polling || !mounted) return;
    _polling = true;
    final hub = HubScope.of(context);
    var again = false;
    try {
      final r = await hub.code({'type': 'events', 'id': widget.id, 'after': _next});
      if (!mounted) return;
      final m = mergeEvents(_events, r);
      final a = _map(r);
      final follow = !_loaded || _nearEnd();
      final grew = m.events.length != _events.length || (a['live'] is String && a['live'] != _liveText);
      setState(() {
        _events = m.events;
        _next = m.next;
        _liveText = a['live'] is String ? a['live'] as String : '';
        if (a['session'] is Map) _s = _map(a['session']);
        _error = null;
        _loaded = true;
        final pending = {for (final x in _maps(_s['pending'])) _str(x['rid'])};
        _answered.removeWhere((k) => !k.startsWith('codex:') && !pending.contains(k));
      });
      again = m.reset;
      if (follow && grew) _toEnd();
    } catch (e) {
      if (mounted) {
        setState(() {
          _error = friendlyError(e);
          _loaded = true;
        });
      }
    } finally {
      _polling = false;
    }
    if (again) await _poll();
  }

  /// Runs one action; errors show in a SnackBar. True when it worked.
  Future<bool> _act(Map<String, dynamic> action, {String? done}) async {
    final hub = HubScope.of(context);
    setState(() => _busy = true);
    try {
      await hub.code(action);
      if (mounted && done != null) toast(context, done);
      unawaited(_poll());
      return true;
    } catch (e) {
      if (mounted) toast(context, friendlyError(e));
      return false;
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  /// Hides a prompt card while its answer is on the way (shown again if it fails).
  Future<void> _answer(String key, Map<String, dynamic> action, String done) async {
    setState(() => _answered.add(key));
    if (!await _act(action, done: done) && mounted) setState(() => _answered.remove(key));
  }

  Future<void> _send() async {
    final text = _input.text.trim();
    if (text.isEmpty) return;
    // N204 (CODE-23): warn before a second program writes the same live session.
    if (isLiveOutside(_s, DateTime.now().millisecondsSinceEpoch) &&
        !await _confirm(context, 'Still live in ${agentName(_s['origin'])}',
            'Continuing it here too means two programs write the same session and edit the same folder.', 'Send anyway')) {
      return;
    }
    if (await _act({'type': 'send', 'id': widget.id, 'text': text})) {
      _input.clear();
      _toEnd();
    }
  }

  void _keepPlanning(String key, String? rid, String note) {
    final msg = note.trim().isEmpty ? 'Keep planning: the plan needs changes.' : note.trim();
    _answer(key, rid != null ? decideAction(widget.id, rid, false, message: msg) : {'type': 'send', 'id': widget.id, 'text': msg}, 'Sent back to planning.');
  }

  Widget _askCard(Map<String, dynamic> a) {
    final rid = _str(a['rid']);
    if (rid == null) return const SizedBox.shrink();
    final id = widget.id;
    switch (a['kind']) {
      case 'plan':
        return PlanCard(
          key: ValueKey('plan:$rid'),
          plan: a['plan'] is String ? a['plan'] as String : '',
          enabled: !_busy,
          onApprove: (plan, mode) => _answer(rid, planApproveAction(id, rid, plan, mode), 'Plan approved.'),
          onKeepPlanning: (note) => _keepPlanning(rid, rid, note),
        );
      case 'question':
        return QuestionCard(
          key: ValueKey('question:$rid'),
          questions: _maps(a['questions']),
          enabled: !_busy,
          onAnswer: (picked) => _answer(rid, answerAction(id, rid, a['questions'], picked), 'Answered.'),
        );
      default:
        return PermissionCard(
          key: ValueKey('permission:$rid'),
          agent: agentName(_s['agent']),
          tool: _str(a['tool']),
          summary: _str(a['summary']),
          reason: _str(a['reason']),
          enabled: !_busy,
          onDecide: (allow) => _answer(rid, decideAction(id, rid, allow), allow ? 'Allowed.' : 'Denied.'),
        );
    }
  }

  void _review() => Navigator.of(context).push(MaterialPageRoute(builder: (_) => ReviewScreen(id: widget.id, session: _s))).then((_) => _poll());

  @override
  Widget build(BuildContext context) {
    final p = PaletteScope.of(context);
    final s = _s;
    final working = isWorking(s);
    final finished = s['finished'] != null || s['status'] == 'finished';
    final results = toolResults(_events);
    final pending = [
      for (final a in _maps(s['pending']))
        if (!_answered.contains(_str(a['rid']))) a
    ];
    final cp = codexPlan(s, _events);
    final cpKey = cp == null ? null : 'codex:${cp.index}';
    final sub = [
      ?widget.envName,
      agentName(s['agent']) + (_str(s['accountLabel']) != null ? ' (${s['accountLabel']})' : ''),
      ?_str(s['model']),
    ].join(' · ');
    final strip = [
      sessionStatus(s),
      modeLabel(s['mode']),
      _str(s['branch']) ?? 'In the project folder',
      if (_int(s['filesChanged']) > 0) '${_int(s['filesChanged'])} files +${_int(s['adds'])} −${_int(s['dels'])}',
      if (s['costUsd'] is num && (s['costUsd'] as num) > 0) money(s['costUsd'] as num),
      if (s['contextPct'] is num) 'context ${(s['contextPct'] as num).round()}%',
    ].join(' · ');
    return Scaffold(
      appBar: AppBar(
        title: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(_str(s['title']) ?? 'Session', overflow: TextOverflow.ellipsis),
          Text(sub, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 12, color: p.muted)),
        ]),
        actions: [IconButton(tooltip: 'Review changes', icon: const Icon(Icons.difference_outlined), onPressed: _review)],
      ),
      body: Column(children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 0, 16, 6),
          child: Row(children: [
            Icon(Icons.circle, size: 9, color: boardColor(boardState(s), p)),
            const SizedBox(width: 6),
            Expanded(child: Text(strip, maxLines: 2, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 12, color: p.muted))),
          ]),
        ),
        Expanded(
          child: !_loaded
              ? const Center(child: CircularProgressIndicator())
              : ListView(controller: _scroll, padding: const EdgeInsets.fromLTRB(12, 4, 12, 12), children: [
                  if (_events.isEmpty && _error == null) const Padding(padding: EdgeInsets.all(24), child: Muted('Nothing in this session yet.')),
                  for (final e in _events)
                    if (e['t'] != 'toolResult') CodeEventTile(e, result: results[e['id']]),
                  if (working && _liveText.trim().isNotEmpty) AgentBubble(_liveText, streaming: true),
                  if (working)
                    Padding(
                      padding: const EdgeInsets.symmetric(vertical: 8, horizontal: 4),
                      child: Row(children: [
                        SizedBox(width: 14, height: 14, child: CircularProgressIndicator(strokeWidth: 2, color: p.accent)),
                        const SizedBox(width: 10),
                        Muted(switch (s['status']) { 'queued' => 'Queued: waiting for a free slot on your PC', 'starting' => 'Starting…', _ => 'Working…' }),
                      ]),
                    ),
                  for (final a in pending) _askCard(a),
                  if (cp != null && !_answered.contains(cpKey))
                    PlanCard(
                      key: ValueKey(cpKey),
                      plan: cp.plan,
                      enabled: !_busy,
                      onApprove: (plan, mode) => _answer(cpKey!, planApproveAction(widget.id, null, plan, mode), 'Plan approved.'),
                      onKeepPlanning: (note) => _keepPlanning(cpKey!, null, note),
                    ),
                  if (_error != null) ErrorText(_error!),
                ]),
        ),
        Material(
          color: p.panel,
          child: SafeArea(
            top: false,
            child: Padding(
              padding: const EdgeInsets.fromLTRB(8, 6, 8, 8),
              child: finished
                  ? Padding(padding: const EdgeInsets.all(8), child: Muted('This session is finished (${sessionStatus(s)}).'))
                  : Column(mainAxisSize: MainAxisSize.min, children: [
                      Row(children: [
                        PopupMenuButton<String>(
                          tooltip: 'Mode',
                          enabled: !_busy,
                          onSelected: (m) => _act({'type': 'setMode', 'id': widget.id, 'mode': m}, done: 'Mode: ${modeLabel(m)}.'),
                          itemBuilder: (_) => [
                            for (final m in modesFor(s))
                              PopupMenuItem(
                                value: m.id,
                                child: ListTile(
                                  dense: true,
                                  contentPadding: EdgeInsets.zero,
                                  leading: Icon(m.id == s['mode'] ? Icons.radio_button_checked : Icons.radio_button_unchecked, size: 18),
                                  title: Text(m.label),
                                  subtitle: Text(m.desc),
                                ),
                              ),
                          ],
                          child: Padding(
                            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 6),
                            child: Row(mainAxisSize: MainAxisSize.min, children: [
                              Icon(Icons.tune, size: 16, color: p.accent),
                              const SizedBox(width: 6),
                              Text(modeLabel(s['mode']), style: TextStyle(color: p.accent, fontSize: 13)),
                              Icon(Icons.expand_more, size: 18, color: p.muted),
                            ]),
                          ),
                        ),
                        const Spacer(),
                        if (working || s['status'] == 'waiting')
                          TextButton.icon(
                            onPressed: _busy ? null : () => _act({'type': 'stop', 'id': widget.id}, done: 'Stopped.'),
                            icon: const Icon(Icons.stop_circle_outlined, color: bad),
                            label: const Text('Stop'),
                          ),
                      ]),
                      Row(children: [
                        Expanded(
                          child: TextField(
                            controller: _input,
                            minLines: 1,
                            maxLines: 6,
                            textInputAction: TextInputAction.newline,
                            decoration: InputDecoration(hintText: 'Message ${agentName(s['agent'])}', isDense: true),
                          ),
                        ),
                        const SizedBox(width: 6),
                        IconButton.filled(tooltip: 'Send', onPressed: _busy ? null : _send, icon: const Icon(Icons.arrow_upward)),
                      ]),
                    ]),
            ),
          ),
        ),
      ]),
    );
  }
}

/// One entry of a session's log.
class CodeEventTile extends StatelessWidget {
  final Map<String, dynamic> e;

  /// The tool's output (the toolResult with the same id), once it has one.
  final Map<String, dynamic>? result;
  const CodeEventTile(this.e, {super.key, this.result});

  @override
  Widget build(BuildContext context) {
    final text = e['text'] is String ? e['text'] as String : '';
    switch (e['t']) {
      case 'user':
        return AgentBubble(text, mine: true);
      case 'text':
        return AgentBubble(text);
      case 'tool':
        return _ToolRow(e, result);
      case 'ask':
        return _Line(Icons.front_hand_outlined, askLine(e));
      case 'answer':
        {
          final yes = e['allow'] == true;
          return _Line(yes ? Icons.check : Icons.close, e['plan'] != null ? 'Plan approved' : (yes ? 'Allowed' : 'Denied'));
        }
      case 'result':
        {
          if (e['ok'] == false) return _Line(Icons.error_outline, 'Stopped with an error${_str(e['error']) != null ? ': ${e['error']}' : '.'}', color: bad);
          final cost = e['cost'] is num && (e['cost'] as num) > 0 ? money(e['cost'] as num) : null;
          return _Line(Icons.flag_outlined, ['Finished this turn', ?cost, if (e['ms'] is num) durationText(_int(e['ms']))].join(' · '));
        }
      case 'error':
        return _Line(Icons.error_outline, text.isEmpty ? 'Something went wrong.' : text, color: bad);
      case 'note':
        return _Line(Icons.info_outline, text);
      case 'limit':
        return _Line(Icons.hourglass_bottom, text.isEmpty ? 'Out of usage.' : text, color: warn);
      case 'pr':
        {
          final url = _str(e['url']);
          return _Line(Icons.merge_type, text.isEmpty ? 'Pull request' : text, onTap: url == null ? null : () => openLink(context, url));
        }
      case 'test':
        {
          final good = e['ok'] == true;
          return _Line(good ? Icons.check_circle_outline : Icons.cancel_outlined, _str(e['summary']) ?? (good ? 'Tests passed' : 'Tests failed'), color: good ? null : bad);
        }
    }
    return const SizedBox.shrink();
  }
}

/// Your message (right) or the agent's reply (left). Markdown shows as plain text.
class AgentBubble extends StatelessWidget {
  final String text;
  final bool mine, streaming;
  const AgentBubble(this.text, {super.key, this.mine = false, this.streaming = false});
  @override
  Widget build(BuildContext context) {
    final p = PaletteScope.of(context);
    return Align(
      alignment: mine ? Alignment.centerRight : Alignment.centerLeft,
      child: Container(
        constraints: BoxConstraints(maxWidth: MediaQuery.sizeOf(context).width * (mine ? 0.86 : 0.94)),
        margin: const EdgeInsets.symmetric(vertical: 4),
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
        decoration: BoxDecoration(
          color: mine ? p.accentDeep.withValues(alpha: 0.35) : p.panel,
          borderRadius: BorderRadius.circular(12),
          border: streaming ? Border.all(color: p.accent.withValues(alpha: 0.4)) : null,
        ),
        child: SelectableText(text.isEmpty ? '…' : text, style: TextStyle(color: p.text, height: 1.35)),
      ),
    );
  }
}

class _Line extends StatelessWidget {
  final IconData icon;
  final String text;
  final Color? color;
  final VoidCallback? onTap;
  const _Line(this.icon, this.text, {this.color, this.onTap});
  @override
  Widget build(BuildContext context) {
    final c = color ?? PaletteScope.of(context).muted;
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(6),
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 3, horizontal: 4),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Padding(padding: const EdgeInsets.only(top: 2), child: Icon(icon, size: 14, color: c)),
          const SizedBox(width: 8),
          Expanded(child: Text(text, style: TextStyle(fontSize: 13, color: c, decoration: onTap != null ? TextDecoration.underline : null))),
        ]),
      ),
    );
  }
}

/// A tool call on one line; tap it for the full command and its output.
class _ToolRow extends StatelessWidget {
  final Map<String, dynamic> e;
  final Map<String, dynamic>? result;
  const _ToolRow(this.e, this.result);

  void _details(BuildContext context, String label) {
    final r = result;
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (_) => FractionallySizedBox(
        heightFactor: 0.7,
        child: ListView(padding: const EdgeInsets.fromLTRB(16, 0, 16, 24), children: [
          Text(_str(e['name']) ?? 'Tool', style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
          const SizedBox(height: 8),
          SelectableText(label, style: _mono.copyWith(fontSize: 13)),
          SectionTitle(r == null ? 'Output' : (r['ok'] == false ? 'Output (failed)' : 'Output')),
          SelectableText(r == null ? 'No output yet.' : (_str(r['text']) ?? '(no output)'), style: _mono),
        ]),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final p = PaletteScope.of(context);
    final label = _str(e['summary']) ?? _str(e['name']) ?? 'Tool';
    final failed = result?['ok'] == false;
    final todos = _maps(e['todos']);
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      InkWell(
        onTap: () => _details(context, label),
        borderRadius: BorderRadius.circular(6),
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: 4, horizontal: 4),
          child: Row(children: [
            Icon(Icons.build_outlined, size: 14, color: p.muted),
            const SizedBox(width: 8),
            Expanded(child: Text(label, maxLines: 1, overflow: TextOverflow.ellipsis, style: _mono.copyWith(color: p.muted))),
            if (result != null) Icon(failed ? Icons.close : Icons.check, size: 14, color: failed ? bad : p.muted),
          ]),
        ),
      ),
      if (todos.isNotEmpty)
        Padding(
          padding: const EdgeInsets.only(left: 26, bottom: 4),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            for (final td in todos)
              Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Icon(
                  switch (td['status']) { 'completed' => Icons.check_box_outlined, 'in_progress' => Icons.indeterminate_check_box_outlined, _ => Icons.check_box_outline_blank },
                  size: 14,
                  color: td['status'] == 'in_progress' ? p.accent : p.muted,
                ),
                const SizedBox(width: 6),
                Expanded(child: Text(_str(td['content']) ?? '', style: const TextStyle(fontSize: 12.5))),
              ]),
          ]),
        ),
    ]);
  }
}

/// The agent wants to use a tool: Allow or Deny.
class PermissionCard extends StatelessWidget {
  final String agent;
  final String? tool, summary, reason;
  final bool enabled;
  final void Function(bool allow) onDecide;
  const PermissionCard({super.key, required this.agent, this.tool, this.summary, this.reason, this.enabled = true, required this.onDecide});

  @override
  Widget build(BuildContext context) => Card(
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10), side: BorderSide(color: warn.withValues(alpha: 0.6))),
        child: Padding(
          padding: const EdgeInsets.all(12),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text('$agent wants to use ${tool ?? 'a tool'}', style: const TextStyle(fontWeight: FontWeight.w700)),
            if (summary != null) Padding(padding: const EdgeInsets.only(top: 6), child: SelectableText(summary!, maxLines: 8, style: _mono.copyWith(fontSize: 12.5))),
            if (reason != null) Padding(padding: const EdgeInsets.only(top: 4), child: Muted(reason!)),
            const SizedBox(height: 10),
            Row(children: [
              Expanded(child: OutlinedButton(onPressed: enabled ? () => onDecide(false) : null, child: const Text('Deny'))),
              const SizedBox(width: 10),
              Expanded(child: FilledButton(onPressed: enabled ? () => onDecide(true) : null, child: const Text('Allow'))),
            ]),
          ]),
        ),
      );
}

/// A plan to review: edit it, approve it into Ask or Accept edits, or send it back.
class PlanCard extends StatefulWidget {
  final String plan;
  final bool enabled;
  final void Function(String plan, String mode) onApprove;
  final void Function(String note) onKeepPlanning;
  const PlanCard({super.key, required this.plan, this.enabled = true, required this.onApprove, required this.onKeepPlanning});
  @override
  State<PlanCard> createState() => _PlanCardState();
}

class _PlanCardState extends State<PlanCard> {
  late final _text = TextEditingController(text: widget.plan);

  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  Future<void> _back() async {
    final note = await _askText(context, title: 'Keep planning', body: 'What should change? The agent revises the plan.', hint: 'Optional', yes: 'Send back');
    if (note != null) widget.onKeepPlanning(note);
  }

  @override
  Widget build(BuildContext context) {
    final on = widget.enabled;
    final plan = _text.text.trim().isEmpty ? widget.plan : _text.text;
    return Card(
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10), side: BorderSide(color: PaletteScope.of(context).accent.withValues(alpha: 0.5))),
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          const Text('Plan ready for your review', style: TextStyle(fontWeight: FontWeight.w700)),
          const Muted('Edit it if you like, then approve it.'),
          const SizedBox(height: 8),
          TextField(controller: _text, minLines: 4, maxLines: 14, style: const TextStyle(fontSize: 13, height: 1.35)),
          const SizedBox(height: 8),
          Wrap(spacing: 8, runSpacing: 4, children: [
            FilledButton(onPressed: on ? () => widget.onApprove(plan, 'ask') : null, child: const Text('Approve · Ask')),
            OutlinedButton(onPressed: on ? () => widget.onApprove(plan, 'acceptEdits') : null, child: const Text('Approve · Accept edits')),
            TextButton(onPressed: on ? _back : null, child: const Text('Keep planning')),
          ]),
        ]),
      ),
    );
  }
}

/// The agent asks you to pick: chips per question, then Answer.
class QuestionCard extends StatefulWidget {
  final List<Map<String, dynamic>> questions;
  final bool enabled;
  final void Function(Map<String, Set<String>> picked) onAnswer;
  const QuestionCard({super.key, required this.questions, this.enabled = true, required this.onAnswer});
  @override
  State<QuestionCard> createState() => _QuestionCardState();
}

class _QuestionCardState extends State<QuestionCard> {
  final _picked = <String, Set<String>>{};

  @override
  Widget build(BuildContext context) {
    final qs = [
      for (final q in widget.questions)
        if (_str(q['question']) != null) q
    ];
    // Every question with options needs a pick.
    final ready = qs.every((q) => _maps(q['options']).isEmpty || (_picked[q['question']]?.isNotEmpty ?? false));
    return Card(
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10), side: BorderSide(color: warn.withValues(alpha: 0.6))),
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          const Text('A question for you', style: TextStyle(fontWeight: FontWeight.w700)),
          for (final q in qs) ...[
            const SizedBox(height: 10),
            Text(q['question'] as String, style: const TextStyle(fontWeight: FontWeight.w600)),
            if (q['multiSelect'] == true) const Muted('Pick one or more.'),
            const SizedBox(height: 4),
            Wrap(spacing: 6, runSpacing: 4, children: [
              for (final o in _maps(q['options']))
                if (o['label'] is String)
                  q['multiSelect'] == true
                      ? FilterChip(
                          label: Text(o['label'] as String),
                          selected: _picked[q['question']]?.contains(o['label']) ?? false,
                          onSelected: (v) => setState(() {
                            final set = _picked.putIfAbsent(q['question'] as String, () => <String>{});
                            v ? set.add(o['label'] as String) : set.remove(o['label']);
                          }),
                        )
                      : ChoiceChip(
                          label: Text(o['label'] as String),
                          selected: _picked[q['question']]?.contains(o['label']) ?? false,
                          onSelected: (v) => setState(() => _picked[q['question'] as String] = v ? {o['label'] as String} : <String>{}),
                        ),
            ]),
            for (final o in _maps(q['options']))
              if (_str(o['description']) != null && (_picked[q['question']]?.contains(o['label']) ?? false))
                Padding(padding: const EdgeInsets.only(top: 4), child: Muted('${o['label']}: ${o['description']}')),
          ],
          const SizedBox(height: 10),
          Align(
            alignment: Alignment.centerRight,
            child: FilledButton(onPressed: widget.enabled && ready ? () => widget.onAnswer(_picked) : null, child: const Text('Answer')),
          ),
        ]),
      ),
    );
  }
}

// ---------------------------------------------------------------- review

/// The session's changes: files and hunks with line comments, commit, finish and pull request.
class ReviewScreen extends StatefulWidget {
  final String id;
  final Map<String, dynamic> session;
  const ReviewScreen({super.key, required this.id, required this.session});
  @override
  State<ReviewScreen> createState() => _ReviewScreenState();
}

class _ReviewScreenState extends State<ReviewScreen> {
  List<Map<String, dynamic>> _files = [];
  late Map<String, dynamic> _s = widget.session;
  Map<String, dynamic>? _pr;
  String? _error, _prError;
  bool _loading = true, _busy = false;
  final _comments = <LineComment>[];
  final _open = <String>{};

  @override
  void initState() {
    super.initState();
    _pr = _s['pr'] is Map ? _map(_s['pr']) : null;
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    final hub = HubScope.of(context);
    setState(() => _loading = true);
    try {
      // The session as it is now (PR, finished), without its log: ask from past the end.
      final ev = _map(await hub.code({'type': 'events', 'id': widget.id, 'after': 1 << 30}));
      if (ev['session'] is Map) _s = _map(ev['session']);
      _pr = _s['pr'] is Map ? _map(_s['pr']) : null;
      _prError = null;
      if (_pr != null) {
        try {
          _pr = _map(await hub.code({'type': 'prStatus', 'id': widget.id}));
        } catch (e) {
          _prError = friendlyError(e);
        }
      }
      final d = _map(await hub.code({'type': 'diff', 'id': widget.id}));
      if (!mounted) return;
      setState(() {
        _files = _maps(d['files']);
        _error = null;
        if (_files.length == 1) _open.add(_str(_files.first['path']) ?? 'file');
      });
    } catch (e) {
      if (mounted) setState(() => _error = friendlyError(e));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  /// Runs one action with the busy bar; errors show in a SnackBar. Returns the answer, or null.
  Future<Map<String, dynamic>?> _run(Map<String, dynamic> action) async {
    final hub = HubScope.of(context);
    setState(() => _busy = true);
    try {
      return _map(await hub.code(action));
    } catch (e) {
      if (mounted) toast(context, friendlyError(e));
      return null;
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _commit() async {
    final r = await _run({'type': 'commitSuggest', 'id': widget.id});
    if (!mounted) return;
    final msg = await _askText(context, title: 'Commit', body: 'Commit message (suggested from the changes):', initial: _str(r?['message']) ?? '', yes: 'Commit', minLines: 3);
    if (msg == null || !mounted) return;
    if (msg.trim().isEmpty) {
      toast(context, 'Write a commit message first.');
      return;
    }
    final c = await _run({'type': 'commit', 'id': widget.id, 'message': msg.trim()});
    if (c == null || !mounted) return;
    final sha = _str(c['commit']);
    toast(context, sha == null ? 'Nothing to commit.' : 'Committed ${sha.substring(0, sha.length < 8 ? sha.length : 8)}.');
    await _load();
  }

  Future<void> _finish(String how) async {
    final branch = _str(_s['branch']) ?? 'its branch';
    final base = _str(_s['baseBranch']) ?? 'the main branch';
    final (title, body, label) = switch (how) {
      'merge' => ('Merge into $base?', 'Commits what is left, merges $branch into $base and removes the worktree. The agent stops.', 'Merge'),
      'keep' => ('Keep as a branch?', 'Commits what is left and keeps branch $branch. The worktree is removed and the agent stops; you can merge the branch later.', 'Keep branch'),
      _ => ('Discard every change?', 'Deletes the worktree and branch $branch with every change in it. This cannot be undone.', 'Discard'),
    };
    final yes = await _confirm(context, title, body, label, danger: how == 'discard');
    if (!yes || !mounted) return;
    final r = await _run({'type': 'finish', 'id': widget.id, 'how': how});
    if (r == null || !mounted) return;
    await showDialog<void>(
      context: context,
      builder: (c) => AlertDialog(
        title: const Text('Done'),
        content: SingleChildScrollView(child: SelectableText(_str(r['summary']) ?? 'Finished.')),
        actions: [FilledButton(onPressed: () => Navigator.pop(c), child: const Text('OK'))],
      ),
    );
    if (mounted) Navigator.of(context).pop();
  }

  Future<void> _prMerge(bool auto) async {
    final n = _int(_pr?['number']);
    if (!auto && !await _confirm(context, 'Merge pull request #$n now?', 'Merges it on GitHub right away, even if checks are still running.', 'Merge now')) return;
    final r = await _run({'type': 'prMerge', 'id': widget.id, 'auto': auto});
    if (r == null || !mounted) return;
    toast(context, auto ? 'Will merge when every check passes.' : 'Merged pull request #$n.');
    await _load();
  }

  Future<void> _prDraft() async {
    final d = await _run({'type': 'prDraft', 'id': widget.id});
    if (d == null || !mounted) return;
    final title = TextEditingController(text: _str(d['title']) ?? _str(_s['title']) ?? '');
    final body = TextEditingController(text: d['body'] is String ? d['body'] as String : '');
    var autoMerge = false;
    final go = await showDialog<bool>(
      context: context,
      builder: (c) => StatefulBuilder(
        builder: (c, set) => AlertDialog(
          title: const Text('Draft pull request'),
          content: SizedBox(
            width: double.maxFinite,
            child: SingleChildScrollView(
              child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
                TextField(controller: title, decoration: const InputDecoration(labelText: 'Title')),
                const SizedBox(height: 10),
                TextField(controller: body, minLines: 5, maxLines: 12, decoration: const InputDecoration(labelText: 'Description')),
                const SizedBox(height: 6),
                Row(children: [
                  Checkbox(value: autoMerge, onChanged: (v) => set(() => autoMerge = v == true)),
                  const Expanded(child: Text('Merge by itself when every check passes')),
                ]),
              ]),
            ),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Cancel')),
            FilledButton(onPressed: () => Navigator.pop(c, true), child: const Text('Push and open draft')),
          ],
        ),
      ),
    );
    if (go != true || !mounted) return;
    final pr = await _run({'type': 'prCreate', 'id': widget.id, 'title': title.text.trim(), 'body': body.text, 'autoMerge': autoMerge});
    if (pr == null || !mounted) return;
    toast(context, 'Opened draft pull request #${_int(pr['number'])}.');
    setState(() => _pr = pr);
    await _load();
  }

  Future<void> _comment(Map<String, dynamic> f, DiffRow r) async {
    final path = _str(f['path']) ?? 'file';
    final text = await _askText(context, title: 'Comment on ${r.line == null ? path : '$path:${r.line}'}', body: r.text.trim().isEmpty ? null : r.text.trim(), hint: 'What should change?', yes: 'Add comment');
    if (text == null || text.trim().isEmpty || !mounted) return;
    setState(() => _comments.add(LineComment(path, r.line, r.text, text.trim())));
  }

  void _showComments() => showModalBottomSheet<void>(
        context: context,
        showDragHandle: true,
        builder: (c) => StatefulBuilder(
          builder: (c, set) => ListView(padding: const EdgeInsets.fromLTRB(16, 0, 16, 24), shrinkWrap: true, children: [
            const Text('Your comments', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
            if (_comments.isEmpty) const Padding(padding: EdgeInsets.all(12), child: Muted('No comments.')),
            for (final cm in [..._comments])
              ListTile(
                contentPadding: EdgeInsets.zero,
                title: Text(cm.text),
                subtitle: Text(cm.where, style: _mono),
                trailing: IconButton(
                  tooltip: 'Remove',
                  icon: const Icon(Icons.delete_outline),
                  onPressed: () {
                    set(() => _comments.remove(cm));
                    setState(() {});
                  },
                ),
              ),
          ]),
        ),
      );

  Future<void> _sendComments() async {
    final n = _comments.length;
    final note = await _askText(context, title: 'Send $n comment${n == 1 ? '' : 's'}', body: 'The agent gets every comment as one task. Add an overall note if you like.', hint: 'Overall note (optional)', yes: 'Send all ($n)');
    if (note == null || !mounted) return;
    final r = await _run(commentsAction(widget.id, _comments, note: note));
    if (r == null || !mounted) return;
    setState(() => _comments.clear());
    toast(context, 'Sent to the agent as one task.');
  }

  Widget _prCard(OmnexPalette p) {
    final pr = _pr;
    final branch = _str(_s['branch']);
    final finished = _s['finished'] != null;
    if (pr == null) {
      return Card(
        child: Padding(
          padding: const EdgeInsets.all(12),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Muted(branch == null ? 'Pull requests need a session that works on its own branch (a worktree).' : 'No pull request yet. Omnex pushes branch $branch and opens a draft on GitHub.'),
            if (branch != null && !finished) ...[
              const SizedBox(height: 8),
              OutlinedButton.icon(onPressed: _busy ? null : _prDraft, icon: const Icon(Icons.edit_note), label: const Text('Draft pull request')),
            ],
          ]),
        ),
      );
    }
    final state = _str(pr['state']) ?? 'open';
    final open = state.toLowerCase() == 'open';
    final url = _str(pr['url']);
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Row(children: [
            Icon(Icons.merge_type, color: p.accent),
            const SizedBox(width: 8),
            Expanded(child: Text('#${_int(pr['number'])} · ${state.toLowerCase()}${pr['draft'] == true ? ' · draft' : ''}', style: const TextStyle(fontWeight: FontWeight.w700))),
            if (url != null) IconButton(tooltip: 'Open on GitHub', icon: const Icon(Icons.open_in_new, size: 20), onPressed: () => openLink(context, url)),
          ]),
          Text(checksText(pr), style: TextStyle(color: _int(pr['fail']) > 0 ? bad : p.text)),
          if (pr['draft'] == true && open) const Muted('Draft: Omnex marks it ready for review when every check passes.'),
          if (pr['autoMerge'] == true) const Muted('Merges by itself when every check passes.'),
          if (_str(pr['fixing']) != null) Muted('Fixing the failed check "${pr['fixing']}"…'),
          if (_int(pr['newComments']) > 0) Muted('${_int(pr['newComments'])} new review comments on GitHub.'),
          if (_prError != null) ErrorText(_prError!),
          if (open) ...[
            const SizedBox(height: 8),
            Wrap(spacing: 8, runSpacing: 4, children: [
              FilledButton(onPressed: _busy ? null : () => _prMerge(false), child: const Text('Merge now')),
              if (pr['autoMerge'] != true) OutlinedButton(onPressed: _busy ? null : () => _prMerge(true), child: const Text('Merge when checks pass')),
            ]),
          ],
        ]),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final p = PaletteScope.of(context);
    final s = _s;
    final finished = s['finished'] != null || s['status'] == 'finished';
    final canFinish = !finished && s['shared'] != true && _str(s['worktree']) != null && _str(s['branch']) != null;
    final adds = _files.fold<int>(0, (a, f) => a + _int(f['adds'])), dels = _files.fold<int>(0, (a, f) => a + _int(f['dels']));
    final n = _comments.length;
    return Scaffold(
      appBar: AppBar(
        title: const Text('Changes'),
        actions: [IconButton(tooltip: 'Refresh', icon: const Icon(Icons.refresh), onPressed: _loading ? null : _load)],
      ),
      body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(padding: const EdgeInsets.fromLTRB(12, 8, 12, 24), children: [
          if (_busy || _loading) LinearProgressIndicator(color: p.accent),
          if (_error != null) ErrorText(_error!),
          Muted([
            _str(s['branch']) != null ? 'Branch ${s['branch']}${_str(s['baseBranch']) != null ? ' from ${s['baseBranch']}' : ''}' : 'Works in the project folder directly',
            '${_files.length} files +$adds −$dels',
          ].join(' · ')),
          const SectionTitle('Actions'),
          if (finished) Muted('This session is finished (${sessionStatus(s)}).'),
          Wrap(spacing: 8, runSpacing: 4, children: [
            if (!finished) OutlinedButton.icon(onPressed: _busy ? null : _commit, icon: const Icon(Icons.commit), label: const Text('Commit')),
            if (canFinish) FilledButton.icon(onPressed: _busy ? null : () => _finish('merge'), icon: const Icon(Icons.merge_type), label: const Text('Merge')),
            if (canFinish) OutlinedButton.icon(onPressed: _busy ? null : () => _finish('keep'), icon: const Icon(Icons.call_split), label: const Text('Keep as branch')),
            if (canFinish)
              OutlinedButton.icon(
                onPressed: _busy ? null : () => _finish('discard'),
                style: OutlinedButton.styleFrom(foregroundColor: bad),
                icon: const Icon(Icons.delete_outline),
                label: const Text('Discard'),
              ),
          ]),
          if (!finished && s['shared'] == true) const Muted('This session shares its folder with the session it came from. Finish that one instead.'),
          const SectionTitle('Pull request'),
          _prCard(p),
          SectionTitle('Files (${_files.length})'),
          if (!_loading && _files.isEmpty && _error == null) const Muted('No changes yet.'),
          if (_files.isNotEmpty) const Muted('Tap a line to comment on it.'),
          for (final f in _files) _fileCard(p, f),
        ]),
      ),
      bottomNavigationBar: n == 0
          ? null
          : Material(
              color: p.panel,
              child: SafeArea(
                top: false,
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(12, 6, 12, 8),
                  child: Row(children: [
                    TextButton.icon(onPressed: _showComments, icon: const Icon(Icons.chat_bubble_outline, size: 18), label: Text('$n comment${n == 1 ? '' : 's'}')),
                    const Spacer(),
                    FilledButton(onPressed: _busy ? null : _sendComments, child: Text('Send all ($n)')),
                  ]),
                ),
              ),
            ),
    );
  }

  Widget _fileCard(OmnexPalette p, Map<String, dynamic> f) {
    final path = _str(f['path']) ?? 'file';
    final open = _open.contains(path);
    final old = _str(f['oldPath']);
    return Card(
      clipBehavior: Clip.antiAlias,
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        ListTile(
          dense: true,
          title: Text(old != null && old != path ? '$old → $path' : path, style: _mono.copyWith(fontSize: 13, color: p.text)),
          subtitle: Text('${fileStatusLabel(f['status'])} · +${_int(f['adds'])} −${_int(f['dels'])}'),
          trailing: Icon(open ? Icons.expand_less : Icons.expand_more),
          onTap: () => setState(() => open ? _open.remove(path) : _open.add(path)),
        ),
        if (open)
          if (f['binary'] == true)
            const Padding(padding: EdgeInsets.fromLTRB(16, 0, 16, 12), child: Muted('Binary file: no line view.'))
          else if (_maps(f['hunks']).isEmpty)
            const Padding(padding: EdgeInsets.fromLTRB(16, 0, 16, 12), child: Muted('No line changes.'))
          else
            for (final h in _maps(f['hunks']))
              HunkView(
                h,
                commented: (r) => _comments.any((c) => c.path == path && c.line == r.line && c.code == r.text),
                onLine: (r) => _comment(f, r),
              ),
      ]),
    );
  }
}

/// One @@ block in unified form with old and new line numbers. Tap a line to comment on it.
class HunkView extends StatelessWidget {
  final Map<String, dynamic> hunk;
  final bool Function(DiffRow row)? commented;
  final void Function(DiffRow row)? onLine;
  const HunkView(this.hunk, {super.key, this.commented, this.onLine});

  @override
  Widget build(BuildContext context) {
    final p = PaletteScope.of(context);
    final rows = [for (final l in _maps(hunk['lines'])) diffRow(l)];
    final w = numberWidth(rows);
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Container(
        color: p.accent.withValues(alpha: 0.06),
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
        child: Text(_str(hunk['header']) ?? '@@', maxLines: 2, overflow: TextOverflow.ellipsis, style: _mono.copyWith(color: p.muted)),
      ),
      for (final r in rows)
        InkWell(
          onTap: r.kind == 'eol' || onLine == null ? null : () => onLine!(r),
          child: Container(
            color: switch (r.kind) { 'add' => ok.withValues(alpha: 0.10), 'del' => bad.withValues(alpha: 0.10), _ => null },
            padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1),
            child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(r.numbers(w), style: _mono.copyWith(color: p.muted)),
              Text(' ${r.sign} ', style: _mono.copyWith(color: switch (r.kind) { 'add' => ok, 'del' => bad, _ => p.muted })),
              Expanded(
                child: Text(r.text, style: _mono.copyWith(color: r.kind == 'eol' ? p.muted : p.text, fontStyle: r.kind == 'eol' ? FontStyle.italic : null)),
              ),
              if (commented?.call(r) ?? false) Icon(Icons.chat_bubble, size: 12, color: p.accent),
            ]),
          ),
        ),
    ]);
  }
}

// ---------------------------------------------------------------- new task

/// Start a session: project, agent, mode and what it should do.
class NewTaskScreen extends StatefulWidget {
  /// The `state` answer (envs, agents).
  final Map<String, dynamic> state;
  const NewTaskScreen({super.key, required this.state});
  @override
  State<NewTaskScreen> createState() => _NewTaskScreenState();
}

class _NewTaskScreenState extends State<NewTaskScreen> {
  final _prompt = TextEditingController();
  String? _env;
  String _agent = 'claude', _mode = 'ask';
  bool _busy = false;

  List<Map<String, dynamic>> get _envs => [
        for (final e in _maps(widget.state['envs']))
          if (_str(e['id']) != null) e
      ];

  String? _firstFolder(Map e) => e['folders'] is List ? (e['folders'] as List).whereType<String>().firstOrNull : null;

  /// An older PC may not say which agents it has: assume both and let it answer.
  bool _has(String agent) {
    final a = widget.state['agents'];
    return a is! Map || a[agent] != false;
  }

  @override
  void initState() {
    super.initState();
    _env = _envs.firstOrNull?['id'] as String?;
    if (!_has('claude') && _has('codex')) _agent = 'codex';
  }

  @override
  void dispose() {
    _prompt.dispose();
    super.dispose();
  }

  Future<void> _start() async {
    final hub = HubScope.of(context);
    final env = _env;
    final text = _prompt.text.trim();
    if (env == null || text.isEmpty) return;
    setState(() => _busy = true);
    try {
      final s = _map(await hub.code({
        'type': 'start',
        'envId': env,
        'prompt': text,
        'agent': _agent,
        'mode': _mode,
        'effort': 'high',
        'model': 'smart',
        'worktree': true,
      }));
      if (!mounted) return;
      final id = _str(s['id']);
      if (id == null) {
        toast(context, 'Started on your PC.');
        Navigator.of(context).pop();
        return;
      }
      final name = _str(_envs.where((e) => e['id'] == env).firstOrNull?['name']);
      Navigator.of(context).pushReplacement(MaterialPageRoute(builder: (_) => SessionScreen(id: id, session: s, envName: name)));
    } catch (e) {
      if (mounted) {
        toast(context, friendlyError(e));
        setState(() => _busy = false);
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = PaletteScope.of(context);
    final envs = _envs;
    final agentOk = _has(_agent);
    final can = !_busy && _env != null && agentOk && _prompt.text.trim().isNotEmpty;
    return Scaffold(
      appBar: AppBar(title: const Text('New task')),
      body: ListView(padding: const EdgeInsets.fromLTRB(16, 8, 16, 32), children: [
        const SectionTitle('Project'),
        if (envs.isEmpty) const Muted('No projects yet. Add a project folder in Omnex → Code on your PC first.'),
        if (envs.isNotEmpty)
          Card(
            child: Column(children: [
              for (final e in envs)
                ListTile(
                  dense: true,
                  leading: Icon(_env == e['id'] ? Icons.radio_button_checked : Icons.radio_button_unchecked, color: _env == e['id'] ? p.accent : p.muted),
                  title: Text(_str(e['name']) ?? 'Project'),
                  subtitle: _firstFolder(e) == null ? null : Text(_firstFolder(e)!, maxLines: 1, overflow: TextOverflow.ellipsis),
                  trailing: e['pinned'] == true ? Icon(Icons.push_pin_outlined, size: 16, color: p.muted) : null,
                  onTap: () => setState(() => _env = e['id'] as String),
                ),
            ]),
          ),
        const SectionTitle('Agent'),
        SegmentedButton<String>(
          segments: [
            ButtonSegment(value: 'claude', label: const Text('Claude Code'), enabled: _has('claude')),
            ButtonSegment(value: 'codex', label: const Text('Codex'), enabled: _has('codex')),
          ],
          selected: {_agent},
          showSelectedIcon: false,
          onSelectionChanged: (s) => setState(() => _agent = s.first),
        ),
        if (!_has('claude') || !_has('codex'))
          Padding(
            padding: const EdgeInsets.only(top: 6),
            child: Muted(!_has('claude') && !_has('codex')
                ? 'Neither Claude Code nor Codex is installed on your PC.'
                : '${!_has('claude') ? 'Claude Code' : 'Codex'} is not installed on your PC.'),
          ),
        const SectionTitle('Mode'),
        Card(
          child: Column(children: [
            for (final m in codeModes.where((m) => m.id != 'auto'))
              ListTile(
                dense: true,
                leading: Icon(_mode == m.id ? Icons.radio_button_checked : Icons.radio_button_unchecked, color: _mode == m.id ? p.accent : p.muted),
                title: Text(m.label),
                subtitle: Text(m.desc),
                onTap: () => setState(() => _mode = m.id),
              ),
          ]),
        ),
        const SectionTitle('Task'),
        TextField(
          controller: _prompt,
          minLines: 4,
          maxLines: 10,
          onChanged: (_) => setState(() {}),
          decoration: const InputDecoration(hintText: 'What should it do?'),
        ),
        const SizedBox(height: 6),
        const Muted('It works in its own worktree (a separate copy on a new branch), so your files stay as they are until you merge.'),
        const SizedBox(height: 16),
        FilledButton.icon(
          onPressed: can ? _start : null,
          icon: _busy ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2)) : const Icon(Icons.play_arrow),
          label: Padding(padding: const EdgeInsets.all(10), child: Text(_busy ? 'Starting…' : 'Start')),
        ),
      ]),
    );
  }
}
