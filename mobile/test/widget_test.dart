import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:omnex_mobile/hub.dart';
import 'package:omnex_mobile/live_link.dart';
import 'package:omnex_mobile/omnex_api.dart';
import 'package:omnex_mobile/tasks.dart';
import 'package:omnex_mobile/theme.dart';
import 'package:omnex_mobile/ui.dart';

void main() {
  test('server address must be https', () {
    expect(ServerConfig.validate('https://desktop-o4rslts.tail8b74d9.ts.net'), isNull);
    expect(ServerConfig.validate('http://example.com'), isNotNull);
    expect(ServerConfig.validate('not a url'), isNotNull);
  });

  test('provider labels match the desktop app', () {
    expect(providerLabel('claude-cli'), 'Claude (your subscription)');
    expect(providerLabel('codex-cli'), 'ChatGPT (your subscription)');
    expect(providerLabel('something-new'), 'something-new');
  });

  test('task states read as plain words', () {
    expect(stateLabel('waiting_limit'), 'Waiting for usage to reset');
    expect(stateLabel('new'), 'Sent to your computer');
    expect(stateLabel('completed'), 'Done');
  });

  test('countdown and age text', () {
    final now = DateTime.now().millisecondsSinceEpoch;
    expect(untilText(now - 1000), 'any moment now');
    expect(untilText(now + const Duration(hours: 2, minutes: 5).inMilliseconds), startsWith('in 2h'));
    expect(untilText(now + const Duration(minutes: 9).inMilliseconds), anyOf('in 9m', 'in 10m'));
    expect(agoText(now - 5000), 'just now');
    expect(agoText(now - const Duration(hours: 3).inMilliseconds), '3h ago');
    expect(agoText(0), 'never');
  });

  test('money and compact numbers', () {
    expect(money(0), r'$0');
    expect(money(0.004), r'<$0.01');
    expect(money(12.345), r'$12.35');
    expect(compact(1530), '1.5K');
    expect(compact(2500000), '2.5M');
  });

  test('model choices compare by value', () {
    expect(ModelChoice('mock', 'a'), ModelChoice('mock', 'a'));
    expect(ModelChoice('mock', 'a').label, 'Mock AI (offline test) · a');
  });

  test('fingerprints match the PC format (sha256 hex pairs)', () {
    // sha256("") = e3b0c442...
    final fp = fingerprintOf([]);
    expect(fp.split(':').length, 32);
    expect(fp.startsWith('e3:b0:c4:42'), isTrue);
  });

  test('live host parses and puts Tailscale first', () {
    final h = LiveHost.parse('{"name":"DESKTOP","port":20130,"fingerprint":"aa:bb","updatedAt":5,'
        '"addresses":[{"kind":"wifi","ip":"192.168.1.20"},{"kind":"tailscale","ip":"100.101.1.2"}]}')!;
    expect(h.port, 20130);
    expect(h.addresses.first.kind, 'tailscale');
    expect(LiveHost.parse(null), isNull);
    expect(LiveHost.parse('{"port":1}'), isNull);
    expect(LiveHost.parse('not json'), isNull);
  });

  test('server-sent events are split like axum sends them', () async {
    final lines = Stream.fromIterable([
      'event: conversation',
      'data: {"conversationId":"c1"}',
      '',
      ':',
      '',
      'data: {"event":"delta","data":{"text":"Hi"}}',
      '',
      'data: {"event":"finished","data":{"status":"complete"}}',
      '',
    ]);
    final events = await parseSse(lines).toList();
    expect(events.length, 3);
    expect(events[0].event, 'conversation');
    expect(events[1].data, contains('delta'));
  });

  test('model catalog groups parse', () {
    final g = ModelGroup.parse([
      {'providerId': 'ollama', 'label': 'Ollama', 'group': 'local', 'available': true, 'models': [{'id': 'llama3.2', 'label': 'llama3.2'}]},
      {'providerId': 'anthropic', 'label': 'Claude', 'group': 'api', 'available': false, 'detail': 'No key', 'models': []},
      'junk',
    ]);
    expect(g.length, 2);
    expect(g.first.models.single.id, 'llama3.2');
    expect(g.last.available, isFalse);
  });

  test('task actions follow the PC rules', () {
    // 5.12: checked against the PC's own list (src-tauri/src/mobile.rs TASK_ACTIONS), not against itself.
    final rust = File('../src-tauri/src/mobile.rs').readAsStringSync();
    final pcActions = RegExp(r'"(\w+)"').allMatches(RegExp(r'const TASK_ACTIONS[^;]*;').firstMatch(rust)!.group(0)!).map((m) => m.group(1)).toSet();
    for (final s in ['blocked', 'paused', 'queued', 'ready', 'waiting_limit', 'failed', 'unknown_submission', 'cancelled', 'completed', 'running']) {
      for (final x in actionsFor(s)) {
        expect(pcActions, contains(x.$1), reason: 'the PC accepts "${x.$1}"');
      }
    }
    List<String> a(String s) => [for (final x in actionsFor(s)) x.$1];
    expect(a('blocked'), containsAll(['approve', 'pause', 'resume', 'cancel']));
    expect(a('failed'), containsAll(['retry', 'cancel']));
    expect(a('completed'), ['retry']);
    expect(a('running'), isEmpty);
  });

  test('theme follows the desktop setting', () {
    expect(paletteFor('bento').id, 'carbon'); // 5.9: only Carbon Pro and Light remain
    expect(paletteFor('"light"').id, 'light');
    expect(paletteFor(null).id, 'carbon'); // 5.7.1: Carbon Pro is the default
    expect(paletteFor('unknown').id, 'carbon');
  });
}
