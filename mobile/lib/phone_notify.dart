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

class PhoneNotify {
  static final _plugin = FlutterLocalNotificationsPlugin();
  static bool _ready = false;

  static Future<void> _init() async {
    if (_ready) return;
    await _plugin.initialize(settings: const InitializationSettings(android: AndroidInitializationSettings('@mipmap/ic_launcher')));
    _ready = true;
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
        notificationDetails: NotificationDetails(
          android: AndroidNotificationDetails(
            kind.startsWith('usage') ? 'omnex_usage' : 'omnex_general',
            kind.startsWith('usage') ? 'Usage limits' : 'Omnex',
            channelDescription: kind.startsWith('usage') ? 'When an AI runs out of usage or comes back' : 'Tasks finished, updates and other notices from your PC',
            importance: kind == 'usage_out' ? Importance.high : Importance.defaultImportance,
            priority: kind == 'usage_out' ? Priority.high : Priority.defaultPriority,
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
