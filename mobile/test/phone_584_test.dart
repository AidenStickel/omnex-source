// 5.8.4: notes, share to Omnex, notification buttons and the meters widget.
import 'dart:typed_data';

import 'package:flutter_local_notifications/flutter_local_notifications.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:omnex_mobile/agents.dart';
import 'package:omnex_mobile/notes_api.dart';
import 'package:omnex_mobile/phone_notify.dart';
import 'package:omnex_mobile/share_intake.dart';

void main() {
  test('checklists parse from the desktop format and tolerate bad rows', () {
    final items = parseItems('[{"id":"a","text":"milk","done":true},{"text":"eggs"},{"bad":1}]');
    expect(items.length, 2);
    expect(items[0].id, 'a');
    expect(items[0].done, isTrue);
    expect(items[1].id, isNotEmpty);
    expect(parseItems('not json'), isEmpty);
    expect(parseItems([{'text': 'x'}]).single.text, 'x');
  });

  test('notes have a heading and a chat prompt', () {
    final n = Note(id: '1', body: 'Ship notes\nmore', items: [CheckItem('i', 'phone', true)]);
    expect(n.heading, 'Ship notes');
    expect(n.asPrompt(), contains('- [x] phone'));
    expect(Note(id: '2').heading, 'Untitled');
    expect(mimeFor('A.JPG'), 'image/jpeg');
  });

  test('notification buttons map to approvals and replies', () {
    expect(parseAction('allow', 'approval:abc', null), ('approval', 'abc', true));
    expect(parseAction('deny', 'approval:abc', null), ('approval', 'abc', false));
    expect(parseAction('reply', 'notice:1', '  hi there '), ('reply', 'hi there', false));
    expect(parseAction('reply', 'notice:1', '  '), isNull);
    expect(parseAction(null, 'approval:abc', null), isNull, reason: 'tapping the notice itself just opens the app');
    expect(parseAction('allow', null, null), isNull);
    // The response type is the plugin's own.
    expect(const NotificationResponse(notificationResponseType: NotificationResponseType.selectedNotificationAction, actionId: 'allow', payload: 'approval:x').actionId, 'allow');
  });

  test('shared text and pictures are read from the Android channel', () {
    final t = Shared.fromMap({'kind': 'text', 'text': 'https://example.com', 'subject': 'Link'});
    expect(t?.kind, 'text');
    expect(t?.subject, 'Link');
    final i = Shared.fromMap({'kind': 'image', 'bytes': Uint8List.fromList([1, 2, 3]), 'name': 'shared.png'});
    expect(i?.bytes?.length, 3);
    expect(i?.preview, 'A picture');
    expect(Shared.fromMap(null), isNull);
    expect(Shared.fromMap({'kind': 'video'}), isNull);
  });

  test('meters come from the PC snapshot, skipping unavailable AIs', () {
    final rows = meterRows([
      {'providerId': 'claude-cli', 'source': 'live', 'windows': [{'label': '5-hour', 'percent': 64.4, 'resetsAt': 1000}]},
      {'providerId': 'codex-cli', 'source': 'unavailable', 'windows': [{'label': 'weekly', 'percent': 10}]},
    ]);
    expect(rows.length, 1);
    expect(rows.single.ai, 'Claude');
    expect(rows.single.percent.round(), 64);
    expect(meterRows(null), isEmpty);
  });
}
