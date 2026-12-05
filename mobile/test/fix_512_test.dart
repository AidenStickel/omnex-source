// 5.12 fix pass: the Hub's routing (live drop, fallback, version check), the
// updater's download checks, and the pure helpers behind the phone fixes.
import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:crypto/crypto.dart';
import 'package:flutter_local_notifications/flutter_local_notifications.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:omnex_mobile/chat.dart';
import 'package:omnex_mobile/hub.dart';
import 'package:omnex_mobile/live_link.dart';
import 'package:omnex_mobile/main.dart';
import 'package:omnex_mobile/notes_api.dart';
import 'package:omnex_mobile/offline_ai.dart';
import 'package:omnex_mobile/omnex_api.dart';
import 'package:omnex_mobile/phone_notify.dart';
import 'package:omnex_mobile/updates.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

List<int> derOf(String pem) =>
    base64.decode(pem.split('\n').map((l) => l.trim()).where((l) => l.isNotEmpty && !l.startsWith('-----')).join());

/// Stands in for the sync server: records relayed requests and answers them at once.
class FakeApi extends OmnexApi {
  FakeApi() : super.base();
  final relayed = <Map<String, dynamic>>[];
  int settingsCalls = 0;
  Map<String, dynamic>? snapshot = {'name': 'FROM-SYNC', 'at': 1};

  @override
  Future<Map<String, String>> settings(List<String> keys) async {
    settingsCalls++;
    return {};
  }

  @override
  Future<dynamic> settingJson(String key) async => key == 'mobile.pcStatus' ? snapshot : null;

  @override
  Future<String> relay({required String kind, String prompt = '', String? conversationId, String? projectId, String? providerId, String? model, Map<String, dynamic>? payload}) async {
    relayed.add({'kind': kind, 'prompt': prompt, 'payload': payload});
    return 'req-${relayed.length}';
  }

  /// Controls finish at once; chats end at once with a note (so the stream completes).
  @override
  Future<PhoneRequest?> request(String id) async {
    final kind = relayed[int.parse(id.substring(4)) - 1]['kind'] as String;
    return kind == 'control'
        ? PhoneRequest(id, '', '', 'accepted', null, null, 0, kind: kind, result: {'status': 'done', 'value': 'via relay'})
        : PhoneRequest(id, '', '', 'rejected', null, 'relayed fine', 0, kind: kind);
  }
}

