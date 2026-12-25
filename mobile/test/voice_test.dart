// Phone voice update: "Hey Omnex" text checks, the hands-free state machine with fake audio frames,
// the /v1/voice request and reply, confirm round trips, the offline message, and pairing by code
// against a local HTTPS stand-in for the PC.
import 'dart:convert';
import 'dart:io';
import 'dart:math' as math;
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:omnex_mobile/home_pc.dart';
import 'package:omnex_mobile/hub.dart';
import 'package:omnex_mobile/live_link.dart';
import 'package:omnex_mobile/omnex_api.dart';
import 'package:omnex_mobile/secure_session.dart';
import 'package:omnex_mobile/voice_api.dart';
import 'package:omnex_mobile/voice_flow.dart';
import 'package:omnex_mobile/voice_wake.dart';
import 'package:shared_preferences/shared_preferences.dart';

List<int> derOf(String pem) =>
    base64.decode(pem.split('\n').map((l) => l.trim()).where((l) => l.isNotEmpty && !l.startsWith('-----')).join());

class MemStore implements KeyValueStore {
  final m = <String, String>{};
  @override
  Future<String?> read(String key) async => m[key];
  @override
  Future<void> write(String key, String value) async => m[key] = value;
  @override
  Future<void> delete(String key) async => m.remove(key);
}

/// No sync server at all (it's down).
class DownApi extends OmnexApi {
  DownApi() : super.base();
  @override
  Future<Map<String, String>> settings(List<String> keys) async => throw const SocketException('sync server down');
}

Float32List silence(int n) => Float32List(n);
Float32List tone(int n) => Float32List.fromList([for (var i = 0; i < n; i++) 0.3 * math.sin(i / 3)]);

