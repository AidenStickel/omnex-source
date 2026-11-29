import 'package:flutter_test/flutter_test.dart';
import 'package:omnex_mobile/main.dart';
import 'package:omnex_mobile/omnex_api.dart';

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

  test('countdown text', () {
    final now = DateTime.now().millisecondsSinceEpoch;
    expect(untilText(now - 1000), 'any moment now');
    expect(untilText(now + const Duration(hours: 2, minutes: 5).inMilliseconds), startsWith('in 2h'));
    expect(untilText(now + const Duration(minutes: 9).inMilliseconds), anyOf('in 9m', 'in 10m'));
  });

  test('model choices compare by value', () {
    expect(ModelChoice('mock', 'a'), ModelChoice('mock', 'a'));
    expect(ModelChoice('mock', 'a').label, 'Mock AI (offline test) · a');
  });
}