void main() {
  late String fingerprint;
  late SecurityContext ctx;

  setUpAll(() async {
    if (!File('test/fixtures/test-cert.pem').existsSync()) {
      Directory('test/fixtures').createSync(recursive: true);
      final r = await Process.run('openssl', [
        'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '3650', '-subj', '/CN=omnex-test',
        '-keyout', 'test/fixtures/test-key.pem', '-out', 'test/fixtures/test-cert.pem',
      ]);
      if (r.exitCode != 0) throw StateError('openssl is needed for this test: ${r.stderr}');
    }
    fingerprint = fingerprintOf(derOf(File('test/fixtures/test-cert.pem').readAsStringSync()));
    ctx = SecurityContext()
      ..useCertificateChain('test/fixtures/test-cert.pem')
      ..usePrivateKey('test/fixtures/test-key.pem');
    Hub.relayPoll = const Duration(milliseconds: 1);
  });

  Future<HttpServer> pc({String version = '5.12.0'}) async {
    final server = await HttpServer.bindSecure(InternetAddress.loopbackIPv4, 0, ctx);
    server.listen((req) async {
      final res = req.response..headers.contentType = ContentType.json;
      switch (req.uri.path) {
        case '/v1/hello':
          res.write(jsonEncode({'name': 'TEST-PC', 'version': version}));
        case '/v1/status':
          res.write('{"name":"LIVE","at":2}');
        case '/v1/control':
          res.write('{"ok":true}');
        case '/v1/code':
          res.write('{"sessions":[]}');
        default:
          res.statusCode = 404;
      }
      await res.close();
    });
    return server;
  }

  LiveLink linkTo(HttpServer s) => LiveLink(LiveHost('TEST-PC', fingerprint, s.port, 0, [(kind: 'tailscale', ip: '127.0.0.1')]), () async => 'tok');

  group('Hub routing (MOB-01, MOB-15, MOB-24, MOB-25)', () {
    test('a dropped live link is noticed and the snapshot is used instead', () async {
      final api = FakeApi();
      final hub = Hub(api: api);
      final server = await pc();
      expect(await hub.useLink(linkTo(server)), isTrue);
      expect(hub.live, isTrue);
      expect(hub.routeLabel, 'Live · Tailscale', reason: 'labelled from the address kind');
      expect((await hub.status())?['name'], 'LIVE');
      await server.close(force: true);
      expect((await hub.status())?['name'], 'FROM-SYNC', reason: 'Auto falls back to the sync snapshot');
      expect(hub.live, isFalse, reason: 'the stale address is forgotten');
      expect(hub.routeLabel, 'Through sync server');
    });

    test('a control that never reached the PC goes through the relay once', () async {
      final api = FakeApi();
      final hub = Hub(api: api);
      final server = await pc();
      await hub.useLink(linkTo(server));
      expect(await hub.control({'type': 'emergencyStop'}), {'ok': true});
      expect(api.relayed, isEmpty);
      await server.close(force: true);
      expect(await hub.control({'type': 'emergencyStop'}), 'via relay');
      expect(api.relayed.single['kind'], 'control');
      expect(hub.live, isFalse);
    });

    test('Live only mode refuses to fall back', () async {
      final api = FakeApi();
      final hub = Hub(api: api)..mode = LinkMode.live;
      final server = await pc();
      await hub.useLink(linkTo(server));
      await server.close(force: true);
      await expectLater(hub.control({'type': 'emergencyStop'}), throwsA(isA<LiveUnreachable>()));
      expect(api.relayed, isEmpty);
      await expectLater(hub.conversations(), throwsA(isA<LiveError>()), reason: 'conversations need the live route too');
    });

    test('a chat that cannot reach the live link goes through the sync server in Auto', () async {
      final api = FakeApi();
      final hub = Hub(api: api);
      final server = await pc();
      await hub.useLink(linkTo(server));
      await server.close(force: true);
      final updates = await hub.chat(providerId: 'mock', model: 'm', text: 'hello').toList();
      expect(api.relayed.single['kind'], 'chat');
      expect(api.relayed.single['prompt'], 'hello');
      expect(updates.last.done, isTrue);
    });

    test('features newer than the PC say to update it', () async {
      final hub = Hub(api: FakeApi());
      final server = await pc(version: '5.9.0');
      await hub.useLink(linkTo(server));
      expect(hub.pcVersion, '5.9.0');
      await expectLater(hub.code({'type': 'state'}), throwsA(predicate((e) => '$e'.contains('Update Omnex on your PC'))));
      await server.close(force: true);
    });

    test('start runs once per sign-in, and again after sign out', () async {
      SharedPreferences.setMockInitialValues({'notify.enabled': false});
      final api = FakeApi();
      final hub = Hub(api: api);
      await hub.start();
      await hub.start();
      expect(api.settingsCalls, 1, reason: 'a second auth event does not add another timer');
      hub.stop();
      expect(hub.started, isFalse);
      await hub.start();
      expect(api.settingsCalls, 2);
      hub.stop();
    });

    test('only sign-in events start the Hub; token refreshes do not (MOB-02, MOB-30)', () {
      expect(hubActionFor(AuthChangeEvent.initialSession, true), 'start');
      expect(hubActionFor(AuthChangeEvent.signedIn, true), 'start');
      expect(hubActionFor(AuthChangeEvent.tokenRefreshed, true), isNull);
      expect(hubActionFor(AuthChangeEvent.signedOut, false), 'stop');
      expect(hubActionFor(AuthChangeEvent.initialSession, false), isNull);
    });
  });

  group('updater download (MOB-22)', () {
    late HttpServer server;
    final apk = List<int>.generate(50000, (i) => i % 251);
    setUpAll(() async {
      server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
      server.listen((req) async {
        final res = req.response;
        if (req.uri.path == '/short') {
          res.contentLength = apk.length;
          res.add(apk.sublist(0, 1000));
          await res.flush();
          await res.close().catchError((_) {});
          return;
        }
        res.add(apk);
        await res.close();
      });
    });
    tearDownAll(() => server.close(force: true));

    Future<File> tmp(String name) async => File('${(await Directory.systemTemp.createTemp('omnex-apk')).path}/$name');

    test('a good download with a matching checksum is kept', () async {
      final f = await tmp('ok.apk');
      final digest = sha256.convert(apk).toString();
      var last = 0.0;
      await Updates.download(Release('9.9.9', 'http://127.0.0.1:${server.port}/ok', apk.length, digest, null), f, (p) => last = p);
      expect(await f.length(), apk.length);
      expect(last, 1.0);
    });

    test('a checksum mismatch deletes the file', () async {
      final f = await tmp('bad.apk');
      await expectLater(Updates.download(Release('9.9.9', 'http://127.0.0.1:${server.port}/ok', apk.length, 'deadbeef', null), f, (_) {}), throwsA(isA<StateError>()));
      expect(f.existsSync(), isFalse);
    });

    test('a download cut short is never kept, even without a checksum', () async {
      final f = await tmp('short.apk');
      await expectLater(Updates.download(Release('9.9.9', 'http://127.0.0.1:${server.port}/short', apk.length, null, null), f, (_) {}, stall: const Duration(seconds: 5)), throwsA(anything));
      expect(f.existsSync(), isFalse);
    });

    test('the fleet row is written on change or hourly, not every tick (MOB-11)', () {
      expect(Updates.publishDue(null, 0, 'Phone|5.12.0', 1000), isTrue);
      expect(Updates.publishDue('Phone|5.12.0', 1000, 'Phone|5.12.0', 1000 + 120000), isFalse);
      expect(Updates.publishDue('Phone|5.12.0', 1000, 'Phone|5.12.1', 2000), isTrue);
      expect(Updates.publishDue('Phone|5.12.0', 1000, 'Phone|5.12.0', 1000 + 3600 * 1000), isTrue);
    });
  });

  group('pure helpers', () {
    test('privacy consent detail keeps the explanation (MOB-07)', () {
      expect(privacyDetail('Error: PRIVACY_CONSENT_REQUIRED: Found an account number'), 'Found an account number');
      expect(privacyDetail('PRIVACY_CONSENT_REQUIRED:Found a key'), 'Found a key');
    });

    test('phone AI chats never reuse a PC chat id (MOB-08)', () async {
      SharedPreferences.setMockInitialValues({});
      final id = await PhoneChats.save('pc-conversation-1', [{'role': 'user', 'content': 'hi'}]);
      expect(id, startsWith('phone-'));
      expect(await PhoneChats.save(id, [{'role': 'user', 'content': 'hi again'}]), id);
      await PhoneChats.delete(id);
      expect(await PhoneChats.list(), isEmpty, reason: 'MOB-27: phone chats can be deleted');
    });

    test('approvals older than the PC wait are dropped (MOB-05)', () {
      final now = 1000000;
      final status = {
        'approvals': [
          {'id': 'fresh', 'at': now - 30000},
          {'id': 'old', 'at': now - 10 * 60000},
          {'id': ''},
        ]
      };
      expect(liveApprovals(status, now).map((a) => a['id']), ['fresh']);
      expect(liveApprovals(null, now), isEmpty);
    });

    test('Allow from a notification is never sent without the app (MOB-04)', () async {
      // handleAction routes Allow to the in-app confirmation; nothing is relayed.
      final api = FakeApi();
      OmnexApi.instance = api;
      String? asked;
      PhoneNotify.onConfirmApproval = (id, _) => asked = id;
      SharedPreferences.setMockInitialValues({});
      await handleAction(const NotificationResponse(notificationResponseType: NotificationResponseType.selectedNotificationAction, actionId: 'allow', payload: 'approval:a1'), background: true);
      expect(api.relayed, isEmpty, reason: 'background Allow does nothing');
      await handleAction(const NotificationResponse(notificationResponseType: NotificationResponseType.selectedNotificationAction, actionId: 'allow', payload: 'approval:a1'));
      await Future.delayed(Duration.zero);
      expect(asked, 'a1');
      expect(api.relayed, isEmpty);
      PhoneNotify.onConfirmApproval = null;
      OmnexApi.instance = OmnexApi.base();
    });

    test('a Reply carries the notice it answers (MOB-21)', () {
      final payload = noticePayload({'id': 'n1', 'kind': 'task', 'title': 'Task finished', 'body': 'weekly report'});
      final r = replyFor(payload, 'run it again');
      expect(r.prompt, contains('Task finished — weekly report'));
      expect(r.prompt, endsWith('run it again'));
      expect(replyFor('notice:1', 'hi').prompt, 'hi', reason: 'older notices without context still work');
      expect(replyFor(noticePayload({'kind': 'handoff', 'providerId': 'c9', 'title': 'x'}), 'ok').conversationId, 'c9');
    });

    test('"From this phone" lists only this phone\'s requests (MOB-29)', () {
      expect(requestFromDevice({'payload': jsonEncode({'device': 'phone-a'})}, 'phone-a'), isTrue);
      expect(requestFromDevice({'payload': jsonEncode({'device': 'phone-b'})}, 'phone-a'), isFalse);
      expect(requestFromDevice({'payload': null}, 'phone-a'), isTrue, reason: 'requests from before 5.12');
    });

    test('a note save is never behind the server row (MOB-10)', () {
      expect(nextTs(1000, 500), 1000);
      expect(nextTs(1000, 5000), 5001, reason: 'a phone clock running slow still wins over the older row');
    });

    test('live-link errors are classified and explained (MOB-01, MOB-23, MOB-24)', () {
      expect(isTransportError(const SocketException('x')), isTrue);
      expect(isTransportError(TimeoutException('x')), isTrue);
      expect(isTransportError(LiveError('PC said no')), isFalse);
      expect(describeLinkError(const HandshakeException('bad cert')), contains('certificate'));
      expect(versionBelow('5.9.0', '5.10.0'), isTrue);
      expect(versionBelow('5.11.1', '5.11.0'), isFalse);
    });
  });
}
