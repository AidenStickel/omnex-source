import 'dart:async';

import 'package:material_ui/material_ui.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import 'omnex_api.dart';

// Omnex Dark palette (matches the desktop default theme and the README badge).
const _bg = Color(0xFF0E0C16);
const _panel = Color(0xFF1F1B31);
const _accent = Color(0xFFB384F8);
const _accentDeep = Color(0xFF8B3DFF);

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  final cfg = await ServerConfig.load();
  await Supabase.initialize(url: cfg.url, publishableKey: cfg.anonKey);
  runApp(const OmnexMobile());
}

class OmnexMobile extends StatelessWidget {
  const OmnexMobile({super.key});

  @override
  Widget build(BuildContext context) {
    final scheme = ColorScheme.fromSeed(seedColor: _accentDeep, brightness: Brightness.dark, surface: _bg, primary: _accent);
    return MaterialApp(
      title: 'Omnex',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(
        colorScheme: scheme,
        scaffoldBackgroundColor: _bg,
        cardTheme: const CardThemeData(color: _panel, elevation: 0, margin: EdgeInsets.symmetric(vertical: 6)),
        inputDecorationTheme: InputDecorationTheme(
          filled: true,
          fillColor: _panel,
          border: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: BorderSide.none),
        ),
        navigationBarTheme: const NavigationBarThemeData(backgroundColor: _panel, indicatorColor: Color(0x55B384F8)),
      ),
      home: const AuthGate(),
    );
  }
}

/// Shows sign-in until there is a session, then the app.
class AuthGate extends StatelessWidget {
  const AuthGate({super.key});

  @override
  Widget build(BuildContext context) {
    return StreamBuilder<AuthState>(
      stream: Supabase.instance.client.auth.onAuthStateChange,
      builder: (context, _) => Supabase.instance.client.auth.currentSession == null ? const SignInScreen() : const HomeScreen(),
    );
  }
}

Widget brand({double size = 28}) => Row(mainAxisSize: MainAxisSize.min, children: [
      Image.asset('assets/omnex-mark.png', width: size, height: size),
      const SizedBox(width: 10),
      Text('OMNEX', style: TextStyle(fontSize: size * 0.7, fontWeight: FontWeight.w800, letterSpacing: 3)),
    ]);

// ---------------------------------------------------------------- sign in

class SignInScreen extends StatefulWidget {
  const SignInScreen({super.key});
  @override
  State<SignInScreen> createState() => _SignInScreenState();
}

class _SignInScreenState extends State<SignInScreen> {
  final _email = TextEditingController(), _password = TextEditingController(), _server = TextEditingController();
  bool _busy = false, _showServer = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    ServerConfig.load().then((c) => setState(() => _server.text = c.url));
  }

  Future<void> _signIn() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final current = await ServerConfig.load();
      final url = _server.text.trim().replaceAll(RegExp(r'/+$'), '');
      if (url != current.url) {
        final bad = ServerConfig.validate(url);
        if (bad != null) throw bad;
        await ServerConfig(url, current.anonKey).save();
        await Supabase.instance.dispose();
        await Supabase.initialize(url: url, publishableKey: current.anonKey);
      }
      await Supabase.instance.client.auth.signInWithPassword(email: _email.text.trim(), password: _password.text);
    } on AuthException catch (e) {
      setState(() => _error = e.message);
    } catch (e) {
      setState(() => _error = e.toString().contains('SocketException') || e.toString().contains('Failed host lookup')
          ? "Can't reach your Omnex server. Turn on Tailscale on this phone and check your PC is on."
          : e.toString());
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: SafeArea(
        child: ListView(padding: const EdgeInsets.all(24), children: [
          const SizedBox(height: 40),
          Center(child: Image.asset('assets/omnex-mark.png', width: 96, height: 96)),
          const SizedBox(height: 16),
          const Center(child: Text('OMNEX', style: TextStyle(fontSize: 30, fontWeight: FontWeight.w800, letterSpacing: 6))),
          const SizedBox(height: 6),
          const Center(child: Text('Every AI. One destination.', style: TextStyle(color: Colors.white60))),
          const SizedBox(height: 36),
          TextField(controller: _email, keyboardType: TextInputType.emailAddress, autofillHints: const [AutofillHints.email], decoration: const InputDecoration(labelText: 'Email')),
          const SizedBox(height: 12),
          TextField(controller: _password, obscureText: true, autofillHints: const [AutofillHints.password], decoration: const InputDecoration(labelText: 'Password'), onSubmitted: (_) => _signIn()),
          const SizedBox(height: 8),
          const Text('Use the same Omnex account you sign in with on your computer.', style: TextStyle(color: Colors.white60, fontSize: 13)),
          if (_error != null) Padding(padding: const EdgeInsets.only(top: 12), child: Text(_error!, style: const TextStyle(color: Color(0xFFFF8A80)))),
          const SizedBox(height: 20),
          FilledButton(onPressed: _busy ? null : _signIn, child: Padding(padding: const EdgeInsets.all(12), child: Text(_busy ? 'Signing in…' : 'Sign in'))),
          const SizedBox(height: 12),
          TextButton(onPressed: () => setState(() => _showServer = !_showServer), child: Text(_showServer ? 'Hide server' : 'Server settings')),
          if (_showServer) ...[
            TextField(controller: _server, keyboardType: TextInputType.url, decoration: const InputDecoration(labelText: 'Sync server address')),
            const SizedBox(height: 6),
            const Text('Your Omnex sync server. It is only reachable while Tailscale is on.', style: TextStyle(color: Colors.white60, fontSize: 13)),
          ],
        ]),
      ),
    );
  }
}

