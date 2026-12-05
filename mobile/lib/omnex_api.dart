// Data access for Omnex Mobile. Everything goes through the owner's own
// sync server (self-hosted Supabase) with the signed-in account, so row-level
// security limits the phone to that account's rows.
//
// The phone only ever WRITES rows to the `phone_requests` table. The desktop
// computer marked as the phone's host turns each request into a normal
// automation task (src-tauri/src/mobile.rs), then the task, its attempts and
// the answer sync back here.
import 'dart:convert';

import 'package:shared_preferences/shared_preferences.dart';
import 'package:supabase_flutter/supabase_flutter.dart';
import 'package:uuid/uuid.dart';

/// Same built-in server as the desktop app (cloud.rs). The anon key is public
/// by design; row-level security protects the data.
const builtInUrl = 'https://desktop-o4rslts.tail8b74d9.ts.net';
const builtInAnon =
    'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoiYW5vbiIsImlzcyI6InN1cGFiYXNlIiwiaWF0IjoxNzk1ODQxNDg5LCJleHAiOjE5NTM1MjE0ODl9.EkaTBDrD9rfiNiRYzy-AujStk7ugDVIoKxwmaurDPlI';

class ServerConfig {
  final String url;
  final String anonKey;
  const ServerConfig(this.url, this.anonKey);

  static Future<ServerConfig> load() async {
    final p = await SharedPreferences.getInstance();
    return ServerConfig(p.getString('server.url') ?? builtInUrl, p.getString('server.anon') ?? builtInAnon);
  }

  Future<void> save() async {
    final p = await SharedPreferences.getInstance();
    await p.setString('server.url', url);
    await p.setString('server.anon', anonKey);
  }

  static String? validate(String url) {
    final u = Uri.tryParse(url.trim());
    if (u == null || !u.hasAuthority) return 'Enter a server address like https://your-pc.ts.net';
    if (u.scheme != 'https') return 'The server address must start with https://';
    return null;
  }
}

class Project {
  final String id, name;
  final String? defaultModel;
  Project(this.id, this.name, this.defaultModel);
}

class ModelChoice {
  final String providerId, model;
  ModelChoice(this.providerId, this.model);
  String get label => '${providerLabel(providerId)} · $model';
  @override
  bool operator ==(Object other) => other is ModelChoice && other.providerId == providerId && other.model == model;
  @override
  int get hashCode => Object.hash(providerId, model);
}

class PhoneRequest {
  final String id, title, prompt, state, kind;
  final String? taskId, reason;
  final int createdAt;
  final Map<String, dynamic>? result;
  PhoneRequest(this.id, this.title, this.prompt, this.state, this.taskId, this.reason, this.createdAt, {this.kind = 'task', this.result});
}

class TaskInfo {
  final String id, state;
  final String? lastError, statusNote;
  final int nextRunAt;
  TaskInfo(this.id, this.state, this.lastError, this.statusNote, this.nextRunAt);
}

class Limit {
  final String providerId, reason;
  final int resetAt;
  final bool exact;
  Limit(this.providerId, this.resetAt, this.exact, this.reason);
}

String providerLabel(String id) => const {
      'anthropic': 'Claude (Anthropic API)',
      'openai': 'ChatGPT (OpenAI API)',
      'claude-cli': 'Claude (your subscription)',
      'codex-cli': 'ChatGPT (your subscription)',
      'gemini': 'Gemini',
      'mistral': 'Mistral',
      'deepseek': 'DeepSeek',
      'gemini-cli': 'Gemini (your Google account)',
      'phone': 'Phone AI (offline)',
      'groq': 'Groq',
      'xai': 'Grok (xAI API)',
      'llamacpp': 'llama.cpp server',
      'jan': 'Jan',
      'gpt4all': 'GPT4All',
      'local-openai': 'Other local server',
      'openrouter': 'OpenRouter',
      'ollama': 'Ollama',
      'lmstudio': 'LM Studio',
      'omniroute': 'OmniRoute (AI gateway)',
      'mock': 'Mock AI (offline test)',
    }[id] ??
    id;

