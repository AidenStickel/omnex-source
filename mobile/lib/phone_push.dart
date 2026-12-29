// N204: instant alerts through UnifiedPush (for example the ntfy app pointed at the owner's own ntfy
// server, selfhost/ntfy-setup.ps1). The phone syncs its push address as `fleet.push.<phone id>`; the
// PC sends a wake-up with no content (push.rs). On a wake-up the phone reads the synced snapshot with
// its own sign-in and shows approvals and notices as before (phone_notify.dart). The 15-minute
// background check stays as the fallback when no push app is installed.
import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:material_ui/material_ui.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:unifiedpush/unifiedpush.dart';

import 'omnex_api.dart';
import 'phone_notify.dart';
import 'ui.dart';

const _endpointKey = 'push.endpoint';
const _publishedSigKey = 'push.publishedSig';
const _publishedAtKey = 'push.publishedAt';

/// Waits between snapshot reads after a wake-up (ms from the wake-up). All within 30 seconds.
const wakeRetryMs = [0, 2000, 4000, 7000, 11000, 16000, 22000, 28000];

/// The synced setting that holds this phone's push address.
String pushKey(String deviceId) => 'fleet.push.$deviceId';

/// The record the PC reads (pure, for tests).
String pushRecord(String endpoint, int now) => jsonEncode({'endpoint': endpoint, 'at': now});

/// The snapshot time a wake-up asks for. Null when the message can't be read (still a wake-up).
int? wakeAt(Uint8List content) {
  try {
    final v = jsonDecode(utf8.decode(content));
    if (v is Map && v['omnex'] == 'wake' && v['at'] is int) return v['at'] as int;
  } catch (_) {}
  return null;
}

/// Whether the synced snapshot is at least as new as the wake-up (pure, for tests).
bool snapshotCaughtUp(dynamic status, int? at) => at == null || (status is Map && status['at'] is int && (status['at'] as int) >= at);

/// Whether to publish the push address again: new, changed, or a week old (pure, for tests).
bool pushPublishDue(String? endpoint, String? publishedSig, int publishedAt, int now) =>
    endpoint != null && endpoint.isNotEmpty && (publishedSig != endpoint || now - publishedAt > 7 * 24 * 3600 * 1000);

/// Reads the snapshot until it has caught up with the wake-up, for up to 30 seconds. A PC or server
/// that is offline is retried, then given up quietly (the background check tries again later).
Future<bool> waitForSnapshot(Future<dynamic> Function() fetch, int? at, {Future<void> Function(Duration)? sleep}) async {
  final wait = sleep ?? Future.delayed;
  var last = 0;
  for (final ms in wakeRetryMs) {
    if (ms > last) await wait(Duration(milliseconds: ms - last));
    last = ms;
    try {
      if (snapshotCaughtUp(await fetch(), at)) return true;
    } catch (_) {}
  }
  return false;
}

class PhonePush {
  static bool _ready = false;

  /// A start by a newer push receiver that only needs the receiver (UnifiedPush 6 passes this flag).
  static bool isBackgroundStart(List<String> args) => args.contains('--unifiedpush-bg');

  /// Registers the receivers (every start, also in the background). Registers again with the saved push app.
  static Future<void> init() async {
    if (!Platform.isAndroid || _ready) return;
    _ready = true;
    try {
      await UnifiedPush.initialize(
        onNewEndpoint: (url, _) => _saveEndpoint(url),
        onUnregistered: (_) => _saveEndpoint(''),
        onMessage: (m, _) => _onWake(wakeAt(m)),
      );
      // Registering again at every start keeps the address valid (UnifiedPush asks for this).
      if (await UnifiedPush.getDistributor() != null) await UnifiedPush.registerApp();
    } catch (_) {
      // No push support: the background check still runs.
    }
  }

  /// 'on' (a push app is in use), 'none' (no push app installed) or 'off'.
  static Future<String> status() async {
    if (!Platform.isAndroid) return 'none';
    try {
      if (await UnifiedPush.getDistributor() != null) return 'on';
      return (await UnifiedPush.getDistributors()).isEmpty ? 'none' : 'off';
    } catch (_) {
      return 'none';
    }
  }