// ---------------------------------------------------------------- home

class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key});
  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  int _tab = 0;
  final _tasksKey = GlobalKey<_TasksTabState>();

  @override
  Widget build(BuildContext context) {
    final tabs = [
      QueueTab(onQueued: () => setState(() {
            _tab = 1;
            _tasksKey.currentState?.refresh();
          })),
      TasksTab(key: _tasksKey),
      const UsageTab(),
    ];
    return Scaffold(
      appBar: AppBar(
        backgroundColor: _bg,
        title: brand(size: 24),
        actions: [
          IconButton(
            tooltip: 'Sign out',
            icon: const Icon(Icons.logout),
            onPressed: () => Supabase.instance.client.auth.signOut(),
          ),
        ],
      ),
      body: IndexedStack(index: _tab, children: tabs),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _tab,
        onDestinationSelected: (i) => setState(() => _tab = i),
        destinations: const [
          NavigationDestination(icon: Icon(Icons.edit_note), label: 'Queue'),
          NavigationDestination(icon: Icon(Icons.task_alt), label: 'Tasks'),
          NavigationDestination(icon: Icon(Icons.hourglass_bottom), label: 'Usage'),
        ],
      ),
    );
  }
}

String friendlyError(Object e) {
  final s = e.toString();
  if (s.contains('SocketException') || s.contains('Failed host lookup') || s.contains('Connection')) {
    return "Can't reach your Omnex server. Turn on Tailscale and make sure your PC is on.";
  }
  return s.replaceFirst('Invalid argument(s): ', '');
}

// ---------------------------------------------------------------- queue

class QueueTab extends StatefulWidget {
  final VoidCallback onQueued;
  const QueueTab({super.key, required this.onQueued});
  @override
  State<QueueTab> createState() => _QueueTabState();
}

