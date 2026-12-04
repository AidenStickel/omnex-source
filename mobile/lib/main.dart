import 'dart:async';

import 'package:material_ui/material_ui.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import 'chat.dart';
import 'code.dart';
import 'home.dart';
import 'hub.dart';
import 'notes.dart';
import 'phone_notify.dart';
import 'share_intake.dart';
import 'omnex_api.dart';
import 'pc.dart';
import 'settings.dart';
import 'tutorial.dart';
import 'widget_service.dart';
import 'stats.dart';
import 'tasks.dart';
import 'theme.dart';
import 'ui.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  final cfg = await ServerConfig.load();
  await Supabase.initialize(url: cfg.url, publishableKey: cfg.anonKey);
  runApp(const OmnexMobile());
}

class OmnexMobile extends StatefulWidget {
  const OmnexMobile({super.key});
  @override
  State<OmnexMobile> createState() => _OmnexMobileState();
}

class _OmnexMobileState extends State<OmnexMobile> {
  final _hub = Hub();
  StreamSubscription<AuthState>? _auth;

  @override
  void initState() {
    super.initState();
    _hub.addListener(() => setState(() {}));
    _auth = Supabase.instance.client.auth.onAuthStateChange.listen((s) {
      if (s.session != null) _hub.start();
      setState(() {});
    });
    if (Supabase.instance.client.auth.currentSession != null) _hub.start();
  }

  @override
  void dispose() {
    _auth?.cancel();
    _hub.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final p = paletteFor(_hub.effectiveTheme);
    return HubScope(
      hub: _hub,
      child: PaletteScope(
        palette: p,
        child: MaterialApp(
          title: 'Omnex',
          debugShowCheckedModeBanner: false,
          theme: themeFor(p),
          home: Supabase.instance.client.auth.currentSession == null ? const SignInScreen() : const Shell(),
        ),
      ),
    );
  }
}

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
      setState(() => _error = friendlyError(e));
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
          const Center(child: Muted('Every AI. One destination.')),
          const SizedBox(height: 36),
          TextField(controller: _email, keyboardType: TextInputType.emailAddress, autofillHints: const [AutofillHints.email], decoration: const InputDecoration(labelText: 'Email')),
          const SizedBox(height: 12),
          TextField(
              controller: _password,
              obscureText: true,
              autofillHints: const [AutofillHints.password],
              decoration: const InputDecoration(labelText: 'Password'),
              onSubmitted: (_) => _signIn()),
          const SizedBox(height: 8),
          const Muted('Use the same Omnex account you sign in with on your computer.'),
          if (_error != null) ErrorText(_error!),
          const SizedBox(height: 20),
          FilledButton(onPressed: _busy ? null : _signIn, child: Padding(padding: const EdgeInsets.all(12), child: Text(_busy ? 'Signing in…' : 'Sign in'))),
          const SizedBox(height: 12),
          TextButton(onPressed: () => setState(() => _showServer = !_showServer), child: Text(_showServer ? 'Hide server' : 'Server settings')),
          if (_showServer) ...[
            TextField(controller: _server, keyboardType: TextInputType.url, decoration: const InputDecoration(labelText: 'Sync server address')),
            const SizedBox(height: 6),
            const Muted('Your Omnex sync server. It is only reachable while Tailscale is on.'),
          ],
        ]),
      ),
    );
  }
}

// ---------------------------------------------------------------- shell

class Shell extends StatefulWidget {
  const Shell({super.key});
  @override
  State<Shell> createState() => _ShellState();
}

class _ShellState extends State<Shell> {
  /// Current tab by name, so switching Advanced mode keeps you on the same screen.
  String _tab = 'home';

  @override
  void initState() {
    super.initState();
    // 5.6: the tutorial opens by itself once on a new install.
    WidgetsBinding.instance.addPostFrameCallback((_) async {
      if (await Tutorial.due() && mounted) Tutorial.open(context, advanced: HubScope.of(context).advanced);
      // 5.6: the widget's Ask button opens a new chat.
      if (await WidgetService.launchedForAsk() && mounted) _ask();
    });
    WidgetService.clicks.listen((u) {
      if (u?.host == 'ask' && mounted) _ask();
      if (u?.host == 'notes' && mounted) setState(() => _tab = 'notes');
    });
    // 5.8.4 (N128): Share to Omnex from any app.
    ShareIntake.listen(() => context);
    // 5.8.4 (N128): tapping a notification's Reply opened the app with no model chosen yet.
    PhoneNotify.onOpenChat = (text) {
      if (mounted) Navigator.of(context).push(MaterialPageRoute(builder: (_) => ChatScreen(initialText: text)));
    };
    // 5.9: "Continue on your phone" from the PC opens that chat here.
    PhoneNotify.onOpenConversation = (id) {
      if (mounted) Navigator.of(context).push(MaterialPageRoute(builder: (_) => ChatScreen(conversation: {'id': id, 'title': 'Continued from your PC'})));
    };
  }

  void _ask() {
    setState(() => _tab = 'chat');
    Navigator.of(context).push(MaterialPageRoute(builder: (_) => const ChatScreen()));
  }

  void go(int i) => setState(() => _tab = const ['home', 'chat', 'stats', 'tasks', 'pc', 'notes', 'code'][i]);