/// What a task's state means, in plain words.
String stateLabel(String s) => const {
      'new': 'Sent to your computer',
      'accepted': 'Queued on your computer',
      'rejected': 'Not queued',
      'queued': 'Queued',
      'ready': 'Ready to run',
      'submitting': 'Sending',
      'running': 'Running',
      'completed': 'Done',
      'waiting_limit': 'Waiting for usage to reset',
      'paused': 'Paused',
      'blocked': 'Blocked',
      'failed': 'Failed',
      'cancelled': 'Cancelled',
      'unknown_submission': 'Needs a check on your computer',
    }[s] ??
    s;

/// 5.12: true when a synced phone request came from [device]. Requests from before 5.12
/// carry no device and are shown (pure, for tests).
bool requestFromDevice(Map data, String device) {
  final raw = data['payload'];
  if (raw is! String || raw.isEmpty) return true;
  try {
    final from = (jsonDecode(raw) as Map)['device'];
    return from == null || from == device;
  } catch (_) {
    return true;
  }
}

class OmnexApi {
  /// Replaceable for previews and tests.
  static OmnexApi instance = OmnexApi.base();
  factory OmnexApi() => instance;
  OmnexApi.base();

  SupabaseClient get _c => Supabase.instance.client;

  /// The signed-in account's email.
  String get email => _c.auth.currentUser?.email ?? '';

  Future<String> deviceId() async {
    final p = await SharedPreferences.getInstance();
    var id = p.getString('device.id');
    if (id == null) {
      id = 'phone-${const Uuid().v4()}';
      await p.setString('device.id', id);
    }
    return id;
  }

  Future<List<Map<String, dynamic>>> _rows(String tbl, {List<String>? keys}) async {
    var q = _c.from('omnex_rows').select('key,data,ts').eq('tbl', tbl).eq('deleted', false);
    if (keys != null) {
      if (keys.isEmpty) return [];
      q = q.inFilter('key', keys);
    }
    final rows = await q;
    return rows.where((r) => r['data'] is Map).toList();
  }

  Future<List<Project>> projects() async {
    final rows = await _rows('projects');
    final list = rows.map((r) => Project(r['key'] as String, (r['data']['name'] ?? 'Project') as String, r['data']['default_model'] as String?)).toList();
    list.sort((a, b) => a.id == 'default' ? -1 : b.id == 'default' ? 1 : a.name.compareTo(b.name));
    return list;
  }

  /// Models you have used in chats on your computers, most recent first.
  Future<List<ModelChoice>> models() async {
    final rows = await _c
        .from('omnex_rows')
        .select('provider:data->>provider_id,model:data->>model,ts')
        .eq('tbl', 'conversations')
        .eq('deleted', false)
        .order('ts', ascending: false)
        .limit(200);
    final seen = <ModelChoice>[];
    for (final r in rows) {
      final p = r['provider'] as String?, m = r['model'] as String?;
      if (p == null || m == null || p.isEmpty || m.isEmpty) continue;
      final c = ModelChoice(p, m);
      if (!seen.contains(c)) seen.add(c);
    }
    return seen;
  }

  static PhoneRequest _request(Map<String, dynamic> r) {
    final d = r['data'] as Map<String, dynamic>;
    Map<String, dynamic>? result;
    final raw = d['result'];
    if (raw is String && raw.isNotEmpty) {
      try {
        result = jsonDecode(raw) as Map<String, dynamic>;
      } catch (_) {}
    } else if (raw is Map<String, dynamic>) {
      result = raw;
    }
    return PhoneRequest(r['key'] as String, (d['title'] ?? '') as String, (d['prompt'] ?? '') as String, (d['state'] ?? 'new') as String,
        d['task_id'] as String?, d['reason'] as String?, (d['created_at'] ?? 0) as int,
        kind: (d['kind'] ?? 'task') as String, result: result);
  }