void main() {
  SharedPreferences.setMockInitialValues({'notify.enabled': false});
  group('wake phrase (what the phone speech model really wrote)', () {
    // Outputs of the 20M streaming model on synthetic "Hey Omnex" clips (see the PR notes).
    for (final heard in ['HAY OMNEX OPEN NOTES', 'HAY OMNAX OPEN NOTES', 'HAY OMNECKS OPEN NOTES', 'HAYM NECKS OPEN NOTES', 'U K HEY OMNAX OPEN NOTES', 'U K HAY O NEXT OPEN NOTES', 'QUE HAY OMNAX OPEN NOTES', 'O K HAY OMNECKS OPEN NOTES', 'Y O NEXT WHAT TIME IS IT', 'HAY O NAX WHAT TIME IS IT', 'hey omnex']) {
      test('hears "$heard"', () => expect(matchWake(heard).matched, isTrue));
    }
    for (final heard in ['HAY HONEY OPEN THE NEXT NOTES', 'T AND SOME SNACKS NEXT TO THE MARKET', 'I BOUGHT AN OMELET AND SOME SNACKS NEXT TO THE MARKET', 'O K HAY HONEY OPENED THE NEXT NOTES', 'I bought an omelette', 'open the next one', '', 'hey']) {
      test('ignores "$heard"', () => expect(matchWake(heard).matched, isFalse));
    }
    test('keeps what came after the phrase', () {
      expect(matchWake('HAY OMNEX OPEN NOTES').rest, 'open notes');
      expect(matchWake('hey omnex').rest, '');
      expect(matchWake('omnex open settings').rest, 'open settings', reason: 'the name alone at the start counts');
    });
    test('confirm answers', () {
      expect(confirmReply('Confirm'), 'yes');
      expect(confirmReply('yes do it'), 'yes');
      expect(confirmReply('cancel'), 'no');
      expect(confirmReply("no don't"), 'no');
      expect(confirmReply('maybe later'), isNull);
    });
  });

  group('end of a spoken command', () {
    test('stops on half a second of silence after speech', () {
      final ep = Endpointer(frameMs: 32);
      for (var i = 0; i < 20; i++) {
        expect(ep.feed(true), 'more');
      }
      var r = 'more', frames = 0;
      while (r == 'more') {
        r = ep.feed(false);
        frames++;
      }
      expect(r, 'done');
      expect(frames * 32, inInclusiveRange(500, 532));
    });
    test('stops at the 6 second cap and gives up without speech', () {
      final ep = Endpointer(frameMs: 32);
      var r = 'more', t = 0;
      while (r == 'more') {
        r = ep.feed(true);
        t += 32;
      }
      expect(r, 'done');
      expect(t, inInclusiveRange(6000, 6032));
      final quiet = Endpointer(frameMs: 32, noSpeechMs: 4000);
      r = 'more';
      t = 0;
      while (r == 'more') {
        r = quiet.feed(false);
        t += 32;
      }
      expect(r, 'none');
      expect(t, inInclusiveRange(4000, 4032));
    });
    test('loudness-only detection for push-to-talk without the models', () {
      final v = EnergyVad();
      for (var i = 0; i < 30; i++) {
        expect(v.isSpeech(silence(512)), isFalse);
      }
      expect(v.isSpeech(tone(512)), isTrue);
    });
  });

  group('hands-free flow with fake frames', () {
    const frame = 512;
    List<Effect> speak(VoiceFlow f, int speechFrames, int silentFrames) {
      final out = <Effect>[];
      for (var i = 0; i < speechFrames; i++) {
        out.addAll(f.onFrame(tone(frame), true));
      }
      for (var i = 0; i < silentFrames; i++) {
        out.addAll(f.onFrame(silence(frame), false));
      }
      return out;
    }

    test('nothing is sent while waiting, until the wake phrase', () {
      final f = VoiceFlow()..startHandsFree();
      expect(f.phase, VoicePhase.waiting);
      expect(speak(f, 30, 30), isEmpty, reason: 'audio stays on the phone while waiting');
      expect(f.onWakeText('hay honey', tone(8000)), isEmpty);
      expect(f.onWakeText('hay omnex', tone(8000)), [isA<Beep>()]);
      expect(f.phase, VoicePhase.command);
      final sent = speak(f, 40, 20);
      expect(sent.single, isA<SendAudio>());
      final wav = (sent.single as SendAudio).wav;
      expect(String.fromCharCodes(wav.sublist(0, 4)), 'RIFF');
      expect(f.phase, VoicePhase.sending);
    });

    test('wake phrase and command in one breath go straight to the PC', () {
      final f = VoiceFlow()..startHandsFree();
      final e = f.onWakeText('HAY OMNEX OPEN NOTES', tone(16000));
      expect(e.single, isA<SendAudio>());
      expect((e.single as SendAudio).wav.length, 44 + 16000 * 2);
    });

    test('a reply plays, then a follow-up window, then back to waiting', () {
      final f = VoiceFlow(followUpMs: 640)..startHandsFree();
      f.onWakeText('hey omnex', tone(4000));
      speak(f, 20, 20);
      final e = f.onReply(const VoiceReply(heard: 'open notes', reply: 'Opened Notes.', status: 'done'));
      expect(e.single, isA<PlayReply>());
      expect(f.phase, VoicePhase.speaking);
      f.onSpoken();
      expect(f.phase, VoicePhase.command, reason: 'follow-up without the wake phrase');
      expect(speak(f, 0, 30), isEmpty);
      expect(f.phase, VoicePhase.waiting, reason: 'no follow-up: wait for the wake phrase again');
    });

    test('push-to-talk without hands-free ends switched off', () {
      final f = VoiceFlow();
      expect(f.pushToTalk(), [isA<Beep>()]);
      expect(speak(f, 0, 200), isEmpty);
      expect(f.phase, VoicePhase.off);
    });

    test('confirm: spoken, unclear, tapped, and no answer', () {
      final f = VoiceFlow(confirmMs: 320)..startHandsFree();
      f.onReply(const VoiceReply(status: 'confirm', confirmId: 'c1', reply: 'This will lock the computer. Say confirm or cancel.'));
      f.onSpoken();
      expect(f.phase, VoicePhase.confirm);
      final heard = speak(f, 10, 20);
      expect(heard.single, isA<HearAnswer>(), reason: 'the answer is transcribed on the phone');
      expect(f.onAnswerText('banana'), [isA<SayLocal>()]);
      final yes = f.onAnswerText('confirm');
      expect((yes.single as SendConfirm).yes, isTrue);
      expect((yes.single as SendConfirm).id, 'c1');

      f.onReply(const VoiceReply(status: 'confirm', confirmId: 'c2', reply: '?'));
      f.onSpoken();
      expect((f.answer(false).single as SendConfirm).yes, isFalse, reason: 'tapped Cancel');

      f.onReply(const VoiceReply(status: 'confirm', confirmId: 'c3', reply: '?'));
      f.onSpoken();
      final none = speak(f, 0, 20);
      expect((none.single as SendConfirm).yes, isFalse, reason: 'no answer means cancel');
    });

    test('an unreachable PC is said in the phone voice and listening goes on', () {
      final f = VoiceFlow()..startHandsFree();
      final e = f.onFailed(unreachableMessage(LiveError('Not connected to your PC.')));
      expect((e.single as SayLocal).text, contains("isn't reachable"));
      expect(f.phase, VoicePhase.waiting);
      expect(unreachableMessage(const SocketException('x')), contains("couldn't reach your PC"));
    });

    test('WAV bytes', () {
      final w = wavBytes(Float32List.fromList([0, 1, -1]), 16000);
      final b = ByteData.sublistView(w);
      expect(b.getUint32(24, Endian.little), 16000);
      expect(b.getInt16(46, Endian.little), 32767);
      expect(b.getInt16(48, Endian.little), -32767);
      expect(pcm16ToFloat(Uint8List.fromList([0, 0x40]))[0], closeTo(0.5, 0.001));
    });
  });

  group('/v1/voice request and reply', () {
    test('request bodies', () {
      expect(voiceRequest(text: 'open notes'), {'text': 'open notes', 'voice': 'main'});
      final b = voiceRequest(wav: Uint8List.fromList([1, 2]));
      expect(b['audio'], base64Encode([1, 2]));
      expect(voiceRequest(confirmId: 'c1', yes: true), {'confirmId': 'c1', 'yes': true, 'voice': 'main'});
    });
    test('replies', () {
      final r = VoiceReply.parse({
        'heard': 'set a timer for 5 minutes',
        'status': 'done',
        'reply': 'Timer set.',
        'actions': ['Timer'],
        'phoneActions': [
          {'kind': 'timer', 'seconds': 300, 'label': 'Tea'}
        ],
        'audio': base64Encode(utf8.encode('RIFF')),
        'audioMime': 'audio/wav',
        'voice': 'main',
        'timings': {'hearMs': 300, 'totalMs': 1200},
      });
      expect(r.phoneActions.single.seconds, 300);
      expect(r.phoneActions.single.label, 'Tea');
      expect(utf8.decode(r.audio!), 'RIFF');
      expect(r.voiceLabel, 'Main voice');
      expect(r.timings['totalMs'], 1200);
      expect(VoiceReply.parse('nonsense').status, 'error');
      expect(VoiceReply.parse({'status': 'confirm', 'confirmId': 'c9'}).confirmId, 'c9');
    });
  });

  group('pairing by code', () {
    late String fingerprint;
    late SecurityContext ctx;
    setUpAll(() async {
      if (!File('test/fixtures/test-cert.pem').existsSync()) {
        Directory('test/fixtures').createSync(recursive: true);
        final r = await Process.run('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '3650', '-subj', '/CN=omnex-test', '-keyout', 'test/fixtures/test-key.pem', '-out', 'test/fixtures/test-cert.pem']);
        if (r.exitCode != 0) throw StateError('openssl is needed for this test: ${r.stderr}');
      }
      fingerprint = fingerprintOf(derOf(File('test/fixtures/test-cert.pem').readAsStringSync()));
      ctx = SecurityContext()
        ..useCertificateChain('test/fixtures/test-cert.pem')
        ..usePrivateKey('test/fixtures/test-key.pem');
    });

    /// A stand-in PC: code 123456 pairs; /v1/voice answers only the paired token.
    Future<HttpServer> pc({String? replyFingerprint}) async {
      final s = await HttpServer.bindSecure(InternetAddress.loopbackIPv4, 0, ctx);
      s.listen((req) async {
        final res = req.response..headers.contentType = ContentType.json;
        final body = await utf8.decoder.bind(req).join();
        final auth = req.headers.value('authorization');
        switch (req.uri.path) {
          case '/v1/pair':
            final code = (jsonDecode(body) as Map)['code'];
            if (code == '123456') {
              res.write(jsonEncode({'token': 'T' * 64, 'fingerprint': replyFingerprint ?? fingerprint, 'pc': 'DESK', 'check': checkOf(fingerprint)}));
            } else {
              res.statusCode = 401;
              res.write(jsonEncode({'error': "That code isn't right. 4 tries left."}));
            }
          case '/v1/hello':
            res.write(jsonEncode({'name': 'DESK', 'version': '5.13.0'}));
          case '/v1/voice':
            if (auth != 'Bearer ${'T' * 64}') {
              res.statusCode = 401;
              res.write('{"error":"no"}');
            } else {
              final v = jsonDecode(body) as Map;
              res.write(jsonEncode({'heard': v['text'], 'status': 'done', 'reply': 'Opened Notes.', 'voice': 'fast'}));
            }
          default:
            res.statusCode = 404;
        }
        await res.close();
      });
      return s;
    }

    test('addresses', () {
      expect(parseAddress('100.64.1.2'), (host: '100.64.1.2', port: 20130));
      expect(parseAddress('https://192.168.1.5:20131/'), (host: '192.168.1.5', port: 20131));
      expect(parseAddress('[fd7a::1]:9'), (host: 'fd7a::1', port: 9));
      expect(parseAddress('bad address!'), isNull);
      expect(parseAddress(''), isNull);
    });

    test('a right code pairs, pins the certificate, and voice works with the sync server down', () async {
      final s = await pc();
      final p = await pairWithPc('127.0.0.1:${s.port}', '123 456');
      expect(p.fingerprint, fingerprint);
      expect(p.check, checkOf(fingerprint));
      expect(p.name, 'DESK');
      final store = MemStore();
      final hub = Hub(api: DownApi(), pairStore: PairStore(store: store));
      await hub.setPaired(p);
      expect(PairedPc.fromJson(store.m[PairStore.key])?.token, 'T' * 64, reason: 'kept on the phone');
      expect(hub.live, isTrue, reason: 'connected without the sync server');
      final r = await hub.voice(voiceRequest(text: 'open notes'));
      expect(r.reply, 'Opened Notes.');
      expect(r.heard, 'open notes');
      // Forgetting the PC removes the token.
      await hub.setPaired(null);
      expect(store.m.containsKey(PairStore.key), isFalse);
      hub.stop();
      await s.close(force: true);
    });

    test('a wrong code says so, and a mismatched certificate is refused', () async {
      final s = await pc();
      await expectLater(pairWithPc('127.0.0.1:${s.port}', '000000'), throwsA(predicate((e) => '$e'.contains("isn't right"))));
      await s.close(force: true);
      final evil = await pc(replyFingerprint: 'aa:bb');
      await expectLater(pairWithPc('127.0.0.1:${evil.port}', '123456'), throwsA(predicate((e) => '$e'.contains("doesn't match"))));
      await evil.close(force: true);
    });

    test('pair replies are checked', () {
      expect(() => parsePairReply(200, '{"token":"short","fingerprint":"x"}', null), throwsA(isA<LiveError>()));
      expect(parsePairReply(200, jsonEncode({'token': 'x' * 64, 'fingerprint': 'ab:cd', 'pc': 'P'}), 'ab:cd').pc, 'P');
      expect(() => parsePairReply(429, '{"error":"Too many wrong codes."}', null), throwsA(predicate((e) => '$e'.contains('Too many'))));
    });

    test('a paired PC adds its synced addresses when the certificate matches', () {
      const p = PairedPc(name: 'DESK', ip: '192.168.1.5', port: 20130, fingerprint: 'ab', token: 't');
      final synced = LiveHost('DESK', 'ab', 20130, 1, [(kind: 'tailscale', ip: '100.64.0.9'), (kind: 'wifi', ip: '192.168.1.5')]);
      expect(p.asHost(synced: synced).addresses.map((a) => a.ip), ['192.168.1.5', '100.64.0.9']);
      expect(p.asHost(synced: LiveHost('OTHER', 'zz', 1, 1, [(kind: 'wifi', ip: '10.0.0.1')])).addresses.length, 1);
    });
  });

  group('home AI card', () {
    test('engine and error words', () {
      expect(stageLabel('ready'), 'Ready');
      expect(stageLabel(null), 'Stopped');
      expect(engineRunning('loading'), isTrue);
      expect(engineRunning('failed'), isFalse);
      expect(pcxError(LiveError('Your PC answered 404.')), contains('Update Omnex'));
    });
  });
}
