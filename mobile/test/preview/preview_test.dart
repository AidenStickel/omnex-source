// Renders the real Omnex Mobile 2.0 screens with sample data to PNGs
// (docs/mobile-2.0/). Run: flutter test test/preview --update-goldens --run-skipped
@Tags(['preview'])
library;

import 'dart:io';

import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:omnex_mobile/chat.dart';
import 'package:omnex_mobile/hub.dart';
import 'package:omnex_mobile/live_link.dart';
import 'package:omnex_mobile/main.dart';
import 'package:omnex_mobile/omnex_api.dart';
import 'package:omnex_mobile/pc.dart';
import 'package:omnex_mobile/settings.dart';
import 'package:omnex_mobile/tutorial.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:omnex_mobile/theme.dart';
import 'package:omnex_mobile/ui.dart';

final now = DateTime.now().millisecondsSinceEpoch;
int ago(Duration d) => now - d.inMilliseconds;
int ahead(Duration d) => now + d.inMilliseconds;

Map<String, dynamic> task(String id, String title, String state, String provider, String model, {String? err, String? note, int next = 0}) => {
      'id': id,
      'title': title,
      'prompt': title,
      'state': state,
      'providerId': provider,
      'model': model,
      'lastError': err,
      'statusNote': note,
      'nextRunAt': next,
      'dryRun': false,
    };

final pcStatus = <String, dynamic>{
  'name': 'Desktop PC',
  'version': '5.6.7',
  'at': ago(const Duration(seconds: 20)),
  'automation': {
    'enabled': true,
    'dryRun': false,
    'busy': true,
    'healthy': true,
    'counts': {'queued': 3, 'ready': 1, 'running': 1, 'waiting_limit': 2, 'blocked': 1, 'completed': 41},
  },
  'tasks': [
    task('t1', 'Refactor the sync outbox tests', 'running', 'claude-cli', 'claude-opus-5-5', note: 'Sending attempt 1'),
    task('t2', "Summarize this week's research notes", 'waiting_limit', 'codex-cli', 'gpt-5.5', next: ahead(const Duration(hours: 1, minutes: 12))),
    task('t3', 'Draft release notes for 5.7', 'blocked', 'anthropic', 'claude-sonnet-5-5', note: 'Needs approval: sends a file outside the project'),
    task('t4', 'Translate the onboarding copy', 'queued', 'ollama', 'qwen3:8b'),
    task('t5', 'Fix flaky analytics chart test', 'failed', 'claude-cli', 'claude-opus-5-5', err: 'Tests still failing after 3 attempts'),
  ],
  'servers': [
    {'id': 'ollama', 'label': 'Ollama', 'running': true, 'installed': true},
    {'id': 'lmstudio', 'label': 'LM Studio', 'running': false, 'installed': true},
    {'id': 'omniroute', 'label': 'OmniRoute', 'running': true, 'installed': true},
  ],
  'limits': [
    {'providerId': 'codex-cli', 'resetAt': ahead(const Duration(hours: 1, minutes: 12)), 'exact': true, 'reason': 'usage'},
  ],
  'hardware': {'cpu': 'AMD Ryzen 5 5500', 'cores': 12, 'totalRam': 32 * 1073741824, 'availableRam': 14 * 1073741824},
  'notifications': [
    {'kind': 'task', 'title': 'Task finished', 'body': 'Write the 5.7 changelog: done with Claude (your subscription).', 'createdAt': ago(const Duration(minutes: 4))},
    {'kind': 'usage_out', 'title': 'Out of usage', 'body': 'ChatGPT (your subscription) resets at 3:40 PM.', 'createdAt': ago(const Duration(minutes: 48))},
    {'kind': 'usage_low', 'title': 'Usage running low', 'body': 'Claude (Anthropic API): about 8% of your rate limit is left.', 'createdAt': ago(const Duration(hours: 2))},
    {'kind': 'update', 'title': 'Omnex 5.6.7', 'body': 'Aurora Glass, a new logo and intro.', 'createdAt': ago(const Duration(hours: 5))},
  ],
  'link': true,
};

