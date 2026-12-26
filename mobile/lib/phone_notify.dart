// 5.6: notifications built into Omnex Mobile (no ntfy or other app), modeled
// on NestEgg: Android's own notifications (flutter_local_notifications) plus a
// background check every ~15 minutes (WorkManager; Android's minimum) and a
// check whenever the app refreshes. New notices come from the PC's synced
// status snapshot (setting mobile.pcStatus → notifications).
//
// 5.12: background isolates (WorkManager, notification buttons) hand their work
// to the app's main isolate when it is running, so only one Supabase client
// refreshes the sign-in (two clients rotating the same refresh token can sign
// the phone out).
import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:isolate';
import 'dart:ui';

import 'package:flutter_local_notifications/flutter_local_notifications.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:supabase_flutter/supabase_flutter.dart';
import 'package:workmanager/workmanager.dart';

import 'companion/bot_status.dart';
import 'companion/bot_widget.dart';
import 'omnex_api.dart';
import 'phone_push.dart';
import 'secure_session.dart';
import 'widget_service.dart';

const _task = 'omnex.notifications';
const _seenKey = 'notify.lastSeenAt';
const _onKey = 'notify.enabled';
const _mainPort = 'omnex.main';

/// 5.12: how long the PC waits for an answer to a Claude Code prompt (approvals.rs WAIT_SECS), plus a little slack.
const approvalWaitMs = 120 * 1000;

/// Notices newer than [since], oldest first (pure, for tests).
List<Map<String, dynamic>> newNotices(dynamic pcStatus, int since) {
  final list = (pcStatus is Map ? pcStatus['notifications'] : null) as List? ?? const [];
  final out = [
    for (final n in list)
      if (n is Map && ((n['createdAt'] ?? 0) as int) > since) Map<String, dynamic>.from(n)
  ];
  out.sort((a, b) => ((a['createdAt'] ?? 0) as int).compareTo((b['createdAt'] ?? 0) as int));
  return out;
}

/// 5.12: approval prompts the PC is still waiting on (pure, for tests). Older ones already timed out.
List<Map<String, dynamic>> liveApprovals(dynamic pcStatus, int now) => [
      for (final a in ((pcStatus is Map ? pcStatus['approvals'] : null) as List? ?? const []))
        if (a is Map && (a['id'] ?? '') != '' && now - ((a['at'] ?? now) as int) < approvalWaitMs) Map<String, dynamic>.from(a)
    ];

/// 5.8.4 (N128): what a notification button does (pure, for tests): ('approval', id, allow) or ('reply', text).
(String, String, bool)? parseAction(String? actionId, String? payload, String? input) {
  if (payload == null) return null;
  if (payload.startsWith('approval:') && (actionId == 'allow' || actionId == 'deny')) return ('approval', payload.substring(9), actionId == 'allow');
  if (actionId == 'reply' && input != null && input.trim().isNotEmpty) return ('reply', input.trim(), false);
  return null;
}

/// 5.12: a notice's payload carries its title and body, so a Reply has context.
String noticePayload(Map<String, dynamic> n) =>
    'notice:${jsonEncode({'id': n['id'] ?? '', 'title': n['title'] ?? '', 'body': n['body'] ?? '', if (n['kind'] == 'handoff' && (n['providerId'] ?? '') != '') 'conv': n['providerId']})}';

/// 5.12: the chat message a Reply sends, and the chat it continues (pure, for tests).
({String prompt, String? conversationId}) replyFor(String? payload, String text) {
  Map? n;
  if (payload != null && payload.startsWith('notice:{')) {
    try {
      n = jsonDecode(payload.substring(7)) as Map;
    } catch (_) {}
  }
  final title = '${n?['title'] ?? ''}'.trim(), body = '${n?['body'] ?? ''}'.trim();
  if (title.isEmpty && body.isEmpty) return (prompt: text, conversationId: null);
  return (
    prompt: 'I am replying to this notice from Omnex on my PC:\n"${[title, body].where((s) => s.isNotEmpty).join(' — ')}"\n\n$text',
    conversationId: (n?['conv'] as String?)?.isNotEmpty == true ? n!['conv'] as String : null,
  );
}

