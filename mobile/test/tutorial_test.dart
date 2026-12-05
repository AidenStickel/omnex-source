import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:omnex_mobile/hub.dart';
import 'package:omnex_mobile/theme.dart';
import 'package:omnex_mobile/tutorial.dart';
import 'package:omnex_mobile/ui.dart';
import 'package:shared_preferences/shared_preferences.dart';

void main() {
  test('new phones get the tutorial, phones that used Omnex before do not', () async {
    SharedPreferences.setMockInitialValues({});
    expect(await Tutorial.due(), isTrue);
    SharedPreferences.setMockInitialValues({'device.id': 'phone-1'});
    expect(await Tutorial.due(), isFalse);
    SharedPreferences.setMockInitialValues({'device.id': 'phone-1', 'tutorial.done': false});
    expect(await Tutorial.due(), isTrue);
  });

  test('simple mode skips the Code, Stats and PC steps', () {
    expect(tutorialSteps.where((s) => !s.advanced).length, tutorialSteps.length - 3);
  });

  testWidgets('Next walks through the steps and Skip tutorial ends it', (t) async {
    SharedPreferences.setMockInitialValues({});
    final p = palettes['mica']!;
    await t.pumpWidget(HubScope(
        hub: Hub(),
        child: PaletteScope(
            palette: p,
            child: MaterialApp(
                theme: themeFor(p),
                home: Builder(builder: (c) => Scaffold(body: TextButton(onPressed: () => Tutorial.open(c, advanced: false), child: const Text('open'))))))));
    await t.tap(find.text('open'));
    await t.pumpAndSettle();
    expect(find.text('Step 1 of 15'), findsOneWidget);
    await t.tap(find.text('Next'));
    await t.pumpAndSettle();
    expect(find.text('Step 2 of 15'), findsOneWidget);
    await t.tap(find.text('Skip tutorial'));
    await t.pumpAndSettle();
    expect(find.text('open'), findsOneWidget);
    expect((await SharedPreferences.getInstance()).getBool('tutorial.done'), isTrue);
  });
}
