// Picks how the phone talks to the host PC: the live link when it answers
// (fast, streaming), otherwise the sync server (relay through phone_requests
// and the snapshots the PC publishes every minute). Mode: auto / live / server.
import 'dart:async';

import 'package:material_ui/material_ui.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import 'live_link.dart';
import 'omnex_api.dart';
import 'updates.dart';
import 'phone_notify.dart';

enum LinkMode { auto, live, server }

class ChatUpdate {
  final String? conversationId;
  final String text;
  final bool done;
  final String? error;
  ChatUpdate(this.conversationId, this.text, {this.done = false, this.error});
}

class ModelGroup {
  final String providerId, label, group;
  final bool available;
  final String? detail;
  final List<({String id, String label})> models;
  ModelGroup(this.providerId, this.label, this.group, this.available, this.detail, this.models);

  static List<ModelGroup> parse(dynamic v) => [
        for (final p in (v is List ? v : const []))
          if (p is Map)
            ModelGroup(
              (p['providerId'] ?? '') as String,
              (p['label'] ?? p['providerId'] ?? '') as String,
              (p['group'] ?? 'api') as String,
              p['available'] == true,
              p['detail'] as String?,
              [
                for (final m in (p['models'] as List? ?? const []))
                  if (m is Map && m['id'] is String) (id: m['id'] as String, label: (m['label'] ?? m['id']) as String)
              ],
            )
      ];
}

class Hub extends ChangeNotifier {
  final api = OmnexApi();
  LinkMode mode = LinkMode.auto;
  LiveLink? _live;
  LiveHost? host;
  bool connecting = false;
  /// Synced desktop theme (`ui.theme`).
  String? theme;
  /// 5.5: theme picked on the phone; null follows the desktop.
  String? themeOverride;
  /// 5.5: Advanced mode on this phone (adds Stats and PC tabs).
  bool advanced = false;
  /// 5.5: an update another device asked this phone to install.
  UpdateRequest? updateRequest;
  String version = '';
  Timer? _timer;

  String? get effectiveTheme => themeOverride ?? theme;

  bool get live => _live?.base != null;
  String get routeLabel => live ? 'Live · ${_live!.base!.contains('100.') ? 'Tailscale' : 'Wi-Fi'}' : 'Through sync server';

  Future<void> start() async {
    final p = await SharedPreferences.getInstance();
    mode = LinkMode.values.firstWhere((m) => m.name == p.getString('link.mode'), orElse: () => LinkMode.auto);
    themeOverride = p.getString('ui.themeOverride');
    // New installs start simple; a phone that used Omnex before keeps every tab.
    advanced = p.getBool('ui.advanced') ?? p.containsKey('device.id');
    try {
      version = await Updates.currentVersion();
    } catch (_) {}
    await refreshLink();
    unawaited(checkFleet());
    unawaited(PhoneNotify.start().then((_) => PhoneNotify.check(api)));
    _timer = Timer.periodic(const Duration(minutes: 2), (_) {
      refreshLink();
      checkFleet();
      PhoneNotify.check(api);
    });
  }

  @override
  void dispose() {
    _timer?.cancel();
    _live?.close();
    super.dispose();
  }

  Future<void> setAdvanced(bool v) async {
    advanced = v;
    (await SharedPreferences.getInstance()).setBool('ui.advanced', v);
    notifyListeners();
  }

  Future<void> setThemeOverride(String? id) async {
    themeOverride = id;
    final p = await SharedPreferences.getInstance();
    if (id == null) {
      await p.remove('ui.themeOverride');
    } else {
      await p.setString('ui.themeOverride', id);
    }
    notifyListeners();
  }

  /// Publishes this phone's version and picks up update requests for it.
  Future<void> checkFleet() async {
    try {
      await Updates.publish(api);
      final me = await api.deviceId();
      final (_, req) = await Updates.fleet(api);
      final p = await SharedPreferences.getInstance();
      final dismissed = p.getInt('fleet.dismissedAt') ?? 0;
      final mine = req != null && req.targets.contains(me) && req.at > dismissed && version.isNotEmpty && newer(req.version, version);
      updateRequest = mine ? req : null;
      notifyListeners();
    } catch (_) {}
  }

  Future<void> dismissUpdateRequest() async {
    final r = updateRequest;
    if (r != null) (await SharedPreferences.getInstance()).setInt('fleet.dismissedAt', r.at);
    updateRequest = null;
    notifyListeners();
  }

