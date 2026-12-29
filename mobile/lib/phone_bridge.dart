// Phone voice 9.5: the Android side of phone commands and streamed replies (PhoneVoiceBridge.kt over the
// "omnex/phonevoice" channel). Everything here needs a phone; the logic that uses it is tested with fakes.
import 'package:flutter/services.dart';

import 'local_voice.dart';
import 'phone_actions.dart';
import 'phone_tools.dart' show addPhoneReminder;
import 'voice_stream.dart';

class AndroidPhone implements PhoneDevice, PcmSink {
  static const _ch = MethodChannel('omnex/phonevoice');

  Future<T?> _call<T>(String method, [Object? args]) async {
    try {
      return await _ch.invokeMethod<T>(method, args);
    } on MissingPluginException {
      return null;
    } on PlatformException {
      return null;
    }
  }

  List<AppEntry>? _apps;
  DateTime? _appsAt;

  @override
  Future<List<AppEntry>> apps() async {
    // Installed apps change rarely: read them at most every 10 minutes.
    if (_apps != null && DateTime.now().difference(_appsAt!) < const Duration(minutes: 10)) return _apps!;
    final raw = await _call<List<Object?>>('apps') ?? const [];
    _appsAt = DateTime.now();
    return _apps = [for (final a in raw) if (a is Map) AppEntry('${a['label']}', '${a['package']}')];
  }

  @override
  Future<List<ContactEntry>> contacts() async {
    final raw = await _call<List<Object?>>('contacts') ?? const [];
    return [for (final c in raw) if (c is Map) ContactEntry('${c['name']}', '${c['number']}', '${c['kind'] ?? ''}')];
  }

  @override
  Future<bool> permission(String name) async => await _call<bool>('permission', {'name': name}) ?? false;
  @override
  Future<bool> launchApp(String package) async => await _call<bool>('launchApp', {'package': package}) ?? false;
  @override
  Future<bool> intent(IntentSpec spec) async => await _call<bool>('intent', spec.toJson()) ?? false;
  @override
  Future<bool> call(String number) async => await _call<bool>('call', {'number': number}) ?? false;
  @override
  Future<bool> sendSms(String number, String text) async => await _call<bool>('sendSms', {'number': number, 'text': text}) ?? false;
  @override
  Future<bool> mediaKey(String op) async => await _call<bool>('mediaKey', {'op': op}) ?? false;
  @override
  Future<bool> addReminder(String title, DateTime at) async => (await addPhoneReminder(title, at)).startsWith('Added');

  // ---------- PcmSink ----------

  @override
  Future<void> start(PcmFormat f) => _call('pcmStart', {'rate': f.rate, 'channels': f.channels});
  @override
  Future<void> write(Uint8List pcm) => _call('pcmWrite', {'bytes': pcm});
  @override
  Future<void> finish() => _call('pcmFinish');
  @override
  Future<void> stop() => _call('pcmStop');
}
