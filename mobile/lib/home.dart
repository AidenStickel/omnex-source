// Home: your PC at a glance (online, automation, usage limits, latest
// notifications) and shortcuts to chat and queue.
import 'dart:async';

import 'package:material_ui/material_ui.dart';

import 'agents.dart';
import 'browser.dart';
import 'companion/companion_screen.dart';
import 'code.dart';
import 'omnex_api.dart';
import 'pc.dart';
import 'phone_notify.dart';
import 'selfbuild.dart';
import 'improve_card.dart';
import 'settings.dart';
import 'support.dart';
import 'tasks.dart';
import 'theme.dart';
import 'ui.dart';

class HomeTab extends StatefulWidget {
  final void Function(int tab) onGo;
  /// 5.12: opens a new chat (same as the widget's Ask button).
  final VoidCallback? onNewChat;
  const HomeTab({super.key, required this.onGo, this.onNewChat});
  @override
  State<HomeTab> createState() => _HomeTabState();
}

class _HomeTabState extends State<HomeTab> {
  Map<String, dynamic>? _s;
  String? _error;
  bool _loading = true;
  Timer? _timer;
  bool _shown = true;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
    // 5.12: only while Home is on screen.
    _timer = Timer.periodic(const Duration(seconds: 10), (_) {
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
      PhoneNotify.approvals(s); // 5.8.4: Allow / Deny right from the notification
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

  @override
  Widget build(BuildContext context) {
    final p = PaletteScope.of(context);
    final hub = HubScope.of(context);
    final s = _s;
    final at = (s?['at'] ?? 0) as int;
    final fresh = hub.live || DateTime.now().millisecondsSinceEpoch - at < 3 * 60_000;
    final auto = (s?['automation'] ?? const {}) as Map;
    final counts = (auto['counts'] ?? const {}) as Map;
    final limits = (s?['limits'] ?? const []) as List;
    final notes = (s?['notifications'] ?? const []) as List;
    int c(String k) => (counts[k] ?? 0) as int;
    return RefreshIndicator(
      onRefresh: () async {
        await hub.refreshLink();
        await _load();
      },
      child: ListView(padding: const EdgeInsets.all(16), children: [
        if (hub.updateRequest != null)
          Card(
            child: ListTile(
              leading: Icon(Icons.system_update, color: p.accent),
              title: Text('Update to Omnex ${hub.updateRequest!.version}'),
              subtitle: Text('${hub.updateRequest!.fromName} asked your devices to update.'),
              trailing: Wrap(children: [
                TextButton(onPressed: hub.dismissUpdateRequest, child: const Text('Later')),
                FilledButton(
                    onPressed: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const SettingsScreen())),
                    child: const Text('Update')),
              ]),
            ),
          ),
        if (_error != null) ErrorText(_error!),
        if (_loading) const Padding(padding: EdgeInsets.all(24), child: Center(child: CircularProgressIndicator())),
        if (!_loading && s == null && _error == null)
          const Card(
              child: ListTile(
                  leading: Icon(Icons.info_outline),
                  title: Text('Waiting for your PC'),
                  subtitle: Text('Mark a computer as the phone\'s computer in Omnex → Settings → Omnex Mobile. Its status shows up here within a minute.'))),
        if (s != null) ...[
          Card(
            child: ListTile(
              leading: Icon(Icons.computer, color: fresh ? p.ok : p.warn, size: 32),
              title: Text((s['name'] ?? 'Your PC') as String, style: const TextStyle(fontWeight: FontWeight.w700)),
              subtitle: Text(fresh ? 'Online · Omnex ${s['version'] ?? ''} · ${hub.routeLabel}' : 'Last seen ${agoText(at)} · may be asleep or off'),
            ),
          ),
          tileGrid([
            StatTile('Automation', auto['enabled'] == true ? (auto['dryRun'] == true ? 'Dry run' : 'On') : 'Off',
                color: auto['enabled'] == true ? p.ok : p.muted, sub: auto['busy'] == true ? 'Working on a task' : 'Idle'),
            StatTile('Tasks waiting', '${c('queued') + c('ready') + c('waiting_limit')}', sub: '${c('running') + c('submitting')} running'),
            StatTile('Need you', '${c('blocked') + c('unknown_submission') + c('failed')}',
                color: c('blocked') + c('unknown_submission') + c('failed') > 0 ? p.bad : null, sub: 'blocked or failed'),
            StatTile('Out of usage', '${limits.length}', color: limits.isEmpty ? p.ok : p.warn, sub: limits.isEmpty ? 'everything available' : 'see below'),
          ]),
        ],
        // 5.8.5 (P5): the occasional support nudge.
        SupportNudge(version: hub.version),
        // 5.8.4 (N107): permission prompts, plan meters and agents.
        if (s != null) AgentsSection(status: s, onChanged: _load),
        // N208: Build itself (Omnex Next) with Stop, Keep and Undo.
        if (s != null) SelfBuildCard(status: s, onChanged: _load),
        // N204: Improve with Start, Stop, Approve and Reject.
        if (s != null) ImproveCard(status: s, onChanged: _load),
        const SectionTitle('Quick actions'),
        Row(children: [
          Expanded(child: FilledButton.icon(onPressed: widget.onNewChat ?? () => widget.onGo(1), icon: const Icon(Icons.chat_bubble_outline), label: const Text('New chat'))),
          const SizedBox(width: 10),
          Expanded(
              child: OutlinedButton.icon(
                  onPressed: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const QueueScreen())),
                  icon: const Icon(Icons.schedule_send),
                  label: const Text('Queue task'))),
        ]),
        // 5.10 (N151): coding sessions on your PC (a tab in Advanced mode, a screen otherwise).
        const SizedBox(height: 8),
        OutlinedButton.icon(
          onPressed: () => hub.advanced ? widget.onGo(6) : Navigator.of(context).push(MaterialPageRoute(builder: (_) => const CodeScreen())),
          icon: const Icon(Icons.code),
          label: const Text('Code sessions'),
        ),
        // Phone companion: CRT Bot on the phone (check-in, pokes, camera games, the phone as the PC's camera).
        const SizedBox(height: 8),
        OutlinedButton.icon(
          onPressed: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const CompanionScreen())),
          icon: const Icon(Icons.smart_toy_outlined),
          label: const Text('CRT Bot'),
        ),
        // 5.11 (N166): browser tasks on your PC through the Omnex extension.
        const SizedBox(height: 8),
        OutlinedButton.icon(
          onPressed: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const BrowserScreen())),
          icon: const Icon(Icons.travel_explore),
          label: const Text('Browser tasks'),
        ),
        if (limits.isNotEmpty) ...[
          const SectionTitle('Usage limits'),
          for (final l in limits)
            Card(
              child: ListTile(
                leading: Icon(Icons.hourglass_bottom, color: PaletteScope.of(context).warn),
                title: Text(providerLabel((l['providerId'] ?? '') as String)),
                subtitle: Text('Back ${untilText((l['resetAt'] ?? 0) as int)}${l['exact'] == true ? '' : ' (estimated)'}'),
              ),
            ),
        ],
        if (notes.isNotEmpty) ...[
          SectionTitle('Latest notifications',
              trailing: TextButton(onPressed: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const NotificationsScreen())), child: const Text('All'))),
          for (final n in notes.take(4)) NotificationTile(n as Map),
        ],
      ]),
    );
  }
}

class NotificationTile extends StatelessWidget {
  final Map n;
  const NotificationTile(this.n, {super.key});
  @override
  Widget build(BuildContext context) {
    final kind = (n['kind'] ?? 'info') as String;
    final icon = switch (kind) {
      'usage_out' => Icons.block,
      'usage_low' => Icons.battery_alert,
      'usage_reset' => Icons.restart_alt,
      'task' => Icons.task_alt,
      'update' => Icons.system_update,
      'sync' => Icons.sync,
      _ => Icons.notifications_none,
    };
    return Card(
      child: ListTile(
        leading: Icon(icon, color: kind == 'usage_out' ? PaletteScope.of(context).bad : (kind == 'usage_low' ? PaletteScope.of(context).warn : PaletteScope.of(context).accent)),
        title: Text((n['title'] ?? '') as String),
        subtitle: Text('${n['body'] ?? ''}\n${agoText((n['createdAt'] ?? 0) as int)}'),
        isThreeLine: true,
      ),
    );
  }
}