  /// Task requests queued from this phone (chats and controls are shown elsewhere).
  /// 5.12: only this phone's (other phones' requests on the same account stay out).
  Future<List<PhoneRequest>> requests() async {
    final me = await deviceId();
    final rows = await _rows('phone_requests');
    final list = rows.where((r) => requestFromDevice(r['data'] as Map, me)).map(_request).where((r) => r.kind == 'task').toList();
    list.sort((a, b) => b.createdAt.compareTo(a.createdAt));
    return list;
  }

  Future<PhoneRequest?> request(String id) async {
    final rows = await _rows('phone_requests', keys: [id]);
    return rows.isEmpty ? null : _request(rows.first);
  }

  /// A synced desktop setting (the host PC publishes mobile.* snapshots).
  Future<String?> setting(String key) async {
    final rows = await _rows('settings', keys: [key]);
    return rows.isEmpty ? null : rows.first['data']['value']?.toString();
  }

  Future<Map<String, String>> settings(List<String> keys) async {
    final rows = await _rows('settings', keys: keys);
    return {for (final r in rows) r['key'] as String: (r['data']['value'] ?? '').toString()};
  }

  Future<dynamic> settingJson(String key) async {
    final v = await setting(key);
    if (v == null || v.isEmpty) return null;
    try {
      return jsonDecode(v);
    } catch (_) {
      return null;
    }
  }

  /// Conversations synced from your computers, newest first (camelCase like the live link).
  Future<List<Map<String, dynamic>>> conversations() async {
    final rows = await _c
        .from('omnex_rows')
        .select('key,data')
        .eq('tbl', 'conversations')
        .eq('deleted', false)
        .order('ts', ascending: false)
        .limit(80);
    final list = [
      for (final r in rows)
        if (r['data'] is Map)
          {
            'id': r['key'],
            'title': r['data']['title'] ?? 'Chat',
            'providerId': r['data']['provider_id'] ?? '',
            'model': r['data']['model'] ?? '',
            'projectId': r['data']['project_id'],
            'updatedAt': r['data']['updated_at'] ?? 0,
            // 5.12: so archived chats stay hidden and folders and tags are searchable in Sync mode too.
            'archived': r['data']['archived'] ?? 0,
            'folder': r['data']['folder'] ?? '',
            'tags': r['data']['tags'] ?? '',
          }
    ];
    list.sort((a, b) => ((b['updatedAt'] ?? 0) as int).compareTo((a['updatedAt'] ?? 0) as int));
    return list;
  }

  Future<List<Map<String, dynamic>>> messages(String conversationId) async {
    final rows = await _c
        .from('omnex_rows')
        .select('key,data')
        .eq('tbl', 'messages')
        .eq('deleted', false)
        .eq('data->>conversation_id', conversationId);
    final list = [
      for (final r in rows)
        if (r['data'] is Map)
          {
            'id': r['key'],
            'role': r['data']['role'] ?? 'assistant',
            'content': r['data']['content'] ?? '',
            'status': r['data']['status'] ?? 'complete',
            'error': r['data']['error'],
            'model': r['data']['model'],
            'createdAt': r['data']['created_at'] ?? 0,
          }
    ];
    list.sort((a, b) => ((a['createdAt'] ?? 0) as int).compareTo((b['createdAt'] ?? 0) as int));
    return list;
  }

  Future<Map<String, TaskInfo>> tasks(List<String> ids) async {
    final rows = await _rows('tasks', keys: ids);
    return {
      for (final r in rows)
        r['key'] as String: TaskInfo(r['key'] as String, (r['data']['state'] ?? '') as String, r['data']['last_error'] as String?,
            r['data']['status_note'] as String?, (r['data']['next_run_at'] ?? 0) as int)
    };
  }

  /// The newest answer for a task: its latest attempt's message.
  Future<String?> answer(String taskId) async {
    final attempts = await _c
        .from('omnex_rows')
        .select('data')
        .eq('tbl', 'task_attempts')
        .eq('deleted', false)
        .eq('data->>task_id', taskId);
    final withMsg = attempts.map((r) => r['data'] as Map<String, dynamic>).where((d) => d['message_id'] != null).toList()
      ..sort((a, b) => ((b['attempt_no'] ?? 0) as int).compareTo((a['attempt_no'] ?? 0) as int));
    if (withMsg.isEmpty) return null;
    final msgs = await _rows('messages', keys: [withMsg.first['message_id'] as String]);
    return msgs.isEmpty ? null : msgs.first['data']['content'] as String?;
  }