Map<String, dynamic> report() => {
      'requests': 1284,
      'inputTokens': 3820000,
      'outputTokens': 912000,
      'costUsd': 23.47,
      'unpriced': 0,
      'forecast': {'monthSpentUsd': 23.47, 'projectedUsd': 25.9, 'budgetUsd': 40, 'overBudget': false, 'daysElapsed': 29, 'daysInMonth': 30},
      'savings': {'localInputTokens': 1450000, 'localOutputTokens': 380000, 'savedUsd': 9.82},
      'subscriptionsMonthlyUsd': 40,
      'models': [
        {'providerId': 'claude-cli', 'model': 'claude-opus-5-5', 'requests': 512, 'inputTokens': 1900000, 'outputTokens': 420000, 'costUsd': 0},
        {'providerId': 'anthropic', 'model': 'claude-sonnet-5-5', 'requests': 230, 'inputTokens': 800000, 'outputTokens': 190000, 'costUsd': 14.2},
        {'providerId': 'ollama', 'model': 'qwen3:8b', 'requests': 402, 'inputTokens': 1100000, 'outputTokens': 300000, 'costUsd': 0},
        {'providerId': 'openai', 'model': 'gpt-5.5-mini', 'requests': 140, 'inputTokens': 20000, 'outputTokens': 2000, 'costUsd': 9.27},
      ],
      'projects': [
        {'id': 'p1', 'name': 'Omnex', 'requests': 860, 'tokens': 3100000, 'costUsd': 17.1},
        {'id': 'default', 'name': 'General', 'requests': 424, 'tokens': 1632000, 'costUsd': 6.37},
      ],
      'conversations': [
        {'id': 'c1', 'name': 'Live link design review', 'requests': 64, 'tokens': 410000, 'costUsd': 4.12},
      ],
      'daily': [
        for (var i = 0; i < 29; i++) {'day': '2026-11-${(i + 1).toString().padLeft(2, '0')}', 'requests': 20 + (i * 7) % 60, 'costUsd': 0.2 + ((i * 13) % 17) / 10}
      ],
      'heatmap': [
        for (var d = 0; d < 7; d++) [for (var h = 0; h < 24; h++) h < 8 ? 0 : ((h * 3 + d * 5) % 11) * (d < 5 ? 2 : 1)]
      ],
    };

final convs = <Map<String, dynamic>>[
  {'id': 'c1', 'title': 'Live link design review', 'providerId': 'claude-cli', 'model': 'claude-opus-5-5', 'updatedAt': ago(const Duration(minutes: 6))},
  {'id': 'c2', 'title': 'Grocery plan for the week', 'providerId': 'ollama', 'model': 'qwen3:8b', 'updatedAt': ago(const Duration(hours: 3))},
  {'id': 'c3', 'title': 'Explain Tailscale Serve vs Funnel', 'providerId': 'codex-cli', 'model': 'gpt-5.5', 'updatedAt': ago(const Duration(days: 1))},
  {'id': 'c4', 'title': 'Flutter SSE parsing', 'providerId': 'anthropic', 'model': 'claude-sonnet-5-5', 'updatedAt': ago(const Duration(days: 2))},
];

