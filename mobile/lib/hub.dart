// Picks how the phone talks to the host PC: the live link when it answers
// (fast, streaming), otherwise the sync server (relay through phone_requests
// and the snapshots the PC publishes every minute). Mode: auto / live / server.
import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:material_ui/material_ui.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import 'live_link.dart';
import 'omnex_api.dart';
import 'voice_api.dart';
import 'updates.dart';
import 'wake.dart';
import 'phone_notify.dart';

enum LinkMode { auto, live, server }

/// 5.12: true while the app is on screen (null in tests and before the first frame).
bool appInForeground() {
  final s = WidgetsBinding.instance.lifecycleState;
  return s == null || s == AppLifecycleState.resumed;
}

class ChatUpdate {
  final String? conversationId;
  final String text;
  final bool done;
  final String? error;
  /// N206: waiting for the home AI ("2 ahead of you, about 1 min"); null once the answer starts.
  final String? wait;
  ChatUpdate(this.conversationId, this.text, {this.done = false, this.error, this.wait});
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
  final OmnexApi api;
  /// 5.12: makes the live link (replaceable in tests).
  final LiveLink Function(LiveHost host) _newLink;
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
  /// 5.12: start() runs once per sign-in, however many auth events arrive.
  bool _started = false;
  Future<void>? _refreshing;

  /// Phone voice update: a PC paired with a code (works while the sync server is down).
  PairedPc? paired;
  final PairStore? pairStore;

  Hub({OmnexApi? api, LiveLink Function(LiveHost host)? newLink, this.pairStore})
      : api = api ?? OmnexApi(),
        _newLink = newLink ?? _defaultLink;

  static Hub? _current;

  static LiveLink _defaultLink(LiveHost h) => LiveLink(h, () async {
        // The paired PC's own token when this is that PC; otherwise the Omnex sign-in.
        final p = _current?.paired;
        if (p != null && p.fingerprint == h.fingerprint) return p.token;
        return Supabase.instance.client.auth.currentSession?.accessToken;
      }, device: () async => (await SharedPreferences.getInstance()).getString('device.id'));

  /// Loads the paired PC (once at start-up). Tests pass a [PairStore] or none.
  Future<void> loadPaired() async {
    _current = this;
    final s = pairStore;
    if (s == null) return;
    paired = await s.load();
    notifyListeners();
  }

  Future<void> setPaired(PairedPc? p) async {
    _current = this;
    final s = pairStore;
    if (s != null) {
      if (p == null) {
        await s.forget();
      } else {
        await s.save(p);
      }
    }
    paired = p;
    host = null; // reconnect with the new host and token
    _live?.close();
    _live = null;
    notifyListeners();
    if (p != null) {
      if (_started) {
        await refreshLink();
      } else {
        await start();
      }
    }
  }

  String? get effectiveTheme => themeOverride ?? theme;

  bool get live => _live?.base != null;
  bool get started => _started;
  /// 5.12: labelled from the kind of address that answered, not from its digits.
  String get routeLabel => live ? 'Live · ${_live!.kind == 'tailscale' ? 'Tailscale' : 'Wi-Fi'}' : 'Through sync server';
  /// 5.12: why each address failed on the last connect (for the Connection sheet).
  Map<String, String> get linkErrors => _live?.lastErrors ?? const {};
  /// 5.12: the PC's Omnex version, when the live link told us.
  String get pcVersion => _live?.pcVersion ?? '';

  Future<void> start() async {
    if (_started) return;
    _started = true;
    final p = await SharedPreferences.getInstance();
    mode = LinkMode.values.firstWhere((m) => m.name == p.getString('link.mode'), orElse: () => LinkMode.auto);
    themeOverride = p.getString('ui.themeOverride');
    // New installs start simple; a phone that used Omnex before keeps every tab.
    advanced = p.getBool('ui.advanced') ?? p.containsKey('device.id');
    try {
      version = await Updates.currentVersion();
    } catch (_) {}
    if (!_started) return; // signed out meanwhile
    await refreshLink();
    unawaited(checkFleet());
    unawaited(PhoneNotify.start().then((_) => PhoneNotify.check(api)));
    _timer?.cancel();
    _timer = Timer.periodic(const Duration(minutes: 2), (_) {
      // 5.12: nothing to do while the app is in the background (WorkManager checks notices then).
      if (!appInForeground()) return;
      refreshLink();
      checkFleet();
      PhoneNotify.check(api);
    });
  }

