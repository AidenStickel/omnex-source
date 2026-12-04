// 5.6: notifications built into Omnex Mobile (no ntfy or other app), modeled
// on NestEgg: Android's own notifications (flutter_local_notifications) plus a
// background check every ~15 minutes (WorkManager; Android's minimum) and a
// check whenever the app refreshes. New notices come from the PC's synced
// status snapshot (setting mobile.pcStatus → notifications).
import 'dart:convert';
import 'dart:io';
import 'dart:ui';

import 'package:flutter_local_notifications/flutter_local_notifications.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:supabase_flutter/supabase_flutter.dart';
import 'package:workmanager/workmanager.dart';

import 'omnex_api.dart';
import 'widget_service.dart';

const _task = 'omnex.notifications';
const _seenKey = 'notify.lastSeenAt';
const _onKey = 'notify.enabled';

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

/// 5.8.4 (N128): what a notification button does (pure, for tests): ('approval', id, allow) or ('reply', text).
(String, String, bool)? parseAction(String? actionId, String? payload, String? input) {
  if (payload == null) return null;
  if (payload.startsWith('approval:') && (actionId == 'allow' || actionId == 'deny')) return ('approval', payload.substring(9), actionId == 'allow');
  if (actionId == 'reply' && input != null && input.trim().isNotEmpty) return ('reply', input.trim(), false);
  return null;
}

/// Runs a notification button: Allow / Deny go to the PC as a control, Reply as a chat message.
/// Returns text to open in the chat screen when no model has been picked yet.
Future<String?> handleAction(NotificationResponse r) async {
  final a = parseAction(r.actionId, r.payload, r.input);
  if (a == null) return null;
  final api = OmnexApi();
  if (a.$1 == 'approval') {
    await api.relay(kind: 'control', payload: {'type': 'approval', 'id': a.$2, 'allow': a.$3});
    return null;
  }
  final p = await SharedPreferences.getInstance();
  final provider = p.getString('chat.provider'), model = p.getString('chat.model');
  if (provider == null || model == null) return a.$2;
  await api.relay(kind: 'chat', prompt: a.$2, providerId: provider, model: model, payload: {'privacy': 'check'});
  return null;
}

/// Background entry point for notification buttons (the app may be closed).
@pragma('vm:entry-point')
void notificationTapBackground(NotificationResponse r) async {
  DartPluginRegistrant.ensureInitialized();
  try {
    final cfg = await ServerConfig.load();
    try {
      await Supabase.initialize(url: cfg.url, publishableKey: cfg.anonKey);
    } catch (_) {} // already initialized in this isolate
    if (Supabase.instance.client.auth.currentSession == null) return;
    await handleAction(r);
  } catch (_) {}
}

class PhoneNotify {
  static final _plugin = FlutterLocalNotificationsPlugin();
  static bool _ready = false;
  /// 5.8.4: set by the main screen; opens a chat with this text (Reply with no model chosen).
  static void Function(String text)? onOpenChat;
  /// 5.9: set by the main screen; opens a chat by id ("Continue on your phone" from the PC).
  static void Function(String id)? onOpenConversation;

  static Future<void> _init() async {
    if (_ready) return;
    await _plugin.initialize(
      settings: const InitializationSettings(android: AndroidInitializationSettings('@mipmap/ic_launcher')),
      onDidReceiveNotificationResponse: (r) async {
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
      },
      onDidReceiveBackgroundNotificationResponse: notificationTapBackground,
    );
    _ready = true;
  }

  /// 5.8.4 (N107): a notification with Allow / Deny for each new Claude Code permission prompt.
  static Future<void> approvals(dynamic pcStatus) async {
    if (!Platform.isAndroid || !await enabled()) return;
    final list = (pcStatus is Map ? pcStatus['approvals'] : null) as List? ?? const [];
    if (list.isEmpty) return;
    final p = await SharedPreferences.getInstance();
    final seen = (p.getStringList('notify.approvalsSeen') ?? const []).toSet();
    await _init();
    for (final a in list.whereType<Map>()) {
      final id = (a['id'] ?? '') as String;
      if (id.isEmpty || seen.contains(id)) continue;
      seen.add(id);
      await _plugin.show(
        id: id.hashCode & 0x7fffffff,
        title: 'Claude Code wants to use ${a['tool'] ?? 'a tool'}',
        body: '${a['summary'] ?? ''}${a['project'] != null ? ' · ${a['project']}' : ''}',
        payload: 'approval:$id',
        notificationDetails: const NotificationDetails(
          android: AndroidNotificationDetails('omnex_approvals', 'Approvals',
              channelDescription: 'Claude Code asking to run a command or edit a file on your PC',
              importance: Importance.high,
              priority: Priority.high,
              actions: [
                AndroidNotificationAction('deny', 'Deny', cancelNotification: true),
                AndroidNotificationAction('allow', 'Allow', cancelNotification: true),
              ]),
        ),
      );
    }
    final keep = seen.toList();
    await p.setStringList('notify.approvalsSeen', keep.length > 100 ? keep.sublist(keep.length - 100) : keep);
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

  /// Shows every notice the PC recorded since the last check.
  static Future<int> check(OmnexApi api) async {
    if (!await enabled()) return 0;
    final p = await SharedPreferences.getInstance();
    final since = p.getInt(_seenKey) ?? DateTime.now().millisecondsSinceEpoch;
    final status = await api.settingJson('mobile.pcStatus');
    await approvals(status);
    // 5.6: keep the home-screen widget fresh from the same snapshot.
    await WidgetService.update(status is Map ? status : null, (await api.settingJson('mobile.stats')) as Map?);
    final fresh = newNotices(status, since);
    if (fresh.isEmpty) return 0;
    await _init();
    for (final n in fresh.take(5)) {
      final kind = (n['kind'] ?? 'info') as String;
      await _plugin.show(
        id: ((n['createdAt'] ?? 0) as int) % 2147483647,
        title: (n['title'] ?? 'Omnex') as String,
        body: (n['body'] ?? '') as String,
        payload: kind == 'handoff' && (n['providerId'] ?? '') != '' ? 'conv:${n['providerId']}' : 'notice:${n['id'] ?? ''}',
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

/// WorkManager entry point (own isolate): signs in from the saved session and checks.
@pragma('vm:entry-point')
void notifyDispatcher() {
  Workmanager().executeTask((task, _) async {
    DartPluginRegistrant.ensureInitialized();
    try {
      final cfg = await ServerConfig.load();
      await Supabase.initialize(url: cfg.url, publishableKey: cfg.anonKey);
      if (Supabase.instance.client.auth.currentSession == null) return true;
      await PhoneNotify.check(OmnexApi());
    } catch (_) {
      // Offline or server down: try again next run.
    }
    return true;
  });
}

/// Used by tests: encodes a status snapshot the way the PC publishes it.
String statusWith(List<Map<String, dynamic>> notices) => jsonEncode({'notifications': notices});
