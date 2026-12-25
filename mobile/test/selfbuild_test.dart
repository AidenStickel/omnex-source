// N208: the Build itself card. The controls it sends and the ready rows it reads from the PC's snapshot.
import 'package:flutter_test/flutter_test.dart';
import 'package:omnex_mobile/selfbuild.dart';

void main() {
  test('Stop, Keep and Undo are selfBuild controls', () {
    expect(selfBuildAction('off'), {'type': 'selfBuild', 'action': 'off'});
    expect(selfBuildAction('keep', 'bug:x'), {'type': 'selfBuild', 'action': 'keep', 'id': 'bug:x'});
  });

  test('ready rows come from the snapshot, new ideas marked, junk skipped', () {
    final rows = readyRows({
      'ready': [
        {'id': 'bug:x', 'title': 'Fix x'},
        {'id': 'idea:focus-timer', 'title': 'New idea: Focus timer'},
        {'title': 'no id'},
        'junk',
      ]
    });
    expect(rows.map((r) => r.id).toList(), ['bug:x', 'idea:focus-timer']);
    expect(rows[1].idea, isTrue);
    expect(readyRows(null), isEmpty);
  });
}
