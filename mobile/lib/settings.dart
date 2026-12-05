// 5.5: phone Settings. Updates and devices, connection and server, appearance
// and mode, notifications and account.
import 'package:material_ui/material_ui.dart';
import 'package:supabase_flutter/supabase_flutter.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'hub.dart';
import 'omnex_api.dart';
import 'pc.dart';
import 'theme.dart';
import 'ui.dart';
import 'support.dart';
import 'updates.dart';
import 'phone_tools.dart';
import 'offline_ai.dart';

/// 5.6.1 PayPal link; 5.8.5 moved the support links to support.dart.
const supportUrl = paypalUrl;

class SettingsScreen extends StatefulWidget {
  const SettingsScreen({super.key});
  @override
  State<SettingsScreen> createState() => _SettingsScreenState();
}

class _SettingsScreenState extends State<SettingsScreen> {
  Release? _latest;
  String? _updateMsg, _fleetMsg, _server;
  bool _voiceAutoSend = true;
  bool _checking = false;
  double? _progress;
  List<FleetDevice> _devices = [];
  final _name = TextEditingController();

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _check();
      _loadFleet();
    });
    Updates.deviceName().then((n) => _name.text = n);
    ServerConfig.load().then((c) {
      if (mounted) setState(() => _server = c.url);
    });
    SharedPreferences.getInstance().then((p) {
      if (mounted) setState(() => _voiceAutoSend = p.getBool('voice.autoSend') ?? true);
    });
  }

  Future<void> _check() async {
    setState(() {
      _checking = true;
      _updateMsg = null;
    });
    final v = HubScope.of(context).version;
    try {
      final r = await Updates.latest();
      if (!mounted) return;
      setState(() {
        _latest = r;
        _updateMsg = r == null
            ? 'No phone app in the latest release.'
            : (newer(r.version, v) ? 'Omnex Mobile ${r.version} is available.' : "You're on the latest version ($v).");
      });
    } catch (e) {
      if (mounted) setState(() => _updateMsg = "Couldn't check GitHub: ${friendlyError(e)}");
    } finally {
      if (mounted) setState(() => _checking = false);
    }
  }

  Future<void> _install() async {
    final r = _latest;
    if (r == null) return;
    setState(() => _progress = 0);
    try {
      await Updates.install(r, (p) {
        if (mounted) setState(() => _progress = p);
      });
      if (mounted) setState(() => _updateMsg = 'Confirm the install in the Android window. Omnex restarts on the new version.');
    } catch (e) {
      if (mounted) setState(() => _updateMsg = friendlyError(e));
    } finally {
      if (mounted) setState(() => _progress = null);
    }
  }

  Future<void> _loadFleet() async {
    try {
      final (d, _) = await Updates.fleet(HubScope.of(context).api);
      if (mounted) setState(() => _devices = d);
    } catch (e) {
      if (mounted) setState(() => _fleetMsg = friendlyError(e));
    }
  }

  Future<void> _updateAll(String version, List<FleetDevice> late) async {
    try {
      await Updates.requestUpdate(HubScope.of(context).api, version, [for (final d in late) d.id]);
      if (mounted) setState(() => _fleetMsg = 'Asked ${late.length} device${late.length == 1 ? '' : 's'} to update to $version. Computers install it on their own while Omnex is open.');
    } catch (e) {
      if (mounted) setState(() => _fleetMsg = friendlyError(e));
    }
  }

  @override
  Widget build(BuildContext context) {
    final hub = HubScope.of(context);
    final p = PaletteScope.of(context);
    final v = hub.version;
    final newest = _latest != null && newer(_latest!.version, v) ? _latest!.version : v;
    final late = Updates.behind(_devices, newest == v ? v : newest);
    final lateFromHere = Updates.behind(_devices, v);
    final email = hub.api.email;
    return Scaffold(
      appBar: AppBar(title: const Text('Settings')),
      body: ListView(padding: const EdgeInsets.all(16), children: [
        // ------------------------------------------------ updates + devices
        const SectionTitle('Updates'),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(14),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('Omnex Mobile $v', style: const TextStyle(fontWeight: FontWeight.w700)),
              if (_updateMsg != null) Padding(padding: const EdgeInsets.only(top: 4), child: Muted(_updateMsg!)),
              if (_progress != null) Padding(padding: const EdgeInsets.only(top: 10), child: LinearProgressIndicator(value: _progress, color: p.accent)),
              const SizedBox(height: 10),
              Wrap(spacing: 8, runSpacing: 8, children: [
                OutlinedButton(onPressed: _checking ? null : _check, child: Text(_checking ? 'Checking…' : 'Check for updates')),
                if (_latest != null && newer(_latest!.version, v))
                  FilledButton(
                      onPressed: _progress != null ? null : _install,
                      child: Text(_progress != null ? 'Downloading ${(_progress! * 100).round()}%' : 'Update to ${_latest!.version}')),
              ]),
              const SizedBox(height: 6),
              const Muted('Downloads Omnex-Mobile.apk from the Omnex releases on GitHub; Android asks you to confirm the install. Your sign-in and settings are kept.'),
            ]),
          ),
        ),
        SectionTitle('Your devices', trailing: IconButton(onPressed: _loadFleet, icon: const Icon(Icons.refresh, size: 20))),
        Card(
          child: Column(children: [
            for (final d in _devices)
              ListTile(
                dense: true,
                leading: Icon(d.platform == 'android' ? Icons.phone_android : Icons.computer, color: newer(newest, d.version) ? p.warn : p.ok),
                title: Text('${d.name}${d.me ? ' (this phone)' : ''}'),
                subtitle: Text('${platformLabel(d.platform)} · ${d.version} · seen ${agoText(d.at)}'),
                // 5.8.4 (N50): update one computer from the phone (it installs with its own signed updater).
                trailing: !d.me && d.platform != 'android' && newer(newest, d.version)
                    ? TextButton(onPressed: () => _updateAll(newest, [d]), child: Text('Update to $newest'))
                    : null,
              ),
            if (_devices.isEmpty) const Padding(padding: EdgeInsets.all(14), child: Muted('No devices have reported a version yet.')),
            if (_fleetMsg != null) Padding(padding: const EdgeInsets.fromLTRB(14, 0, 14, 8), child: Muted(_fleetMsg!)),
            Padding(
              padding: const EdgeInsets.fromLTRB(14, 0, 14, 12),
              child: Align(
                alignment: Alignment.centerLeft,
                child: FilledButton.tonal(
                  onPressed: lateFromHere.isEmpty ? null : () => _updateAll(v, lateFromHere),
                  child: Text(lateFromHere.isEmpty ? 'Other devices are up to date' : 'Update ${lateFromHere.length} other device${lateFromHere.length == 1 ? '' : 's'} to $v'),
                ),
              ),
            ),
            if (late.isNotEmpty && newest != v)
              const Padding(padding: EdgeInsets.fromLTRB(14, 0, 14, 12), child: Muted('Update this phone first, then update the others to the same version.')),
          ]),
        ),
        Padding(
          padding: const EdgeInsets.only(top: 8),
          child: TextField(
            controller: _name,
            decoration: const InputDecoration(labelText: "This phone's name (shown on your other devices)"),
            onSubmitted: (n) async {
              await Updates.setDeviceName(n);
              await hub.checkFleet();
              _loadFleet();
            },
          ),
        ),

        // ------------------------------------------------ voice (5.8.4)
        const SectionTitle('Voice'),
        Card(
          child: SwitchListTile(
            value: _voiceAutoSend,
            onChanged: (v) async {
              (await SharedPreferences.getInstance()).setBool('voice.autoSend', v);
              setState(() => _voiceAutoSend = v);
            },
            title: const Text('Send voice messages when I let go'),
            subtitle: const Text('Hold the mic in Chat, speak, and let go: your words go straight to the AI on your PC. Off: they wait in the message box.'),
          ),
        ),

        // ------------------------------------------------ phone integrations (5.9)
        const SectionTitle('What the AI may use'),
        const Card(child: PhoneToolsSettings()),
        const SectionTitle('Phone AI'),
        const Card(child: PhoneAiSettings()),

        // ------------------------------------------------ connection + server
        const SectionTitle('Connection'),
        SegmentedButton<LinkMode>(
          segments: const [
            ButtonSegment(value: LinkMode.auto, label: Text('Auto')),
            ButtonSegment(value: LinkMode.live, label: Text('Live only')),
            ButtonSegment(value: LinkMode.server, label: Text('Sync only')),
          ],
          selected: {hub.mode},
          onSelectionChanged: (s) => hub.setMode(s.first),
        ),
        const SizedBox(height: 8),
        Card(
          child: Column(children: [
            ListTile(
              dense: true,
              leading: Icon(hub.live ? Icons.bolt : Icons.cloud_sync, color: hub.live ? p.ok : p.muted),
              title: Text(hub.live ? 'Connected live to ${hub.host?.name ?? 'your PC'}' : 'Using your sync server'),
              subtitle: Text(hub.live ? hub.routeLabel : 'Replies arrive whole, a few seconds after your PC finishes.'),
              trailing: IconButton(onPressed: hub.connecting ? null : hub.refreshLink, icon: const Icon(Icons.refresh)),
            ),
            ListTile(dense: true, leading: const Icon(Icons.dns_outlined), title: const Text('Sync server'), subtitle: Text(_server ?? '')),
            if (hub.host != null)
              ListTile(
                dense: true,
                leading: const Icon(Icons.verified_user_outlined),
                title: const Text('Live link certificate'),
                subtitle: Text('${hub.host!.fingerprint.substring(0, 23)}… · port ${hub.host!.port}'),
              ),
          ]),
        ),
        const Muted('To use a different server, sign out and open Server settings on the sign-in screen.'),

        // ------------------------------------------------ appearance + mode
        const SectionTitle('Appearance'),
        Card(
          child: Column(children: [
            SwitchListTile(
              title: const Text('Advanced mode'),
              subtitle: Text(hub.advanced ? 'All tabs: ${tabsText(true)}' : 'Simple: ${tabsText(false)}. On adds ${advancedTabs.where((t) => !simpleTabs.contains(t)).map((t) => tabLabels[t]).join(', ')}.'),
              value: hub.advanced,
              onChanged: hub.setAdvanced,
            ),
            SwitchListTile(
              title: const Text('Match my desktop theme'),
              subtitle: Text(hub.themeOverride == null ? 'Currently ${paletteFor(hub.theme).name}' : 'Off: using ${paletteFor(hub.themeOverride).name}'),
              value: hub.themeOverride == null,
              onChanged: (on) => hub.setThemeOverride(on ? null : paletteFor(hub.theme).id),
            ),
          ]),
        ),
        if (hub.themeOverride != null)
          Wrap(spacing: 8, runSpacing: 8, children: [
            for (final t in palettes.values.where((p) => keptPalettes.contains(p.id)))
              ChoiceChip(
                avatar: CircleAvatar(backgroundColor: t.accent, radius: 7),
                label: Text(t.name),
                selected: hub.themeOverride == t.id,
                onSelected: (_) => hub.setThemeOverride(t.id),
              ),
          ]),

        // ------------------------------------------------ notifications + account
        const SectionTitle('Notifications'),
        Card(
          child: ListTile(
            leading: const Icon(Icons.notifications_active_outlined),
            title: const Text('Push alerts and recent notices'),
            subtitle: const Text('Turn phone alerts on or off and see recent notices'),
            trailing: const Icon(Icons.chevron_right),
            onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const NotificationsScreen())),
          ),
        ),
        const SectionTitle('Account'),
        Card(
          child: Column(children: [
            ListTile(dense: true, leading: const Icon(Icons.person_outline), title: const Text('Signed in as'), subtitle: Text(email)),
            ListTile(
              dense: true,
              leading: Icon(Icons.logout, color: p.bad),
              title: Text('Sign out', style: TextStyle(color: p.bad)),
              onTap: () async {
                await Supabase.instance.client.auth.signOut();
                if (context.mounted) Navigator.of(context).popUntil((r) => r.isFirst);
              },
            ),
          ]),
        ),
        // 5.8.5: pay what you want (Ko-fi, PayPal, GitHub Sponsors once approved).
        const SectionTitle('Support Omnex'),
        const SupportCard(),
        const SizedBox(height: 16),
        Center(child: Muted('Omnex Mobile $v · Every AI. One destination.')),
        const SizedBox(height: 24),
      ]),
    );
  }
}