class _QueueTabState extends State<QueueTab> {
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
    _load();
  }

  Future<void> _load() async {
    try {
      final r = await Future.wait([_api.projects(), _api.models()]);
      setState(() {
        _projects = r[0] as List<Project>;
        _models = r[1] as List<ModelChoice>;
        _project ??= _projects.isEmpty ? null : _projects.first.id;
      });
    } catch (e) {
      setState(() => _msg = friendlyError(e));
    }
  }

  Future<void> _queue() async {
    setState(() {
      _busy = true;
      _msg = null;
    });
    try {
      await _api.queue(prompt: _prompt.text, title: _title.text, projectId: _project, model: _model);
      _prompt.clear();
      _title.clear();
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Sent to your computer. It runs as soon as it can.')));
      }
      widget.onQueued();
    } catch (e) {
      setState(() => _msg = friendlyError(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return RefreshIndicator(
      onRefresh: _load,
      child: ListView(padding: const EdgeInsets.all(16), children: [
        const Text('Queue a prompt', style: TextStyle(fontSize: 22, fontWeight: FontWeight.w700)),
        const SizedBox(height: 4),
        const Text('It runs on your computer, even after a usage limit resets. The answer shows up in Tasks.', style: TextStyle(color: Colors.white60)),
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
        if (_msg != null) Padding(padding: const EdgeInsets.only(top: 12), child: Text(_msg!, style: const TextStyle(color: Color(0xFFFF8A80)))),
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

// ---------------------------------------------------------------- tasks

class TasksTab extends StatefulWidget {
  const TasksTab({super.key});
  @override
  State<TasksTab> createState() => _TasksTabState();
}

class _TasksTabState extends State<TasksTab> {
  final _api = OmnexApi();
  List<PhoneRequest> _requests = [];
  Map<String, TaskInfo> _tasks = {};
  String? _error;
  bool _loading = true;
  Timer? _timer;

  @override
  void initState() {
    super.initState();
    refresh();
    _timer = Timer.periodic(const Duration(seconds: 15), (_) => refresh());
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  Future<void> refresh() async {
    try {
      final reqs = await _api.requests();
      final tasks = await _api.tasks([for (final r in reqs) if (r.taskId != null) r.taskId!]);
      if (!mounted) return;
      setState(() {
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

  String _status(PhoneRequest r) {
    final t = r.taskId == null ? null : _tasks[r.taskId];
    if (t == null) return stateLabel(r.state);
    if (t.state == 'waiting_limit' && t.nextRunAt > 0) {
      return '${stateLabel(t.state)} · ${untilText(t.nextRunAt)}';
    }
    return stateLabel(t.state);
  }

  Color _color(PhoneRequest r) {
    final s = (r.taskId == null ? null : _tasks[r.taskId])?.state ?? r.state;
    if (s == 'completed') return const Color(0xFF7CE38B);
    if (s == 'failed' || s == 'rejected' || s == 'blocked' || s == 'unknown_submission') return const Color(0xFFFF8A80);
    if (s == 'waiting_limit' || s == 'paused') return const Color(0xFFFFC66D);
    return _accent;
  }

  @override
  Widget build(BuildContext context) {
    return RefreshIndicator(
      onRefresh: refresh,
      child: ListView(padding: const EdgeInsets.all(16), children: [
        const Text('From your phone', style: TextStyle(fontSize: 22, fontWeight: FontWeight.w700)),
        const SizedBox(height: 8),
        if (_error != null) Text(_error!, style: const TextStyle(color: Color(0xFFFF8A80))),
        if (_loading) const Padding(padding: EdgeInsets.all(24), child: Center(child: CircularProgressIndicator())),
        if (!_loading && _requests.isEmpty && _error == null)
          const Padding(padding: EdgeInsets.all(24), child: Text('Nothing queued yet. Use Queue to send a prompt to your computer.', style: TextStyle(color: Colors.white60))),
        for (final r in _requests)
          Card(
            child: ListTile(
              title: Text(r.title.isNotEmpty ? r.title : r.prompt, maxLines: 2, overflow: TextOverflow.ellipsis),
              subtitle: Padding(
                padding: const EdgeInsets.only(top: 4),
                child: Row(children: [
                  Icon(Icons.circle, size: 10, color: _color(r)),
                  const SizedBox(width: 6),
                  Expanded(child: Text(_status(r))),
                ]),
              ),
              trailing: const Icon(Icons.chevron_right),
              onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => TaskDetail(request: r, task: r.taskId == null ? null : _tasks[r.taskId]))).then((_) => refresh()),
            ),
          ),
      ]),
    );
  }
}

String untilText(int ms) {
  final d = DateTime.fromMillisecondsSinceEpoch(ms).difference(DateTime.now());
  if (d.isNegative) return 'any moment now';
  if (d.inHours > 0) return 'in ${d.inHours}h ${d.inMinutes % 60}m';
  return 'in ${d.inMinutes + 1}m';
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
    final r = widget.request, t = widget.task;
    return Scaffold(
      appBar: AppBar(backgroundColor: _bg, title: const Text('Task')),
      body: ListView(padding: const EdgeInsets.all(16), children: [
        Text(stateLabel(t?.state ?? r.state), style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700, color: _accent)),
        if (r.reason != null) Padding(padding: const EdgeInsets.only(top: 6), child: Text(r.reason!, style: const TextStyle(color: Color(0xFFFF8A80)))),
        if (t?.lastError != null) Padding(padding: const EdgeInsets.only(top: 6), child: Text(t!.lastError!, style: const TextStyle(color: Color(0xFFFF8A80)))),
        if (t?.statusNote != null) Padding(padding: const EdgeInsets.only(top: 6), child: Text(t!.statusNote!, style: const TextStyle(color: Colors.white70))),
        const SizedBox(height: 16),
        const Text('Prompt', style: TextStyle(color: Colors.white60)),
        Card(child: Padding(padding: const EdgeInsets.all(12), child: SelectableText(r.prompt))),
        const SizedBox(height: 12),
        const Text('Answer', style: TextStyle(color: Colors.white60)),
        if (_loading) const Padding(padding: EdgeInsets.all(16), child: Center(child: CircularProgressIndicator())),
        if (_error != null) Text(_error!, style: const TextStyle(color: Color(0xFFFF8A80))),
        if (!_loading && _error == null)
          Card(
            child: Padding(
              padding: const EdgeInsets.all(12),
              child: SelectableText(_answer ?? 'No answer yet. It appears here after your computer runs the task.', style: TextStyle(color: _answer == null ? Colors.white60 : null)),
            ),
          ),
        if (r.state == 'new') ...[
          const SizedBox(height: 20),
          OutlinedButton(
            onPressed: () async {
              await _api.withdraw(r.id);
              if (context.mounted) Navigator.of(context).pop();
            },
            child: const Text('Withdraw (not picked up yet)'),
          ),
        ],
      ]),
    );
  }
}

// ---------------------------------------------------------------- usage

class UsageTab extends StatefulWidget {
  const UsageTab({super.key});
  @override
  State<UsageTab> createState() => _UsageTabState();
}

class _UsageTabState extends State<UsageTab> {
  final _api = OmnexApi();
  List<Limit> _limits = [];
  String? _error;
  bool _loading = true;
  Timer? _timer;

  @override
  void initState() {
    super.initState();
    _load();
    _timer = Timer.periodic(const Duration(seconds: 30), (_) => _load());
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  Future<void> _load() async {
    try {
      final l = await _api.limits();
      if (!mounted) return;
      setState(() {
        _limits = l.where((x) => x.resetAt > DateTime.now().millisecondsSinceEpoch).toList();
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
    return RefreshIndicator(
      onRefresh: _load,
      child: ListView(padding: const EdgeInsets.all(16), children: [
        const Text('Usage', style: TextStyle(fontSize: 22, fontWeight: FontWeight.w700)),
        const SizedBox(height: 8),
        if (_error != null) Text(_error!, style: const TextStyle(color: Color(0xFFFF8A80))),
        if (_loading) const Padding(padding: EdgeInsets.all(24), child: Center(child: CircularProgressIndicator())),
        if (!_loading && _error == null && _limits.isEmpty)
          const Card(
            child: ListTile(
              leading: Icon(Icons.check_circle, color: Color(0xFF7CE38B)),
              title: Text('Everything is available'),
              subtitle: Text('No AI is out of usage right now.'),
            ),
          ),
        for (final l in _limits)
          Card(
            child: ListTile(
              leading: const Icon(Icons.hourglass_bottom, color: Color(0xFFFFC66D)),
              title: Text(providerLabel(l.providerId)),
              subtitle: Text('Out of usage · back ${untilText(l.resetAt)}${l.exact ? '' : ' (estimated)'}'),
            ),
          ),
        const SizedBox(height: 12),
        const Text('Prompts you queue wait for the reset and run automatically on your computer.', style: TextStyle(color: Colors.white60)),
      ]),
    );
  }
}