/// Runs a notification button: Deny goes to the PC as a control, Reply as a chat message.
/// 5.12: Allow is never sent from a notification; it opens the app (the phone must be
/// unlocked) and asks there. Returns text to open in the chat screen when no model has been picked yet.
Future<String?> handleAction(NotificationResponse r, {bool background = false}) async {
  final a = parseAction(r.actionId, r.payload, r.input);
  if (a == null) return null;
  final api = OmnexApi();
  if (a.$1 == 'approval') {
    if (a.$3) {
      if (!background) PhoneNotify.confirmApproval(a.$2);
      return null;
    }
    await _relayAndFollow(api, 'control', {'type': 'approval', 'id': a.$2, 'allow': false}, "Your Deny didn't reach your PC");
    return null;
  }
  final p = await SharedPreferences.getInstance();
  final provider = p.getString('chat.provider'), model = p.getString('chat.model');
  final reply = replyFor(r.payload, a.$2);
  if (provider == null || model == null) return reply.prompt;
  await _relayAndFollow(api, 'chat', {'privacy': 'check'}, "Your reply didn't reach your PC",
      prompt: reply.prompt, conversationId: reply.conversationId, providerId: provider, model: model);
  return null;
}

/// 5.12: relays a request and posts a notice when it fails or the PC refuses it (for example a prompt that already ended).
Future<void> _relayAndFollow(OmnexApi api, String kind, Map<String, dynamic> payload, String failTitle,
    {String prompt = '', String? conversationId, String? providerId, String? model}) async {
  try {
    final id = await api.relay(kind: kind, prompt: prompt, conversationId: conversationId, providerId: providerId, model: model, payload: payload);
    for (var i = 0; i < 10; i++) {
      await Future.delayed(const Duration(seconds: 3));
      final r = await api.request(id);
      if (r == null || r.state == 'new') continue;
      if (r.state == 'rejected' || r.result?['status'] == 'failed') {
        await PhoneNotify.notice(failTitle, r.reason ?? 'Your PC refused it.');
      }
      return;
    }
  } catch (e) {
    await PhoneNotify.notice(failTitle, "Couldn't reach your Omnex server. Check Tailscale and try again in the app.");
  }
}

/// 5.12: sends background work to the app's main isolate when it runs. True when the main isolate took it.
Future<bool> _handOffToMain(Map<String, dynamic> msg) async {
  final port = IsolateNameServer.lookupPortByName(_mainPort);
  if (port == null) return false;
  final reply = ReceivePort();
  try {
    port.send({...msg, 'reply': reply.sendPort});
    await reply.first.timeout(const Duration(seconds: 3));
    return true;
  } catch (_) {
    IsolateNameServer.removePortNameMapping(_mainPort); // the app's isolate is gone
    return false;
  } finally {
    reply.close();
  }
}

/// N204: hands a push wake-up to the running app. True when the app took it.
Future<bool> handWakeToMain(int? at) => _handOffToMain({'type': 'wake', 'at': at});

/// N204: signs in from the saved session where the app isn't running (a wake-up in the background).
Future<bool> backgroundClient() => _backgroundClient();

/// Signs in from the saved session in a background isolate (only when the app isn't running).
Future<bool> _backgroundClient() async {
  final cfg = await ServerConfig.load();
  try {
    await initSupabase(cfg.url, cfg.anonKey);
  } catch (_) {} // already initialized in this isolate
  return Supabase.instance.client.auth.currentSession != null;
}

/// Background entry point for notification buttons (the app may be closed).
@pragma('vm:entry-point')
void notificationTapBackground(NotificationResponse r) async {
  DartPluginRegistrant.ensureInitialized();
  try {
    final a = parseAction(r.actionId, r.payload, r.input);
    // 5.12: Allow needs the app open (and so the phone unlocked); never act on it from here.
    if (a == null || (a.$1 == 'approval' && a.$3)) return;
    if (await _handOffToMain({'type': 'action', 'actionId': r.actionId, 'payload': r.payload, 'input': r.input})) return;
    if (!await _backgroundClient()) return;
    await handleAction(r, background: true);
  } catch (_) {}
}