  @override
  Widget build(BuildContext context) {
    final hub = HubScope.of(context);
    final p = PaletteScope.of(context);
    // 5.5: simple mode shows Home, Chat, Notes, Tasks; Advanced adds Code (5.10), Stats and PC.
    final all = <String, (Widget, NavigationDestination)>{
      'home': (HomeTab(onGo: go), const NavigationDestination(icon: Icon(Icons.home_outlined), selectedIcon: Icon(Icons.home), label: 'Home')),
      'chat': (const ChatTab(), const NavigationDestination(icon: Icon(Icons.chat_bubble_outline), selectedIcon: Icon(Icons.chat_bubble), label: 'Chat')),
      // 5.10 (N151): coding sessions on your PC, over the live link.
      'code': (CodeTab(active: _tab == 'code'), const NavigationDestination(icon: Icon(Icons.code), selectedIcon: Icon(Icons.code), label: 'Code')),
      'stats': (const StatsTab(), const NavigationDestination(icon: Icon(Icons.insights_outlined), selectedIcon: Icon(Icons.insights), label: 'Stats')),
      // 5.8.4 (N127): notes that sync to every device.
      'notes': (const NotesTab(), const NavigationDestination(icon: Icon(Icons.sticky_note_2_outlined), selectedIcon: Icon(Icons.sticky_note_2), label: 'Notes')),
      'tasks': (const TasksTab(), const NavigationDestination(icon: Icon(Icons.task_alt_outlined), selectedIcon: Icon(Icons.task_alt), label: 'Tasks')),
      'pc': (const PcTab(), const NavigationDestination(icon: Icon(Icons.computer_outlined), selectedIcon: Icon(Icons.computer), label: 'PC')),
    };
    final ids = hub.advanced ? const ['home', 'chat', 'code', 'notes', 'stats', 'tasks', 'pc'] : const ['home', 'chat', 'notes', 'tasks'];
    final index = ids.contains(_tab) ? ids.indexOf(_tab) : 0;
    return Scaffold(
      appBar: AppBar(
        title: brand(size: 22),
        actions: [
          ActionChip(
            avatar: Icon(hub.live ? Icons.bolt : Icons.cloud_sync, size: 16, color: hub.live ? ok : p.muted),
            label: Text(hub.connecting ? 'Connecting…' : (hub.live ? 'Live' : 'Sync'), style: const TextStyle(fontSize: 12)),
            onPressed: () => showModalBottomSheet(context: context, showDragHandle: true, builder: (_) => const ConnectionSheet()),
          ),
          IconButton(
            tooltip: 'Notifications',
            icon: const Icon(Icons.notifications_none),
            onPressed: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const NotificationsScreen())),
          ),
          const TutorialButton(),
          IconButton(
            tooltip: 'Settings',
            icon: const Icon(Icons.settings_outlined),
            onPressed: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const SettingsScreen())),
          ),
        ],
      ),
      body: IndexedStack(index: index, children: [for (final id in ids) all[id]!.$1]),
      bottomNavigationBar: NavigationBar(
        selectedIndex: index,
        onDestinationSelected: (i) => setState(() => _tab = ids[i]),
        destinations: [for (final id in ids) all[id]!.$2],
      ),
    );
  }
}

/// How the phone reaches the PC: Auto (live when possible), Live only, Sync server only.
class ConnectionSheet extends StatelessWidget {
  const ConnectionSheet({super.key});

  @override
  Widget build(BuildContext context) {
    final hub = HubScope.of(context);
    final h = hub.host;
    return SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(20, 0, 20, 20),
        child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
          const Text('Connection', style: TextStyle(fontSize: 20, fontWeight: FontWeight.w700)),
          const SizedBox(height: 4),
          Muted(hub.live ? 'Connected directly to ${h?.name ?? 'your PC'} (${hub.routeLabel}). Replies stream as they are written.' : 'Using your sync server. Chats and controls take a few seconds longer and replies arrive whole.'),
          const SizedBox(height: 12),
          SegmentedButton<LinkMode>(
            segments: const [
              ButtonSegment(value: LinkMode.auto, label: Text('Auto')),
              ButtonSegment(value: LinkMode.live, label: Text('Live only')),
              ButtonSegment(value: LinkMode.server, label: Text('Sync only')),
            ],
            selected: {hub.mode},
            onSelectionChanged: (s) => hub.setMode(s.first),
          ),
          const SizedBox(height: 12),
          if (h == null)
            const Muted('Your PC has not published a live link yet. Turn it on in Omnex → Settings → Omnex Mobile on the PC marked as the phone\'s computer.')
          else ...[
            Muted('PC: ${h.name} · port ${h.port}'),
            for (final a in h.addresses) Muted('${a.kind == 'tailscale' ? 'Tailscale' : 'Wi-Fi'} ${a.ip}'),
            Muted('Certificate ${h.fingerprint.substring(0, 23)}…'),
          ],
          const SizedBox(height: 12),
          OutlinedButton.icon(onPressed: hub.connecting ? null : hub.refreshLink, icon: const Icon(Icons.refresh), label: const Text('Reconnect')),
        ]),
      ),
    );
  }
}
