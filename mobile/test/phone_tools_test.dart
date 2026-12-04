import 'package:flutter_test/flutter_test.dart';
import 'package:omnex_mobile/phone_tools.dart';

void main() {
  test('reads the actions the AI suggested and hides their blocks', () {
    const reply = 'Sure!\n```omnex-phone\n{"action": "add_event", "title": "Dentist", "start": "2026-12-05T15:00"}\n```\nAnd:\n```omnex-phone\nnot json\n```';
    final a = phoneActions(reply);
    expect(a.length, 1);
    expect(a.first['title'], 'Dentist');
    expect(withoutPhoneBlocks(reply), 'Sure!\n\nAnd:');
    expect(phoneActions('no blocks here'), isEmpty);
  });
}