class PhoneNotify {
  static final _plugin = FlutterLocalNotificationsPlugin();
  static bool _ready = false;
  /// 5.8.4: set by the main screen; opens a chat with this text (Reply with no model chosen).
  static void Function(String text)? onOpenChat;
  /// 5.9: set by the main screen; opens a chat by id ("Continue on your phone" from the PC).
  static void Function(String id)? onOpenConversation;
  /// 5.12: set by the main screen; asks before allowing a Claude Code prompt.
  static void Function(String id, String detail)? onConfirmApproval;
  static String? _pendingApproval;
  static ReceivePort? _port;

  /// 5.12: the main isolate takes over background checks and buttons while the app runs.
  static void registerMain() {
    _port?.close();
    final port = ReceivePort();
    _port = port;
    IsolateNameServer.removePortNameMapping(_mainPort);
    IsolateNameServer.registerPortWithName(port.sendPort, _mainPort);
    port.listen((msg) async {
      if (msg is! Map) return;
      (msg['reply'] as SendPort?)?.send(true);
      try {
        // Refresh the sign-in here, in the one client that owns it.
        final s = Supabase.instance.client.auth.currentSession;
        if (s != null && s.isExpired) await Supabase.instance.client.auth.refreshSession();
        if (msg['type'] == 'check') {
          await check(OmnexApi());
        } else if (msg['type'] == 'wake') {
          await PhonePush.checkAfterWake(OmnexApi(), msg['at'] as int?);
        } else if (msg['type'] == 'action') {
          await handleAction(
              NotificationResponse(
                  notificationResponseType: NotificationResponseType.selectedNotificationAction,
                  actionId: msg['actionId'] as String?,
                  payload: msg['payload'] as String?,
                  input: msg['input'] as String?),
              background: true);
        }
      } catch (_) {}
    });
  }

  static void unregisterMain() {
    IsolateNameServer.removePortNameMapping(_mainPort);
    _port?.close();
    _port = null;
  }

  /// 5.12: Allow tapped on a notification: the main screen confirms it (or will, once it is up).
  static void confirmApproval(String id) {
    final cb = onConfirmApproval;
    if (cb == null) {
      _pendingApproval = id;
      return;
    }
    approvalDetail(id).then((d) => cb(id, d));
  }

  /// 5.12: the main screen calls this once it can show the confirmation.
  static void takePendingApproval() {
    final id = _pendingApproval;
    _pendingApproval = null;
    if (id != null) confirmApproval(id);
  }

  static Future<String> approvalDetail(String id) async {
    final p = await SharedPreferences.getInstance();
    try {
      return ((jsonDecode(p.getString('notify.approvalInfo') ?? '{}') as Map)[id] ?? '') as String;
    } catch (_) {
      return '';
    }
  }

  static Future<void> _init() async {
    if (_ready) return;
    await _plugin.initialize(
      settings: const InitializationSettings(android: AndroidInitializationSettings('@mipmap/ic_launcher')),
      onDidReceiveNotificationResponse: _onResponse,
      onDidReceiveBackgroundNotificationResponse: notificationTapBackground,
    );
    _ready = true;
    // 5.12: Allow opened the app from a closed state.
    try {
      final launch = await _plugin.getNotificationAppLaunchDetails();
      final r = launch?.notificationResponse;
      if (launch?.didNotificationLaunchApp == true && r != null) await _onResponse(r);
    } catch (_) {}
  }

  static Future<void> _onResponse(NotificationResponse r) async {
    try {
      // 5.9: a hand-off notice opens that chat.
      final p = r.payload ?? '';
      if (r.actionId == null && p.startsWith('conv:')) {
        onOpenConversation?.call(p.substring(5));
        return;
      }
      final open = await handleAction(r);
      if (open != null) onOpenChat?.call(open);
    } catch (_) {}
  }