final groups = [
  ModelGroup('ollama', 'Ollama', 'local', true, null, [(id: 'qwen3:8b', label: 'qwen3:8b'), (id: 'llama3.2:3b', label: 'llama3.2:3b'), (id: 'gemma3:12b', label: 'gemma3:12b')]),
  ModelGroup('lmstudio', 'LM Studio', 'local', false, 'Server not running', []),
  ModelGroup('claude-cli', 'Claude (your subscription)', 'subscription', true, null,
      [(id: 'claude-opus-5-5', label: 'Claude Opus 5.5'), (id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5')]),
  ModelGroup('codex-cli', 'ChatGPT (your subscription)', 'subscription', true, null, [(id: 'gpt-5.5', label: 'GPT-5.5')]),
  ModelGroup('anthropic', 'Claude (Anthropic API)', 'api', true, null, [(id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5')]),
];

class FakeHub extends Hub {
  FakeHub(String t, {bool adv = true}) {
    theme = t;
    advanced = adv;
    version = '5.6.7';
    host = LiveHost('Desktop PC', 'ab:cd:ef:01:23:45:67:89:ab:cd:ef:01:23:45:67:89', 20130, now,
        [(kind: 'tailscale', ip: '100.88.1.4'), (kind: 'wifi', ip: '192.168.1.42')]);
  }
  @override
  bool get live => true;
  @override
  String get routeLabel => 'Live · Tailscale';
  @override
  Future<Map<String, dynamic>?> status() async => pcStatus;
  @override
  Future<Map<String, dynamic>?> stats(String range) async => report();
  @override
  Future<List<ModelGroup>> models() async => groups;
  @override
  Future<List<Map<String, dynamic>>> conversations() async => convs;
  @override
  Future<List<Map<String, dynamic>>> messages(String id) async => [
        {'id': 'm1', 'role': 'user', 'content': 'Can my phone stream replies from my PC without opening a port to the internet?', 'status': 'complete'},
        {
          'id': 'm2',
          'role': 'assistant',
          'status': 'complete',
          'content': 'Yes. Omnex listens only on your Tailscale and home network addresses and refuses anything else. '
              "The phone checks the PC's certificate against a fingerprint it gets through sync, so nothing can pretend to be your PC.\n\n"
              'Each request also carries your Omnex sign-in, and the PC checks it is the same account.',
        },
        {'id': 'm3', 'role': 'user', 'content': "And if I'm away from home without Tailscale?", 'status': 'complete'},
        {'id': 'm4', 'role': 'assistant', 'status': 'complete', 'content': 'Then the phone uses your sync server: the PC runs the chat and the reply syncs back a few seconds later.'},
      ];
}

class FakeApi extends OmnexApi {
  FakeApi() : super.base();
  @override
  Future<String> deviceId() async => 'phone-1';
  @override
  String get email => 'you@example.com';
  @override
  Future<Map<String, String>> settingsWithPrefix(String prefix) async => {
        'fleet.device.phone-1': '{"name":"Pixel 9","platform":"android","version":"5.6.7","at":$now}',
        'fleet.device.pc1': '{"name":"Desktop PC","platform":"windows","version":"5.6.7","at":$now}',
        'fleet.device.mac1': '{"name":"MacBook Pro","platform":"mac","version":"5.6.5","at":$now}',
      };
  @override
  Future<List<PhoneRequest>> requests() async => [
        PhoneRequest('r1', 'Weekly research digest', 'Summarize...', 'accepted', 't2', null, ago(const Duration(hours: 2))),
        PhoneRequest('r2', '', 'Check the Mac build logs', 'new', null, null, ago(const Duration(minutes: 1))),
      ];
  @override
  Future<Map<String, TaskInfo>> tasks(List<String> ids) async => {'t2': TaskInfo('t2', 'waiting_limit', null, null, ahead(const Duration(hours: 1)))};
  @override
  Future<List<Project>> projects() async => [Project('default', 'General', null), Project('p1', 'Omnex', null)];
  @override
  Future<dynamic> settingJson(String key) async =>
      key == 'mobile.ntfy' ? {'server': 'https://desktop-o4rslts.tail8b74d9.ts.net:8443', 'topic': 'omnex-3f9a2c7d1e'} : null;
}

Future<void> loadFonts() async {
  Future<ByteData> f(String n) async => ByteData.sublistView(await File('C:/flutter/bin/cache/artifacts/material_fonts/$n').readAsBytes());
  final roboto = FontLoader('Roboto');
  for (final n in ['roboto-regular.ttf', 'roboto-medium.ttf', 'roboto-bold.ttf']) {
    roboto.addFont(f(n));
  }
  await roboto.load();
  await (FontLoader('MaterialIcons')..addFont(f('materialicons-regular.otf'))).load();
}

Widget app(Hub hub, Widget home) {
  final p = paletteFor(hub.theme);
  return HubScope(
      hub: hub, child: PaletteScope(palette: p, child: MaterialApp(debugShowCheckedModeBanner: false, theme: themeFor(p), home: home)));
}

void main() {
  setUpAll(() async {
    OmnexApi.instance = FakeApi();
    SharedPreferences.setMockInitialValues({'device.name': 'Pixel 9', 'tutorial.done': true});
    await loadFonts();
    // The phone home-screen widget plugin has no test implementation.
    final m = TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
    m.setMockMethodCallHandler(const MethodChannel('home_widget'), (_) async => null);
    m.setMockStreamHandler(const EventChannel('home_widget/updates'), MockStreamHandler.inline(onListen: (_, __) {}));
  });

  Future<void> shot(WidgetTester t, String name, Widget w, {String? tab}) async {
    t.view.physicalSize = const Size(1080, 2340);
    t.view.devicePixelRatio = 2.625;
    addTearDown(t.view.reset);
    await t.pumpWidget(w);
    await t.runAsync(() async {
      for (final e in find.byType(Image).evaluate()) {
        await precacheImage((e.widget as Image).image, e);
      }
    });
    for (var i = 0; i < 6; i++) {
      await t.pump(const Duration(milliseconds: 100));
    }
    if (tab != null) {
      await t.tap(find.text(tab).last);
      for (var i = 0; i < 8; i++) {
        await t.pump(const Duration(milliseconds: 100));
      }
    }
    await expectLater(find.byType(MaterialApp), matchesGoldenFile('../../../docs/mobile-2.0/$name.png'));
  }

  testWidgets('home', (t) => shot(t, '1-home', app(FakeHub('dark'), const Shell())));
  testWidgets('chats', (t) => shot(t, '2-chats', app(FakeHub('dark'), const Shell()), tab: 'Chat'));
  testWidgets('conversation', (t) => shot(t, '3-conversation', app(FakeHub('dark'), ChatScreen(conversation: convs.first))));
  testWidgets('model picker', (t) => shot(t, '4-models', app(FakeHub('dark'), const Scaffold(body: SafeArea(child: ModelPicker())))));
  testWidgets('stats', (t) => shot(t, '5-stats', app(FakeHub('dark'), const Shell()), tab: 'Stats'));
  testWidgets('tasks', (t) => shot(t, '6-tasks', app(FakeHub('dark'), const Shell()), tab: 'Tasks'));
  testWidgets('pc', (t) => shot(t, '7-pc', app(FakeHub('dark'), const Shell()), tab: 'PC'));
  testWidgets('notifications', (t) => shot(t, '8-notifications', app(FakeHub('dark'), const NotificationsScreen())));
  testWidgets('bento theme', (t) => shot(t, '9-home-bento', app(FakeHub('bento'), const Shell())));
  testWidgets('light theme', (t) => shot(t, '10-stats-light', app(FakeHub('light'), const Shell()), tab: 'Stats'));
  testWidgets('simple mode, Mica Violet', (t) => shot(t, '11-simple-home-mica', app(FakeHub('mica', adv: false), const Shell())));
  testWidgets('settings', (t) => shot(t, '12-settings', app(FakeHub('mica'), const SettingsScreen())));
  testWidgets('tutorial', (t) => shot(t, '14-tutorial', app(FakeHub('mica', adv: false), const TutorialScreen(advanced: false))));
  testWidgets('sand & ink', (t) => shot(t, '13-tasks-sand', app(FakeHub('sand', adv: false), const Shell()), tab: 'Tasks'));
}
