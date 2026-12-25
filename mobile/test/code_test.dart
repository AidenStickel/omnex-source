// 5.10 (N151): coding from the phone. Board grouping, the polled log, diff
// lines and the payloads sent to POST /v1/code.
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:omnex_mobile/code.dart';
import 'package:omnex_mobile/theme.dart';

Widget wrap(Widget child) {
  final p = paletteFor('carbon');
  return PaletteScope(palette: p, child: MaterialApp(theme: themeFor(p), home: Scaffold(body: SingleChildScrollView(child: child))));
}

void main() {
  test('sessions land in Needs you / Running / Done / Other like the desktop board', () {
    final g = groupSessions([
      {'id': 'a', 'status': 'waiting', 'updatedAt': 1},
      {'id': 'b', 'status': 'limited', 'updatedAt': 5},
      {'id': 'c', 'status': 'running', 'updatedAt': 2},
      {'id': 'd', 'status': 'queued'},
      {'id': 'e', 'status': 'idle', 'updatedAt': 3},
      {'id': 'f', 'status': 'idle', 'finished': 'merged', 'updatedAt': 9},
      {'id': 'g', 'status': 'failed', 'updatedAt': 1},
      {'id': 'h', 'status': 'stopped', 'updatedAt': 8},
      {'status': 'running'}, // no id: can't be opened, left out
      'junk',
    ]);
    expect([for (final x in g) x.id], ['need', 'run', 'done', 'other']);
    expect([for (final x in g) x.label], ['Needs you', 'Running', 'Done', 'Other']);
    expect([for (final s in g[0].sessions) s['id']], ['b', 'a'], reason: 'newest first');
    expect([for (final s in g[1].sessions) s['id']], ['c', 'd'], reason: 'a missing updatedAt sorts last');
    expect([for (final s in g[2].sessions) s['id']], ['e']);
    expect([for (final s in g[3].sessions) s['id']], ['g', 'f', 'h'], reason: 'failed first in Other');
    expect(boardState({'status': 'idle', 'finished': 'kept'}), 'idle');
    expect(boardState({}), 'idle');
    expect(groupSessions(null), isEmpty);
    expect(groupSessions([{'id': 'x', 'status': 'running'}]).single.id, 'run', reason: 'empty groups are left out');
  });

  test('N183: a stopped session says Done only with a passing check or a clear No check', () {
    Map idle(Object? proof) => {'status': 'idle', 'proof': proof};
    expect(sessionStatus(idle({'state': 'pass'})), 'Done ✓');
    expect(sessionStatus(idle(null)), 'Done · No check');
    expect(sessionStatus(idle({'state': 'none'})), 'Done · No check');
    expect(sessionStatus(idle({'state': 'needsOk'})), 'Done · Check needs your OK');
    for (final st in ['running', 'fail', 'timeout', 'weakened']) {
      expect(sessionStatus(idle({'state': st})).startsWith('Done'), isFalse, reason: st);
      expect(boardState(idle({'state': st})), isNot('done'), reason: st);
    }
    expect(boardState(idle({'state': 'running'})), 'run');
    expect(boardState(idle({'state': 'weakened'})), 'fail');
    expect(boardState(idle({'state': 'pass'})), 'done');
  });

  test('polled events append by next and never twice', () {
    var log = <Map<String, dynamic>>[];
    var m = mergeEvents(log, {
      'events': [{'t': 'user', 'text': 'Fix the build'}, {'t': 'text', 'text': 'On it.'}],
      'next': 2,
    });
    expect(m.events.length, 2);
    expect(m.next, 2);
    expect(m.reset, isFalse);
    log = m.events;

    // The next poll passes after = 2 and gets the rest.
    m = mergeEvents(log, {'events': [{'t': 'tool', 'id': 't1', 'name': 'Bash'}], 'next': 3});
    expect([for (final e in m.events) e['t']], ['user', 'text', 'tool']);
    expect(m.next, 3);
    log = m.events;

    // Nothing new.
    m = mergeEvents(log, {'events': [], 'next': 3});
    expect(m.events.length, 3);
    expect(m.next, 3);

    // An overlapping answer (two polls in flight) adds only what is new.
    m = mergeEvents(log, {'events': [{'t': 'tool', 'id': 't1'}, {'t': 'toolResult', 'id': 't1', 'ok': true}], 'next': 4});
    expect([for (final e in m.events) e['t']], ['user', 'text', 'tool', 'toolResult']);
    expect(m.next, 4);
    log = m.events;

    // A gap (events missing in between): keep the log and ask again from where it ends.
    m = mergeEvents(log, {'events': [{'t': 'note'}], 'next': 9});
    expect(m.events.length, 4);
    expect(m.next, 4);

    // The PC's log got shorter (restarted): start over from 0.
    m = mergeEvents(log, {'events': [], 'next': 1});
    expect(m.reset, isTrue);
    expect(m.next, 0);
    expect(m.events, isEmpty);

    // Missing or junk answers change nothing.
    expect(mergeEvents(log, null).events.length, 4);
    expect(mergeEvents(log, {'events': 'junk'}).next, 4);
    expect(mergeEvents([], {'events': [{'t': 'user'}, 'junk']}).next, 1, reason: 'next defaults to what was received');
  });

  test('tool results pair with their tool, and Codex plans come from the last answer', () {
    final events = <Map<String, dynamic>>[
      {'t': 'tool', 'id': 't1', 'name': 'Bash'},
      {'t': 'toolResult', 'id': 't1', 'ok': false, 'text': 'exit 1'},
      {'t': 'toolResult', 'ok': true},
      {'t': 'text', 'text': '1. Read the code\n2. Fix it'},
      {'t': 'note', 'text': 'Mode: Plan'},
    ];
    expect(toolResults(events).keys, ['t1']);
    expect(toolResults(events)['t1']!['ok'], isFalse);
    expect(codexPlan({'agent': 'codex', 'mode': 'plan', 'status': 'idle'}, events)?.index, 3);
    expect(codexPlan({'agent': 'codex', 'mode': 'plan', 'status': 'idle'}, events)?.plan, startsWith('1. Read'));
    expect(codexPlan({'agent': 'claude', 'mode': 'plan', 'status': 'idle'}, events), isNull, reason: 'Claude sends a plan prompt instead');
    expect(codexPlan({'agent': 'codex', 'mode': 'ask', 'status': 'idle'}, events), isNull);
    expect(codexPlan({'agent': 'codex', 'mode': 'plan', 'status': 'running'}, events), isNull);
  });

  test('diff lines show numbers, sign and text without the carriage return', () {
    final add = diffRow({'t': '+', 'new': 13, 's': 'let x = 1;\r'});
    expect(add.kind, 'add');
    expect(add.text, 'let x = 1;');
    expect(add.sign, '+');
    expect(add.line, 13);
    expect(add.unified(3), '     13 + let x = 1;');

    final del = diffRow({'t': '-', 'old': 7, 's': 'old line\r\n'});
    expect(del.kind, 'del');
    expect(del.line, 7, reason: 'a removed line points at the old file');
    expect(del.unified(2), ' 7    - old line');

    final ctx = diffRow({'t': ' ', 'old': 120, 'new': 121, 's': '  same'});
    expect(ctx.kind, 'ctx');
    expect(ctx.text, '  same', reason: 'leading spaces are code');
    expect(ctx.numbers(3), '120 121');

    final eol = diffRow({'t': '\\', 's': 'No newline at end of file'});
    expect(eol.kind, 'eol');
    expect(eol.line, isNull);
    expect(eol.text, 'No newline at end of file');
    expect(diffRow({'t': '\\'}).text, 'No newline at end of file');

    final odd = diffRow({});
    expect(odd.kind, 'ctx');
    expect(odd.text, '');
    expect(odd.line, isNull);

    expect(numberWidth([add, del, ctx, eol]), 3);
    expect(numberWidth([]), 1);
    expect(fileStatusLabel('renamed'), 'Renamed');
    expect(fileStatusLabel(null), 'Changed');
  });

  test('decide, answers, plan and comments payloads match the PC', () {
    expect(decideAction('s1', 'r1', true), {'type': 'decide', 'id': 's1', 'rid': 'r1', 'allow': true});
    expect(decideAction('s1', 'r1', false, message: '  Keep planning  ')['message'], 'Keep planning');
    expect(decideAction('s1', 'r1', false, message: ' ').containsKey('message'), isFalse);

    final questions = [
      {
        'question': 'Which database?',
        'options': [{'label': 'SQLite'}, {'label': 'Postgres', 'description': 'Server'}],
      },
      {
        'question': 'Which platforms?',
        'multiSelect': true,
        'options': [{'label': 'Android'}, {'label': 'Windows'}, {'label': 'macOS'}],
      },
      {'question': 'Unanswered', 'options': [{'label': 'A'}]},
      {'options': [{'label': 'no question text'}]},
    ];
    final a = answerAction('s1', 'r2', questions, {
      'Which database?': {'Postgres'},
      'Which platforms?': {'macOS', 'Android'}, // picked out of order
    });
    expect(a['type'], 'decide');
    expect(a['allow'], isTrue);
    expect(a['rid'], 'r2');
    final input = a['input'] as Map;
    expect((input['questions'] as List).length, 4, reason: 'the questions go back as they came');
    expect(input['answers'], {'Which database?': 'Postgres', 'Which platforms?': 'Android, macOS', 'Unanswered': ''});
    expect(answerAction('s1', 'r2', null, {})['input'], {'questions': [], 'answers': {}});

    expect(planApproveAction('s1', null, 'the plan', 'acceptEdits'), {'type': 'planApprove', 'id': 's1', 'rid': null, 'plan': 'the plan', 'mode': 'acceptEdits'});

    final c = commentsAction('s1', const [LineComment('src/a.rs', 12, 'let x = 1;', 'Use a constant'), LineComment('README.md', null, '', 'Mention it')], note: '  ');
    expect(c['type'], 'comments');
    expect(c['note'], isNull);
    expect(c['comments'], [
      {'path': 'src/a.rs', 'line': 12, 'code': 'let x = 1;', 'text': 'Use a constant'},
      {'path': 'README.md', 'line': null, 'code': '', 'text': 'Mention it'},
    ]);
    expect(commentsAction('s1', const [], note: ' Looks good ')['note'], 'Looks good');
    expect(const LineComment('a.rs', 3, '', '').where, 'a.rs:3');
  });

  test('modes, status words and pull request checks', () {
    expect([for (final m in modesFor({'worktree': 'C:/wt/a'})) m.id], ['ask', 'acceptEdits', 'plan', 'auto']);
    expect([for (final m in modesFor({})) m.id], ['ask', 'acceptEdits', 'plan'], reason: 'Auto only inside a worktree');
    expect(modeLabel('acceptEdits'), 'Accept edits');
    expect(modeLabel(null), 'Ask');
    expect(sessionStatus({'status': 'waiting'}), 'Needs you');
    expect(sessionStatus({'status': 'idle', 'finished': 'kept'}), 'Kept as branch');
    expect(sessionStatus({}), 'Idle');
    expect(isWorking({'status': 'starting'}), isTrue);
    expect(isWorking({'status': 'waiting'}), isFalse);
    expect(agentName('codex'), 'Codex');
    expect(agentName(null), 'Claude Code');
    // ACP sessions say which agent, not "Claude Code" (phone voice update).
    expect(agentName('acp:opencode'), 'Opencode');
    rememberAcp({'agents': [{'id': 'acp:opencode', 'name': 'OpenCode'}, {'id': 'acp:pi', 'name': 'Pi'}]});
    expect(agentName('acp:opencode'), 'OpenCode');
    expect(agentName('acp:pi'), 'Pi');
    expect(checksText({'pass': 2, 'fail': 1, 'pending': 0}), '2 passed · 1 failed');
    expect(checksText({}), 'No checks yet');
    expect(durationText(42_000), '42s');
    expect(durationText(185_000), '3m 5s');
    expect(durationText(200), 'under a second');
  });

  testWidgets('every event shape renders, even with fields missing', (t) async {
    final events = <Map<String, dynamic>>[
      {'t': 'user', 'text': 'Add a login page'},
      {'t': 'text', 'text': '**Done.** Added `login.tsx`.'},
      {'t': 'tool', 'id': 't1', 'name': 'Bash', 'summary': 'Bash: npm test'},
      {'t': 'tool', 'todos': [{'content': 'Write tests', 'status': 'in_progress'}, {'status': 'completed'}, 'junk']},
      {'t': 'ask', 'kind': 'permission', 'tool': 'Bash'},
      {'t': 'ask', 'kind': 'plan'},
      {'t': 'answer', 'allow': true},
      {'t': 'answer', 'allow': true, 'plan': 'x'},
      {'t': 'result', 'ok': true, 'cost': 0.42, 'ms': 61000},
      {'t': 'result', 'ok': false, 'error': 'Out of credits'},
      {'t': 'error'},
      {'t': 'note', 'text': 'Mode: Plan'},
      {'t': 'limit'},
      {'t': 'pr', 'text': 'Opened draft pull request #4', 'url': 'https://github.com/x/y/pull/4'},
      {'t': 'test', 'ok': false},
      {'t': 'something-new'},
      {},
    ];
    await t.pumpWidget(wrap(Column(children: [
      for (final e in events) CodeEventTile(e, result: e['id'] == 't1' ? {'ok': false, 'text': 'exit 1'} : null),
      SessionTile(const {'id': 's', 'status': 'waiting', 'waiting': 'Wants to run Bash'}, env: 'Omnex'),
      SessionTile(const {}),
      HunkView(const {
        'header': '@@ -1,2 +1,2 @@',
        'lines': [
          {'t': '-', 'old': 1, 's': 'a\r'},
          {'t': '+', 'new': 1, 's': 'b'},
          {'t': '\\', 's': 'No newline at end of file'},
        ],
      }),
      HunkView(const {}),
    ])));
    expect(t.takeException(), isNull);
    expect(find.text('Add a login page'), findsOneWidget);
    expect(find.text('Bash: npm test'), findsOneWidget);
    expect(find.text('Write tests'), findsOneWidget);
    expect(find.text('Asked to use Bash'), findsOneWidget);
    expect(find.text('Plan approved'), findsOneWidget);
    expect(find.text(r'Finished this turn · $0.42 · 1m 1s'), findsOneWidget);
    expect(find.text('Stopped with an error: Out of credits'), findsOneWidget);
    expect(find.text('Tests failed'), findsOneWidget);
    expect(find.textContaining('Wants to run Bash'), findsOneWidget);
    expect(find.text('No newline at end of file'), findsOneWidget);
  });

  testWidgets('a question card answers with the picked options', (t) async {
    Map<String, Set<String>>? got;
    await t.pumpWidget(wrap(QuestionCard(
      questions: const [
        {'question': 'Which database?', 'options': [{'label': 'SQLite'}, {'label': 'Postgres', 'description': 'A server'}]},
      ],
      onAnswer: (p) => got = p,
    )));
    // Nothing picked yet: Answer is off.
    await t.tap(find.text('Answer'));
    expect(got, isNull);
    await t.tap(find.text('Postgres'));
    await t.pump();
    expect(find.text('Postgres: A server'), findsOneWidget);
    await t.tap(find.text('Answer'));
    expect(got, {'Which database?': {'Postgres'}});
    expect(answerAction('s', 'r', const [{'question': 'Which database?', 'options': [{'label': 'SQLite'}, {'label': 'Postgres'}]}], got!)['input']['answers'], {'Which database?': 'Postgres'});
  });

  testWidgets('a permission card allows and denies', (t) async {
    final got = <bool>[];
    await t.pumpWidget(wrap(PermissionCard(agent: 'Claude Code', tool: 'Bash', summary: 'Bash: rm -rf build', onDecide: got.add)));
    expect(find.text('Claude Code wants to use Bash'), findsOneWidget);
    await t.tap(find.text('Deny'));
    await t.tap(find.text('Allow'));
    expect(got, [false, true]);
  });
}
