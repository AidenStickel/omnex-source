import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:omnex_mobile/chat.dart';
import 'package:omnex_mobile/home.dart';
import 'package:omnex_mobile/stats.dart';
import 'package:omnex_mobile/theme.dart';
import 'package:omnex_mobile/ui.dart';

Widget wrap(Widget child, {String theme = 'dark'}) {
  final p = paletteFor(theme);
  return PaletteScope(palette: p, child: MaterialApp(theme: themeFor(p), home: Scaffold(body: SingleChildScrollView(child: child))));
}

void main() {
  testWidgets('stat tiles, charts and heatmap render in every theme', (t) async {
    for (final id in palettes.keys) {
      await t.pumpWidget(wrap(Column(children: [
        tileGrid([const StatTile('Spent', r'$4.20', sub: 'this month'), const StatTile('Requests', '120'), const StatTile('Odd one', '1')]),
        SizedBox(height: 120, child: DailyBars([for (var i = 0; i < 40; i++) {'day': '2026-11-$i', 'costUsd': i * 0.1, 'requests': i}], color: Colors.purple)),
        Heatmap([for (var d = 0; d < 7; d++) [for (var h = 0; h < 24; h++) d * h]], color: Colors.purple, muted: Colors.grey),
      ]), theme: id));
      expect(find.text('Spent'), findsOneWidget);
      expect(find.text('Mon'), findsOneWidget);
      expect(t.takeException(), isNull);
    }
  });

  testWidgets('chat bubbles show content and errors', (t) async {
    await t.pumpWidget(wrap(Column(children: [
      Bubble(const {'role': 'user', 'content': 'Hello PC'}),
      Bubble(const {'role': 'assistant', 'content': '', 'status': 'error', 'error': 'Out of usage'}),
    ])));
    expect(find.text('Hello PC'), findsOneWidget);
    expect(find.text('Out of usage'), findsOneWidget);
  });

  testWidgets('notification tiles read kind, title and age', (t) async {
    await t.pumpWidget(wrap(NotificationTile({'kind': 'usage_out', 'title': 'Out of usage', 'body': 'Claude resets at 5 PM', 'createdAt': DateTime.now().millisecondsSinceEpoch})));
    expect(find.text('Out of usage'), findsOneWidget);
    expect(find.textContaining('just now'), findsOneWidget);
  });
}