  Future<void> setMode(LinkMode m) async {
    mode = m;
    (await SharedPreferences.getInstance()).setString('link.mode', m.name);
    await refreshLink();
  }

  /// Re-reads the synced theme and live host, and (re)connects when allowed.
  Future<void> refreshLink() async {
    connecting = true;
    notifyListeners();
    try {
      final s = await api.settings(['ui.theme', 'mobile.liveHost']);
      theme = s['ui.theme'];
      final h = LiveHost.parse(s['mobile.liveHost']);
      if (mode == LinkMode.server || h == null) {
        _live?.close();
        _live = null;
        host = h;
      } else if (_live == null || h.fingerprint != host?.fingerprint || h.port != host?.port || !live) {
        _live?.close();
        host = h;
        _live = LiveLink(h, () async => Supabase.instance.client.auth.currentSession?.accessToken);
        await _live!.connect();
      }
    } catch (_) {
      // Offline: keep what we had.
    } finally {
      connecting = false;
      notifyListeners();
    }
  }

  void _requireRoute() {
    if (mode == LinkMode.live && !live) throw LiveError("Live link isn't connected. Check Tailscale or Wi-Fi, or switch to Auto.");
  }

  /// PC snapshot: automation, tasks, servers, limits, hardware, notifications.
  Future<Map<String, dynamic>?> status() async {
    _requireRoute();
    if (live) {
      try {
        return (await _live!.get('/v1/status')) as Map<String, dynamic>;
      } catch (_) {
        if (mode == LinkMode.live) rethrow;
      }
    }
    final v = await api.settingJson('mobile.pcStatus');
    return v is Map<String, dynamic> ? v : null;
  }

  /// Usage report for month / 7d / 30d / all.
  Future<Map<String, dynamic>?> stats(String range) async {
    _requireRoute();
    if (live) {
      try {
        return (await _live!.get('/v1/stats?range=$range')) as Map<String, dynamic>;
      } catch (_) {
        if (mode == LinkMode.live) rethrow;
      }
    }
    final v = await api.settingJson('mobile.stats');
    if (v is Map<String, dynamic> && v[range] is Map<String, dynamic>) {
      return {...v[range] as Map<String, dynamic>, 'snapshotAt': v['at']};
    }
    return null;
  }

  Future<List<ModelGroup>> models() async {
    _requireRoute();
    if (live) {
      try {
        return ModelGroup.parse(await _live!.get('/v1/models'));
      } catch (_) {
        if (mode == LinkMode.live) rethrow;
      }
    }
    final v = await api.settingJson('mobile.models');
    if (v is Map && v['providers'] != null) return ModelGroup.parse(v['providers']);
    // Older PCs: the models used in chats.
    final used = await api.models();
    final by = <String, List<({String id, String label})>>{};
    for (final m in used) {
      by.putIfAbsent(m.providerId, () => []).add((id: m.model, label: m.model));
    }
    return [for (final e in by.entries) ModelGroup(e.key, providerLabel(e.key), 'api', true, null, e.value)];
  }

  Future<List<Map<String, dynamic>>> conversations() async {
    if (live) {
      try {
        return [for (final c in (await _live!.get('/v1/conversations')) as List) c as Map<String, dynamic>];
      } catch (_) {}
    }
    return api.conversations();
  }

  Future<List<Map<String, dynamic>>> messages(String id) async {
    if (live) {
      try {
        return [for (final m in (await _live!.get('/v1/conversations/$id/messages')) as List) m as Map<String, dynamic>];
      } catch (_) {}
    }
    return api.messages(id);
  }

  /// Runs a PC control (automation, task action, server, emergency stop).
  Future<dynamic> control(Map<String, dynamic> action) async {
    _requireRoute();
    if (live) {
      try {
        return await _live!.post('/v1/control', action);
      } on LiveError {
        rethrow;
      } catch (_) {
        if (mode == LinkMode.live) rethrow;
      }
    }
    final id = await api.relay(kind: 'control', payload: action);
    final end = DateTime.now().add(const Duration(minutes: 3));
    while (DateTime.now().isBefore(end)) {
      await Future.delayed(const Duration(seconds: 3));
      final r = await api.request(id);
      if (r == null) continue;
      if (r.state == 'rejected') throw LiveError(r.reason ?? 'Your PC refused that.');
      final s = r.result?['status'];
      if (s == 'done') return r.result?['value'];
      if (s == 'failed') throw LiveError(r.reason ?? 'It failed on your PC.');
    }
    throw LiveError('Sent. Your PC has not answered yet; it will run it when it next syncs.');
  }