  static Future<List<String>> pushApps() async {
    try {
      return await UnifiedPush.getDistributors();
    } catch (_) {
      return const [];
    }
  }

  /// Turns instant alerts on with the push app picked (the address arrives in onNewEndpoint).
  static Future<void> enable(String distributor) async {
    await UnifiedPush.saveDistributor(distributor);
    await UnifiedPush.registerApp();
  }

  static Future<void> disable() async {
    try {
      await UnifiedPush.unregister();
    } catch (_) {}
    await _saveEndpoint('');
  }

  static Future<void> _saveEndpoint(String url) async {
    final p = await SharedPreferences.getInstance();
    await p.setString(_endpointKey, url);
    try {
      await publish(OmnexApi(), force: true);
    } catch (_) {
      // Not signed in here or offline: published on the next check.
    }
  }

  /// Syncs the push address for the PC when it is new, changed or a week old.
  static Future<void> publish(OmnexApi api, {bool force = false}) async {
    final p = await SharedPreferences.getInstance();
    final url = p.getString(_endpointKey);
    if (url == null) return;
    final now = DateTime.now().millisecondsSinceEpoch;
    if (!force && !pushPublishDue(url, p.getString(_publishedSigKey), p.getInt(_publishedAtKey) ?? 0, now)) return;
    await api.pushSetting(pushKey(await api.deviceId()), url.isEmpty ? '' : pushRecord(url, now));
    await p.setString(_publishedSigKey, url);
    await p.setInt(_publishedAtKey, now);
  }

  /// A wake-up: the running app takes it, or a background client signs in from the saved session.
  static Future<void> _onWake(int? at) async {
    try {
      if (await handWakeToMain(at)) return;
      if (!await backgroundClient()) return;
      await checkAfterWake(OmnexApi(), at);
    } catch (_) {}
  }

  /// Waits for the snapshot the PC published with the wake-up, then shows what is new.
  static Future<void> checkAfterWake(OmnexApi api, int? at) async {
    await waitForSnapshot(() => api.settingJson('mobile.pcStatus'), at);
    await PhoneNotify.check(api);
  }
}

/// The Instant alerts card on the Notifications screen.
class InstantAlertsCard extends StatefulWidget {
  const InstantAlertsCard({super.key});
  @override
  State<InstantAlertsCard> createState() => _InstantAlertsCardState();
}

class _InstantAlertsCardState extends State<InstantAlertsCard> {
  String _status = '';

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final s = await PhonePush.status();
    if (mounted) setState(() => _status = s);
  }

  Future<void> _toggle(bool on) async {
    try {
      if (!on) {
        await PhonePush.disable();
      } else {
        final apps = await PhonePush.pushApps();
        if (apps.isEmpty || !mounted) return;
        final pick = apps.length == 1
            ? apps.first
            : await showDialog<String>(
                context: context,
                builder: (c) => SimpleDialog(title: const Text('Push app'), children: [
                  for (final a in apps) SimpleDialogOption(onPressed: () => Navigator.pop(c, a), child: Text(a)),
                ]),
              );
        if (pick == null) return;
        await PhonePush.enable(pick);
      }
    } catch (e) {
      if (mounted) toast(context, friendlyError(e));
    }
    await _load();
  }

  @override
  Widget build(BuildContext context) {
    if (_status.isEmpty) return const SizedBox.shrink();
    return Card(
      child: SwitchListTile(
        title: const Text('Instant alerts'),
        subtitle: Text(_status == 'none'
            ? 'Install a UnifiedPush app, such as ntfy, and point it at your own ntfy server. Approvals then arrive within seconds, even while the phone sleeps. The push carries no content.'
            : 'Approvals and notices arrive within seconds through your push app. The push only wakes Omnex; the details come from your own server.'),
        value: _status == 'on',
        onChanged: _status == 'none' ? null : _toggle,
      ),
    );
  }
}
