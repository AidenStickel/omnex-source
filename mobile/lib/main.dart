import 'dart:async';

import 'package:material_ui/material_ui.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import 'chat.dart';
import 'companion/companion_screen.dart';
import 'code.dart';
import 'home.dart';
import 'hub.dart';
import 'notes.dart';
import 'phone_notify.dart';
import 'phone_push.dart';
import 'secure_session.dart';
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
import 'wake.dart';
import 'voice_api.dart';
import 'voice_screen.dart';

Future<void> main(List<String> args) async {
  WidgetsFlutterBinding.ensureInitialized();
  final cfg = await ServerConfig.load();
  await initSupabase(cfg.url, cfg.anonKey);
  // N204: instant alerts. A wake-up can start the app in the background; then only the receiver runs.
  await PhonePush.init();
  if (PhonePush.isBackgroundStart(args)) return;
  runApp(const OmnexMobile());
}

/// 5.12: bumped when the sign-in screen re-creates the Supabase client for another
/// server, so the app listens to the new client's sign-in events.
final clientReset = ValueNotifier<int>(0);

/// 5.12: what an auth event means for the Hub (pure, for tests): start, stop or nothing.
/// Token refreshes (about hourly) must not start it again.
String? hubActionFor(AuthChangeEvent event, bool hasSession) => switch (event) {
      AuthChangeEvent.initialSession || AuthChangeEvent.signedIn => hasSession ? 'start' : null,
      AuthChangeEvent.signedOut => 'stop',
      _ => null,
    };

class OmnexMobile extends StatefulWidget {
  const OmnexMobile({super.key});
  @override
  State<OmnexMobile> createState() => _OmnexMobileState();
}

class _OmnexMobileState extends State<OmnexMobile> {
  final _hub = Hub(pairStore: PairStore());
  StreamSubscription<AuthState>? _auth;

  @override
  void initState() {
    super.initState();
    _hub.addListener(() => setState(() {}));
    _listen();
    clientReset.addListener(_listen);
    // 5.12: background checks and notification buttons run here while the app is open.
    PhoneNotify.registerMain();
    if (Supabase.instance.client.auth.currentSession != null) _hub.start();
    // Phone voice update: a PC paired with a code works without signing in to the sync server.
    _hub.loadPaired().then((_) {
      if (_hub.paired != null) _hub.start();
    });
  }

  void _listen() {
    _auth?.cancel();
    _auth = Supabase.instance.client.auth.onAuthStateChange.listen((s) {
      switch (hubActionFor(s.event, s.session != null)) {
        case 'start':
          _hub.start();
        case 'stop':
          if (_hub.paired == null) _hub.stop();
      }
      if (mounted) setState(() {});
    });
  }

  @override
  void dispose() {
    clientReset.removeListener(_listen);
    PhoneNotify.unregisterMain();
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
          home: Supabase.instance.client.auth.currentSession == null && _hub.paired == null ? const SignInScreen() : const Shell(),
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
  final _email = TextEditingController(), _password = TextEditingController(), _server = TextEditingController(), _anon = TextEditingController();
  bool _busy = false, _showServer = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    ServerConfig.load().then((c) {
      if (!mounted) return;
      setState(() {
        _server.text = c.url;
        _anon.text = c.anonKey == builtInAnon ? '' : c.anonKey;
      });
    });
  }

