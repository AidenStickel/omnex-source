import 'package:flutter_test/flutter_test.dart';
import 'package:omnex_mobile/phone_notify.dart';

void main() {
  test('only notices newer than the last check are shown, oldest first', () {
    final status = {
      'notifications': [
        {'kind': 'task', 'title': 'B', 'createdAt': 300},
        {'kind': 'usage_out', 'title': 'A', 'createdAt': 200},
        {'kind': 'info', 'title': 'old', 'createdAt': 100},
      ]
    };
    expect(newNotices(status, 150).map((n) => n['title']), ['A', 'B']);
    expect(newNotices(status, 300), isEmpty);
    expect(newNotices(null, 0), isEmpty);
  });
}
