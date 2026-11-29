// Picks how the phone talks to the host PC: the live link when it answers
// (fast, streaming), otherwise the sync server (relay through phone_requests
// and the snapshots the PC publishes every minute). Mode: auto / live / server.
import 'dart:async';

import 'package:material_ui/material_ui.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import 'live_link.dart';
import 'omnex_api.dart';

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
  String? theme;
  Timer? _timer;

  bool get live => _live?.base != null;
  String get routeLabel => live ? 'Live · ${_live!.base!.contains('100.') ? 'Tailscale' : 'Wi-Fi'}' : 'Through sync server';

  Future<void> start() async {
    final p = await SharedPreferences.getInstance();
    mode = LinkMode.values.firstWhere((m) => m.name == p.getString('link.mode'), orElse: () => LinkMode.auto);
    await refreshLink();
    _timer = Timer.periodic(const Duration(minutes: 2), (_) => refreshLink());
  }

  @override
  void dispose() {
    _timer?.cancel();
    _live?.close();
    super.dispose();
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

  String? _stream;

  /// Sends a chat message; yields the reply as it grows.
  Stream<ChatUpdate> chat({String? conversationId, String? projectId, required String providerId, required String model, required String text, String privacy = 'check'}) async* {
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
        kind: 'chat', prompt: text, conversationId: conversationId, projectId: projectId, providerId: providerId, model: model, payload: {'privacy': privacy});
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