  Future<List<Limit>> limits() async {
    final rows = await _rows('provider_limits');
    return rows
        .map((r) => Limit(r['key'] as String, (r['data']['reset_at'] ?? 0) as int, (r['data']['exact'] ?? 0) == 1, (r['data']['reason'] ?? '') as String))
        .toList();
  }

  /// Synced settings whose key starts with [prefix].
  Future<Map<String, String>> settingsWithPrefix(String prefix) async {
    final rows = await _c.from('omnex_rows').select('key,data').eq('tbl', 'settings').eq('deleted', false).like('key', '$prefix%');
    return {
      for (final r in rows)
        if (r['data'] is Map) r['key'] as String: (r['data']['value'] ?? '').toString()
    };
  }

  /// Writes a synced setting (5.5: `fleet.device.<id>`, `fleet.updateRequest`).
  Future<void> pushSetting(String key, String value) async {
    // 5.8.5: also the support flags ("I supported", "Don't remind me"), shared with your computers.
    if (!key.startsWith('fleet.') && key != 'support.supported' && key != 'support.nudgeOff') throw ArgumentError('The phone only writes fleet and support settings.');
    final now = DateTime.now().millisecondsSinceEpoch;
    await _c.rpc('omnex_push', params: {
      'rows': [
        {
          'tbl': 'settings',
          'key': key,
          'data': {'key': key, 'value': value, 'updated_at': now},
          'deleted': false,
          'ts': now,
          'device': await deviceId()
        }
      ]
    });
  }

  /// Relays a chat or PC control through the sync server (no live link).
  Future<String> relay({required String kind, String prompt = '', String? conversationId, String? projectId, String? providerId, String? model, Map<String, dynamic>? payload}) async {
    if (kind != 'chat' && kind != 'control') throw ArgumentError('Unknown request.');
    final id = const Uuid().v4();
    final now = DateTime.now().millisecondsSinceEpoch;
    await _push(id, {
      'title': '',
      'prompt': prompt,
      'project_id': projectId,
      'conversation_id': conversationId,
      'provider_id': providerId,
      'model': model,
      'state': 'new',
      'task_id': null,
      'reason': null,
      'handled_by': null,
      'kind': kind,
      'payload': payload == null ? null : jsonEncode(payload),
      'result': null,
      'created_at': now,
      'updated_at': now,
    });
    return id;
  }

  Future<void> _push(String key, Map<String, dynamic>? data, {bool deleted = false}) async {
    await _c.rpc('omnex_push', params: {
      'rows': [
        {'tbl': 'phone_requests', 'key': key, 'data': data, 'deleted': deleted, 'ts': DateTime.now().millisecondsSinceEpoch, 'device': await deviceId()}
      ]
    });
  }

  /// Queues a prompt. The host computer validates it and creates the task.
  Future<String> queue({required String prompt, String title = '', String? projectId, ModelChoice? model}) async {
    final p = prompt.trim();
    if (p.isEmpty) throw ArgumentError('Type a prompt first.');
    if (p.length > 100000) throw ArgumentError('Keep the prompt under 100,000 characters.');
    final id = const Uuid().v4();
    final now = DateTime.now().millisecondsSinceEpoch;
    await _push(id, {
      'title': title.trim(),
      'prompt': p,
      'project_id': projectId,
      'conversation_id': null,
      'provider_id': model?.providerId,
      'model': model?.model,
      'state': 'new',
      'task_id': null,
      'reason': null,
      'handled_by': null,
      'kind': 'task',
      // 5.12: which phone asked, so "From this phone" lists only its own requests.
      'payload': jsonEncode({'device': await deviceId()}),
      'result': null,
      'created_at': now,
      'updated_at': now,
    });
    return id;
  }

  /// Withdraws a request your computer has not picked up yet.
  Future<void> withdraw(String id) => _push(id, null, deleted: true);
}
