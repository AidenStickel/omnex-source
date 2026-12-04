import 'package:flutter_test/flutter_test.dart';
import 'package:omnex_mobile/offline_ai.dart';
import 'package:shared_preferences/shared_preferences.dart';

void main() {
  setUp(() => SharedPreferences.setMockInitialValues({}));

  test('phone AI chats are kept on the phone, newest first, titled by the first question', () async {
    final a = await PhoneChats.save(null, [
      {'role': 'user', 'content': 'Translate hello into French'},
      {'role': 'assistant', 'content': 'Bonjour'},
    ]);
    expect(PhoneChats.isPhone(a), isTrue);
    await Future.delayed(const Duration(milliseconds: 5));
    final b = await PhoneChats.save(null, [{'role': 'user', 'content': 'Second'}]);
    final list = await PhoneChats.list();
    expect(list.map((c) => c['id']), [b, a]);
    expect(list.last['title'], 'Translate hello into French');
    expect(list.last.containsKey('messages'), isFalse);
    expect(list.last['providerId'], PhoneAi.providerId);
    expect((await PhoneChats.messages(a)).length, 2);

    // Saving again updates the same chat and moves it to the top.
    await PhoneChats.save(a, [...await PhoneChats.messages(a), {'role': 'user', 'content': 'And goodbye?'}]);
    final after = await PhoneChats.list();
    expect(after.length, 2);
    expect(after.first['id'], a);
    expect((await PhoneChats.messages(a)).length, 3);

    await PhoneChats.delete(a);
    expect((await PhoneChats.list()).map((c) => c['id']), [b]);
    expect(PhoneChats.isPhone('abc'), isFalse);
  });
}