  /// 5.12: on sign out: stop polling, close the live link and the background check.
  void stop() {
    _started = false;
    _timer?.cancel();
    _timer = null;
    _live?.close();
    _live = null;
    host = null;
    updateRequest = null;
    unawaited(PhoneNotify.stop());
    notifyListeners();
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

  static String _sig(LiveHost h) => '${h.fingerprint}|${h.port}|${[for (final a in h.addresses) '${a.kind}:${a.ip}'].join(',')}';

  /// Re-reads the synced theme and live host, and (re)connects when allowed.
  /// 5.12: re-checks a link that looks connected too, so a dropped link is noticed.
  Future<void> refreshLink() => _refreshing ??= _refresh().whenComplete(() => _refreshing = null);

  Future<void> _refresh() async {
    connecting = true;
    notifyListeners();
    try {
      Map<String, String?> s = const {};
      Object? syncError;
      try {
        s = await api.settings(['ui.theme', 'mobile.liveHost']);
      } catch (e) {
        syncError = e;
      }
      final synced = LiveHost.parse(s['mobile.liveHost']);
      // Phone voice update: a PC paired with a code works without the sync server.
      final h = paired?.asHost(synced: synced) ?? synced;
      if (syncError != null && h == null) throw syncError;
      if (s.containsKey('ui.theme')) theme = s['ui.theme'];
      if (mode == LinkMode.server || h == null) {
        _live?.close();
        _live = null;
        host = h;
      } else if (_live == null || host == null || _sig(h) != _sig(host!)) {
        _live?.close();
        host = h;
        _live = _newLink(h);
        await _live!.connect();
      } else {
        await _live!.check();
      }
    } catch (_) {
      // Offline: keep what we had, but still re-check a link we think is up.
      try {
        if (_live != null && mode != LinkMode.server) await _live!.check();
      } catch (_) {}
    } finally {
      connecting = false;
      notifyListeners();
    }
  }

  /// 5.12: a network failure on the live link: forget the address and look again soon.
  void _dropLive(Object e) {
    final l = _live;
    if (l == null || l.base == null || !isTransportError(e)) return;
    l.drop();
    notifyListeners();
    if (_started) unawaited(Future.delayed(const Duration(seconds: 2), refreshLink));
  }

  Future<T> _viaLive<T>(Future<T> Function(LiveLink l) f) async {
    final l = _live;
    if (l == null || l.base == null) throw LiveError('Not connected to your PC.');
    try {
      return await f(l);
    } catch (e) {
      _dropLive(e);
      rethrow;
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
        return (await _viaLive((l) => l.get('/v1/status'))) as Map<String, dynamic>;
      } catch (_) {
        if (mode == LinkMode.live) rethrow;
      }
    }
    final v = await api.settingJson('mobile.pcStatus');
    return v is Map<String, dynamic> ? v : null;
  }

  /// 5.12: the PC's task list: up to 100 over the live link, otherwise the 40 newest from the snapshot.
  Future<List<Map<String, dynamic>>> tasks({Map<String, dynamic>? status}) async {
    if (live) {
      try {
        return [for (final t in (await _viaLive((l) => l.get('/v1/tasks'))) as List) Map<String, dynamic>.from(t as Map)];
      } catch (_) {
        if (mode == LinkMode.live) rethrow;
      }
    }
    final s = status ?? await this.status();
    return [for (final t in (s?['tasks'] ?? const []) as List) Map<String, dynamic>.from(t as Map)];
  }