  /// 5.12: a plain follow-up notice (a relayed answer failed).
  static Future<void> notice(String title, String body) async {
    if (!Platform.isAndroid) return;
    await _init();
    await _plugin.show(
      id: DateTime.now().millisecondsSinceEpoch % 2147483647,
      title: title,
      body: body,
      notificationDetails: const NotificationDetails(
          android: AndroidNotificationDetails('omnex_general', 'Omnex', channelDescription: 'Tasks finished, updates and other notices from your PC')),
    );
  }

  /// 5.8.4 (N107): a notification for each new Claude Code permission prompt.
  /// 5.12: hidden on the lock screen, Allow opens the app to confirm, and prompts that
  /// timed out on the PC or were answered elsewhere are not shown (or are removed).
  static Future<void> approvals(dynamic pcStatus) async {
    if (!Platform.isAndroid || !await enabled()) return;
    final p = await SharedPreferences.getInstance();
    final now = DateTime.now().millisecondsSinceEpoch;
    final list = liveApprovals(pcStatus, now);
    final ids = {for (final a in list) a['id'] as String};
    final shown = (p.getStringList('notify.approvalsShown') ?? const []).toSet();
    final gone = shown.difference(ids);
    if (list.isEmpty && gone.isEmpty) return;
    final seen = (p.getStringList('notify.approvalsSeen') ?? const []).toSet();
    Map info;
    try {
      info = jsonDecode(p.getString('notify.approvalInfo') ?? '{}') as Map;
    } catch (_) {
      info = {};
    }
    await _init();
    for (final id in gone) {
      await _plugin.cancel(id: id.hashCode & 0x7fffffff);
      info.remove(id);
    }
    for (final a in list) {
      final id = a['id'] as String;
      if (seen.contains(id)) continue;
      seen.add(id);
      final title = 'Claude Code wants to use ${a['tool'] ?? 'a tool'}';
      final body = '${a['summary'] ?? ''}${a['project'] != null ? ' · ${a['project']}' : ''}';
      info[id] = '$title\n$body';
      await _plugin.show(
        id: id.hashCode & 0x7fffffff,
        title: title,
        body: body,
        payload: 'approval:$id',
        notificationDetails: const NotificationDetails(
          android: AndroidNotificationDetails('omnex_approvals', 'Approvals',
              channelDescription: 'Claude Code asking to run a command or edit a file on your PC',
              importance: Importance.high,
              priority: Priority.high,
              visibility: NotificationVisibility.private,
              timeoutAfter: approvalWaitMs,
              actions: [
                AndroidNotificationAction('deny', 'Deny', cancelNotification: true),
                AndroidNotificationAction('allow', 'Allow…', cancelNotification: true, showsUserInterface: true),
              ]),
        ),
      );
    }
    final keep = seen.toList();
    await p.setStringList('notify.approvalsSeen', keep.length > 100 ? keep.sublist(keep.length - 100) : keep);
    await p.setStringList('notify.approvalsShown', ids.toList());
    info.removeWhere((k, _) => !ids.contains(k));
    await p.setString('notify.approvalInfo', jsonEncode(info));
  }

  static Future<bool> enabled() async => (await SharedPreferences.getInstance()).getBool(_onKey) ?? true;

  static Future<void> setEnabled(bool on) async {
    (await SharedPreferences.getInstance()).setBool(_onKey, on);
    if (on) await start();
  }