  Future<void> _signIn() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final current = await ServerConfig.load();
      final url = _server.text.trim().replaceAll(RegExp(r'/+$'), '');
      // 5.12: a server rebuilt with a new JWT secret needs its own anon key (empty: the built-in one).
      final anon = _anon.text.trim().isEmpty ? builtInAnon : _anon.text.trim();
      if (url != current.url || anon != current.anonKey) {
        final bad = ServerConfig.validate(url);
        if (bad != null) throw bad;
        await ServerConfig(url, anon).save();
        await Supabase.instance.dispose();
        await initSupabase(url, anon);
        clientReset.value++; // listen to the new client's sign-in events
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
          // Phone voice update: no sync server? Pair straight with the PC.
          TextButton(
              onPressed: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const PairScreen())),
              child: const Text('Sync server down? Pair with your PC by code')),
          if (_showServer) ...[
            TextField(controller: _server, keyboardType: TextInputType.url, decoration: const InputDecoration(labelText: 'Sync server address')),
            const SizedBox(height: 8),
            TextField(controller: _anon, decoration: const InputDecoration(labelText: 'Anon key (leave empty for the built-in server)')),
            const SizedBox(height: 6),
            const Muted('Your Omnex sync server. It is only reachable while Tailscale is on. A server you set up again with a new secret needs its new anon key.'),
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
      // 5.6: the widget's Ask button opens a new chat; the CRT Bot widget opens his screen.
      final host = await WidgetService.launchedHost();
      if (host == 'ask' && mounted) _ask();
      if (host == 'companion' && mounted) _openBot();
    });
    WidgetService.clicks.listen((u) {
      if (u?.host == 'ask' && mounted) _ask();
      if (u?.host == 'companion' && mounted) _openBot();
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
    // 5.12: Allow on an approval notification opens the app; confirm here before the PC runs anything.
    PhoneNotify.onConfirmApproval = (id, detail) {
      if (mounted) _confirmApproval(id, detail);
    };
    WidgetsBinding.instance.addPostFrameCallback((_) => PhoneNotify.takePendingApproval());
  }

  void _openBot() => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const CompanionScreen()));

  Future<void> _confirmApproval(String id, String detail) async {
    final allow = await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        title: const Text('Allow on your PC?'),
        content: Text(detail.isEmpty ? 'Claude Code is asking to use a tool on your PC.' : detail),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Deny')),
          FilledButton(onPressed: () => Navigator.pop(c, true), child: const Text('Allow')),
        ],
      ),
    );
    if (allow == null || !mounted) return;
    try {
      await HubScope.of(context).control({'type': 'approval', 'id': id, 'allow': allow});
      if (mounted) toast(context, allow ? 'Allowed on your PC.' : 'Denied on your PC.');
    } catch (e) {
      if (mounted) toast(context, friendlyError(e));
    }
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
      'home': (HomeTab(onGo: go, onNewChat: _ask), const NavigationDestination(icon: Icon(Icons.home_outlined), selectedIcon: Icon(Icons.home), label: 'Home')),
      'chat': (const ChatTab(), const NavigationDestination(icon: Icon(Icons.chat_bubble_outline), selectedIcon: Icon(Icons.chat_bubble), label: 'Chat')),
      // 5.10 (N151): coding sessions on your PC, over the live link.
      'code': (CodeTab(active: _tab == 'code'), const NavigationDestination(icon: Icon(Icons.code), selectedIcon: Icon(Icons.code), label: 'Code')),
      'stats': (const StatsTab(), const NavigationDestination(icon: Icon(Icons.insights_outlined), selectedIcon: Icon(Icons.insights), label: 'Stats')),
      // 5.8.4 (N127): notes that sync to every device.
      'notes': (const NotesTab(), const NavigationDestination(icon: Icon(Icons.sticky_note_2_outlined), selectedIcon: Icon(Icons.sticky_note_2), label: 'Notes')),
      'tasks': (const TasksTab(), const NavigationDestination(icon: Icon(Icons.task_alt_outlined), selectedIcon: Icon(Icons.task_alt), label: 'Tasks')),
      'pc': (const PcTab(), const NavigationDestination(icon: Icon(Icons.computer_outlined), selectedIcon: Icon(Icons.computer), label: 'PC')),
    };
    final ids = hub.advanced ? advancedTabs : simpleTabs;
    final index = ids.contains(_tab) ? ids.indexOf(_tab) : 0;
    return Scaffold(
      appBar: AppBar(
        title: brand(size: 22),
        actions: [
          ActionChip(
            avatar: Icon(hub.live ? Icons.bolt : Icons.cloud_sync, size: 16, color: hub.live ? p.ok : p.muted),
            label: Text(hub.connecting ? 'Connecting…' : (hub.live ? 'Live' : 'Sync'), style: const TextStyle(fontSize: 12)),
            onPressed: () => showModalBottomSheet(context: context, showDragHandle: true, builder: (_) => const ConnectionSheet()),
          ),
          // Phone voice update: "Hey Omnex" and push-to-talk.
          IconButton(
            tooltip: 'Voice',
            icon: const Icon(Icons.mic_none),
            onPressed: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const VoiceScreen())),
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
      // 5.12: hidden tabs know they are hidden, so they stop polling.
      body: IndexedStack(index: index, children: [for (final id in ids) TabActive(active: id == ids[index], child: all[id]!.$1)]),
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
    final p = PaletteScope.of(context);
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
            // N206: wake the PC from the same Wi-Fi (wake-on-LAN must be on in the PC's network card settings).
            if (h.wake != null)
              Padding(
                padding: const EdgeInsets.only(top: 8),
                child: OutlinedButton.icon(
                  icon: const Icon(Icons.power_settings_new),
                  label: const Text('Wake PC (same Wi-Fi)'),
                  onPressed: () async {
                    try {
                      await wakePc(h.wake!);
                      if (context.mounted) toast(context, 'Wake signal sent. Your PC takes up to a minute to come up; then press Reconnect.');
                    } catch (e) {
                      if (context.mounted) toast(context, "Couldn't send the wake signal: $e");
                    }
                  },
                ),
              ),
            if (hub.pcVersion.isNotEmpty) Muted('Omnex ${hub.pcVersion} on the PC'),
            // 5.12: why the live link isn't up, per address.
            if (!hub.live && hub.mode != LinkMode.server)
              for (final e in hub.linkErrors.entries) Padding(padding: const EdgeInsets.only(top: 4), child: Text('${e.key}: ${e.value}', style: TextStyle(color: p.warn, fontSize: 13))),
          ],
          const SizedBox(height: 12),
          OutlinedButton.icon(onPressed: hub.connecting ? null : hub.refreshLink, icon: const Icon(Icons.refresh), label: const Text('Reconnect')),
        ]),
      ),
    );
  }
}