  /// 5.10 (N151): one Code action on the PC (sessions, review, pull requests; see code.dart).
  /// Live link only: a session needs answers within seconds, which the sync relay can't give.
  Future<dynamic> code(Map<String, dynamic> action) async {
    if (!live) throw LiveError('Coding from the phone needs the live link: same Wi-Fi or Tailscale.');
    return _live!.post('/v1/code', action);
  }

  /// 5.11 (N166): one browser-task action on the PC (see browser.dart). Live link only.
  Future<dynamic> browser(Map<String, dynamic> action) async {
    if (!live) throw LiveError('Browser tasks from the phone need the live link: same Wi-Fi or Tailscale.');
    return _live!.post('/v1/chrome', action);
  }

  String? _stream;

  /// Sends a chat message; yields the reply as it grows.
  Stream<ChatUpdate> chat({String? conversationId, String? projectId, required String providerId, required String model, required String text, String privacy = 'check', bool web = false, List<({String name, String data})> images = const [], Map<String, dynamic>? phone}) async* {
    _requireRoute();
    if (live) {
      String? conv = conversationId;
      final buf = StringBuffer();
      await for (final e in _live!.chat({
        'conversationId': conversationId,
        'projectId': projectId,
        'providerId': providerId,
        'model': model,
        'text': text,
        'privacy': privacy,
        'web': web,
        'images': [for (final i in images) {'name': i.name, 'data': i.data}],
        // 5.9: location and calendar, when you allowed them (phone_tools.dart).
        'phone': ?phone,
      })) {
        final d = e['data'];
        switch (e['event']) {
          case 'conversation':
            conv = d['conversationId'] as String?;
            _stream = d['streamId'] as String?;
            yield ChatUpdate(conv, '');
          case 'delta':
            buf.write(d['text'] ?? '');
            yield ChatUpdate(conv, buf.toString());
          case 'finished':
            _stream = null;
            final status = d['status'] as String?;
            yield ChatUpdate(conv, buf.toString(), done: true, error: status == 'error' ? (d['error'] as String? ?? 'The AI returned an error.') : null);
            return;
        }
      }
      yield ChatUpdate(conv, buf.toString(), done: true);
      return;
    }
    // Relay: the PC runs the chat and the reply syncs back.
    final id = await api.relay(
        kind: 'chat', prompt: text, conversationId: conversationId, projectId: projectId, providerId: providerId, model: model, payload: {
          'privacy': privacy,
          'web': web,
          'phone': ?phone,
          // Through the sync server one photo travels in the request (keep it small).
          if (images.isNotEmpty) 'image': {'name': images.first.name, 'data': images.first.data},
        });
    yield ChatUpdate(conversationId, '');
    String? conv = conversationId, messageId;
    final end = DateTime.now().add(const Duration(minutes: 10));
    while (DateTime.now().isBefore(end)) {
      await Future.delayed(const Duration(seconds: 3));
      if (messageId == null) {
        final r = await api.request(id);
        if (r == null) continue;
        if (r.state == 'rejected') {
          yield ChatUpdate(conv, '', done: true, error: r.reason ?? 'Your PC could not run this chat.');
          return;
        }
        conv = r.result?['conversationId'] as String? ?? conv;
        final m = r.result?['messageId'] as String?;
        if (m != null && m.isNotEmpty) messageId = m;
        if (messageId == null) continue;
      }
      final msgs = await api.messages(conv!);
      final m = msgs.where((x) => x['id'] == messageId).firstOrNull;
      if (m == null) continue;
      final status = m['status'] as String?;
      final done = status != null && status != 'streaming' && status != 'pending';
      yield ChatUpdate(conv, (m['content'] ?? '') as String, done: done, error: status == 'error' ? (m['error'] as String? ?? 'The AI returned an error.') : null);
      if (done) return;
    }
    yield ChatUpdate(conv, '', done: true, error: 'No reply yet. It will appear in this chat once your PC syncs.');
  }

  Future<void> cancelChat() async {
    final s = _stream;
    if (s != null && live) await _live!.post('/v1/chat/cancel', {'streamId': s});
  }
}