  /// Asks Android for permission (13+) and starts the background check. Safe to call on every launch.
  static Future<void> start() async {
    if (!Platform.isAndroid || !await enabled()) return;
    await _init();
    try {
      await _plugin.resolvePlatformSpecificImplementation<AndroidFlutterLocalNotificationsPlugin>()?.requestNotificationsPermission();
    } catch (_) {}
    final p = await SharedPreferences.getInstance();
    // First run: don't replay old notices.
    if (!p.containsKey(_seenKey)) await p.setInt(_seenKey, DateTime.now().millisecondsSinceEpoch);
    try {
      await Workmanager().initialize(notifyDispatcher);
      await Workmanager().registerPeriodicTask(_task, _task,
          frequency: const Duration(minutes: 15),
          constraints: Constraints(networkType: NetworkType.connected),
          existingWorkPolicy: ExistingPeriodicWorkPolicy.keep);
    } catch (_) {
      // Background work unavailable: the in-app checks still run.
    }
  }

  /// 5.12: signed out: stop the background check.
  static Future<void> stop() async {
    if (!Platform.isAndroid) return;
    try {
      await Workmanager().cancelByUniqueName(_task);
    } catch (_) {}
  }

  /// Shows every notice the PC recorded since the last check.
  static Future<int> check(OmnexApi api) async {
    if (!await enabled()) return 0;
    // N204: keep this phone's push address fresh for the PC.
    try {
      await PhonePush.publish(api);
    } catch (_) {}
    final p = await SharedPreferences.getInstance();
    final since = p.getInt(_seenKey) ?? DateTime.now().millisecondsSinceEpoch;
    final status = await api.settingJson('mobile.pcStatus');
    await approvals(status);
    // 5.6: keep the home-screen widget fresh from the same snapshot.
    await WidgetService.update(status is Map ? status : null, (await api.settingJson('mobile.stats')) as Map?);
    // Phone companion: CRT Bot's widget and his alerts, from the short version in the same snapshot.
    final bot = BotStatus.fromSnapshot(status is Map ? status : null);
    if (bot != null) {
      await BotWidget.update(bot);
      await BotAlerts.notify(bot);
    }
    final fresh = newNotices(status, since);
    if (fresh.isEmpty) return 0;
    await _init();
    for (final n in fresh.take(5)) {
      final kind = (n['kind'] ?? 'info') as String;
      await _plugin.show(
        id: ((n['createdAt'] ?? 0) as int) % 2147483647,
        title: (n['title'] ?? 'Omnex') as String,
        body: (n['body'] ?? '') as String,
        payload: kind == 'handoff' && (n['providerId'] ?? '') != '' ? 'conv:${n['providerId']}' : noticePayload(n),
        notificationDetails: NotificationDetails(
          android: AndroidNotificationDetails(
            kind.startsWith('usage') ? 'omnex_usage' : 'omnex_general',
            kind.startsWith('usage') ? 'Usage limits' : 'Omnex',
            channelDescription: kind.startsWith('usage') ? 'When an AI runs out of usage or comes back' : 'Tasks finished, updates and other notices from your PC',
            importance: kind == 'usage_out' ? Importance.high : Importance.defaultImportance,
            priority: kind == 'usage_out' ? Priority.high : Priority.defaultPriority,
            // 5.8.4 (N128): answer straight from the notification.
            actions: kind.startsWith('usage')
                ? null
                : const [
                    AndroidNotificationAction('reply', 'Reply', inputs: [AndroidNotificationActionInput(label: 'Message to your AI')], cancelNotification: true),
                  ],
          ),
        ),
      );
    }
    await p.setInt(_seenKey, (fresh.last['createdAt'] ?? 0) as int);
    return fresh.length;
  }
}

/// WorkManager entry point (own isolate): hands the check to the running app, or signs in from the saved session and checks.
@pragma('vm:entry-point')
void notifyDispatcher() {
  Workmanager().executeTask((task, _) async {
    DartPluginRegistrant.ensureInitialized();
    try {
      if (await _handOffToMain({'type': 'check'})) return true;
      if (!await _backgroundClient()) return true;
      await PhoneNotify.check(OmnexApi());
    } catch (_) {
      // Offline or server down: try again next run.
    }
    return true;
  });
}

/// Used by tests: encodes a status snapshot the way the PC publishes it.
String statusWith(List<Map<String, dynamic>> notices) => jsonEncode({'notifications': notices});