  /// Usage report for month / 7d / 30d / all.
  Future<Map<String, dynamic>?> stats(String range) async {
    _requireRoute();
    if (live) {
      try {
        return (await _viaLive((l) => l.get('/v1/stats?range=$range'))) as Map<String, dynamic>;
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
        return ModelGroup.parse(await _viaLive((l) => l.get('/v1/models')));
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
    _requireRoute();
    if (live) {
      try {
        return [for (final c in (await _viaLive((l) => l.get('/v1/conversations'))) as List) c as Map<String, dynamic>];
      } catch (_) {
        if (mode == LinkMode.live) rethrow;
      }
    }
    return api.conversations();
  }

  Future<List<Map<String, dynamic>>> messages(String id) async {
    _requireRoute();
    if (live) {
      try {
        return [for (final m in (await _viaLive((l) => l.get('/v1/conversations/$id/messages'))) as List) m as Map<String, dynamic>];
      } catch (_) {
        if (mode == LinkMode.live) rethrow;
      }
    }
    return api.messages(id);
  }

  /// Runs a PC control (automation, task action, server, emergency stop).
  /// 5.12: falls back to the sync server only when the live request never reached the PC,
  /// so a control can't run twice.
  /// Phone voice update: one voice turn on the PC (src-tauri/src/phone_voice.rs).
  Future<VoiceReply> voice(Map<String, dynamic> body) async {
    final v = await _viaLive((l) => l.post('/v1/voice', body, timeout: const Duration(seconds: 75)));
    return VoiceReply.parse(v);
  }

  /// Phone voice 9.5: a voice turn with the reply's voice streamed (src-tauri/src/phone_voice_stream.rs).
  Stream<SseEvent> voiceStream(Map<String, dynamic> body) async* {
    final l = _live;
    if (l == null || l.base == null) throw LiveError('Not connected to your PC.');
    try {
      yield* l.stream('/v1/voice/stream', body);
    } catch (e) {
      _dropLive(e);
      rethrow;
    }
  }

  /// Phone voice 9.5: only what was said (whisper on the PC), for commands the phone does itself.
  Future<String> voiceHear(Uint8List wav) async {
    final v = await _viaLive((l) => l.post('/v1/voice/hear', {'audio': base64Encode(wav)}, timeout: const Duration(seconds: 12)));
    return v is Map ? '${v['heard'] ?? ''}' : '';
  }

  /// Phone companion: CRT Bot's check-in (what he's doing, his mood, the last time at the desk, his alerts).
  /// Live link only; without it the screen uses the short version in the synced PC status.
  Future<Map<String, dynamic>> companion() async => Map<String, dynamic>.from((await _viaLive((l) => l.get('/v1/companion'))) as Map);

  /// Phone companion: poke, wave, hi, handoff or back (he acts it out on the PC).
  Future<dynamic> companionOp(String op) => _viaLive((l) => l.post('/v1/companion', {'op': op}, timeout: const Duration(seconds: 10)));

  /// Phone companion: a camera game on the phone, linked to the PC, plays the same move there (rps_rock, trophy…).
  Future<dynamic> companionPlay(String anim) => _viaLive((l) => l.post('/v1/companion', {'op': 'play', 'anim': anim}, timeout: const Duration(seconds: 5)));

  /// Phone as the PC's camera: whether the PC wants pictures now, and how many a second and how wide.
  Future<Map<String, dynamic>> cameraAsk() async => Map<String, dynamic>.from((await _viaLive((l) => l.get('/v1/camera'))) as Map);

  /// Phone as the PC's camera: one JPEG picture. The answer says whether to go on.
  Future<Map<String, dynamic>> cameraFrame(List<int> jpeg, String device) async => Map<String, dynamic>.from(
      (await _viaLive((l) => l.postBytes('/v1/camera/frame', jpeg, 'image/jpeg', headers: {'x-omnex-device-name': device}))) as Map);

  /// Phone voice update: home AI engines, graphics card mode and Learn (src-tauri/src/phone_extras.rs).
  Future<dynamic> pcx(Map<String, dynamic> action) => _viaLive((l) => l.post('/v1/pcx', action, timeout: const Duration(minutes: 2)));

  Future<dynamic> control(Map<String, dynamic> action) async {
    _requireRoute();
    if (live) {
      try {
        return await _viaLive((l) => l.post('/v1/control', action));
      } on LiveUnreachable {
        if (mode == LinkMode.live) rethrow;
      } on LiveError {
        rethrow;
      } catch (e) {
        if (isTransportError(e)) throw LiveError('The connection dropped. Your PC may have done it already, so check before trying again.');
        rethrow;
      }
    }
    final id = await api.relay(kind: 'control', payload: action);
    final end = DateTime.now().add(const Duration(minutes: 3));
    while (DateTime.now().isBefore(end)) {
      await Future.delayed(relayPoll);
      final r = await api.request(id);
      if (r == null) continue;
      if (r.state == 'rejected') throw LiveError(r.reason ?? 'Your PC refused that.');
      final s = r.result?['status'];
      if (s == 'done') return r.result?['value'];
      if (s == 'failed') throw LiveError(r.reason ?? 'It failed on your PC.');
    }
    throw LiveError('Sent. Your PC has not answered yet; it will run it when it next syncs.');
  }

  /// How often relayed requests are checked (shorter in tests).
  @visibleForTesting
  static Duration relayPoll = const Duration(seconds: 3);

  /// 5.10 (N151): one Code action on the PC (sessions, review, pull requests; see code.dart).
  /// Live link only: a session needs answers within seconds, which the sync relay can't give.
  Future<dynamic> code(Map<String, dynamic> action) async {
    if (!live) throw LiveError('Coding from the phone needs the live link: same Wi-Fi or Tailscale.');
    return _viaLive((l) => l.post('/v1/code', action, timeout: const Duration(minutes: 3)));
  }

  /// 5.11 (N166): one browser-task action on the PC (see browser.dart). Live link only.
  Future<dynamic> browser(Map<String, dynamic> action) async {
    if (!live) throw LiveError('Browser tasks from the phone need the live link: same Wi-Fi or Tailscale.');
    return _viaLive((l) => l.post('/v1/chrome', action, timeout: const Duration(minutes: 3)));
  }

  String? _stream;

  /// Sends a chat message; yields the reply as it grows.
  /// 5.12: when the live link can't be reached in Auto mode, the message goes through the sync server.
  Stream<ChatUpdate> chat({String? conversationId, String? projectId, required String providerId, required String model, required String text, String privacy = 'check', bool web = false, List<({String name, String data})> images = const [], Map<String, dynamic>? phone}) async* {
    _requireRoute();
    final l = _live;
    if (live && l != null) {
      String? conv = conversationId;
      String? answerId;
      final buf = StringBuffer();
      var viaRelay = false;
      Object? lost;
      try {
        await for (final e in l.chat({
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
            case 'queue':
              // N206: the home AI is answering someone else first.
              yield ChatUpdate(conv, '', wait: queueLine(d is Map<String, dynamic> ? d : null));
            case 'conversation':
              conv = d['conversationId'] as String?;
              answerId = d['messageId'] as String?;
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
      } on LiveUnreachable catch (e) {
        _dropLive(e);
        if (mode == LinkMode.live) rethrow;
        viaRelay = true; // nothing reached the PC, so sending it again can't repeat it
      } catch (e) {
        _stream = null;
        _dropLive(e);
        // N206: lost mid-answer (mobile data dropped): the PC keeps answering and saves it in the chat.
        if (!canRecover(conv, answerId, e)) rethrow;
        lost = e;
      }
      if (lost != null) {
        yield ChatUpdate(conv, buf.toString(), wait: 'Connection lost. Your PC keeps answering; fetching it from the chat…');
        final end = DateTime.now().add(const Duration(minutes: 10));
        while (DateTime.now().isBefore(end)) {
          await Future.delayed(relayPoll);
          try {
            final m = (await messages(conv!)).where((x) => x['id'] == answerId).firstOrNull;
            final status = m?['status'] as String?;
            if (m == null || status == 'streaming' || status == 'pending') continue;
            yield ChatUpdate(conv, (m['content'] ?? '') as String, done: true, error: status == 'error' ? (m['error'] as String? ?? 'The AI returned an error.') : null);
            return;
          } catch (_) {
            // Still offline: try again.
          }
        }
        yield ChatUpdate(conv, buf.toString(), done: true, error: 'No connection yet. The answer will be in this chat once your phone reconnects.');
        return;
      }
      if (!viaRelay) {
        yield ChatUpdate(conv, buf.toString(), done: true);
        return;
      }
    }
    // Relay: the PC runs the chat and the reply syncs back.
    final id = await api.relay(
        kind: 'chat', prompt: text, conversationId: conversationId, projectId: projectId, providerId: providerId, model: model, payload: {
          'privacy': privacy,
          'web': web,
          'phone': ?phone,
          // N206: per-device limits for the home AI.
          'device': ?await _deviceId(),
          // Through the sync server one photo travels in the request (keep it small).
          if (images.isNotEmpty) 'image': {'name': images.first.name, 'data': images.first.data},
        });
    yield ChatUpdate(conversationId, '');
    String? conv = conversationId, messageId;
    final end = DateTime.now().add(const Duration(minutes: 10));
    while (DateTime.now().isBefore(end)) {
      await Future.delayed(relayPoll);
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

  /// N206: this phone's id for the home AI's per-device limits; never blocks a send.
  Future<String?> _deviceId() async {
    try {
      return await api.deviceId();
    } catch (_) {
      return null;
    }
  }

  Future<void> cancelChat() async {
    final s = _stream;
    if (s != null && live) await _viaLive((l) => l.post('/v1/chat/cancel', {'streamId': s}));
  }

  /// 5.12 (tests): use this link without reading the synced host.
  @visibleForTesting
  Future<bool> useLink(LiveLink link) async {
    _live?.close();
    _live = link;
    host = link.host;
    return link.connect();
  }
}
