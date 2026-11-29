// Real HTTPS round trip: a local server with a throwaway self-signed
// certificate stands in for the PC's live link (src-tauri/src/link.rs).
import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:omnex_mobile/live_link.dart';

List<int> derOf(String pem) =>
    base64.decode(pem.split('\n').map((l) => l.trim()).where((l) => l.isNotEmpty && !l.startsWith('-----')).join());

void main() {
  late HttpServer server;
  late String fingerprint;
  final seenTokens = <String?>[];

  setUpAll(() async {
    // Throwaway certificate, made on first run (*.pem is git-ignored). openssl comes with Git for Windows.
    if (!File('test/fixtures/test-cert.pem').existsSync()) {
      Directory('test/fixtures').createSync(recursive: true);
      final r = await Process.run('openssl', [
        'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '3650', '-subj', '/CN=omnex-test',
        '-keyout', 'test/fixtures/test-key.pem', '-out', 'test/fixtures/test-cert.pem',
      ]);
      if (r.exitCode != 0) throw StateError('openssl is needed for this test: ${r.stderr}');
    }
    final cert = File('test/fixtures/test-cert.pem').readAsStringSync();
    fingerprint = fingerprintOf(derOf(cert));
    final ctx = SecurityContext()
      ..useCertificateChain('test/fixtures/test-cert.pem')
      ..usePrivateKey('test/fixtures/test-key.pem');
    server = await HttpServer.bindSecure(InternetAddress.loopbackIPv4, 0, ctx);
    server.listen((req) async {
      seenTokens.add(req.headers.value('authorization'));
      final res = req.response;
      switch (req.uri.path) {
        case '/v1/hello':
          res.headers.contentType = ContentType.json;
          res.write('{"name":"TEST-PC"}');
        case '/v1/control':
          res.statusCode = 400;
          res.headers.contentType = ContentType.json;
          res.write('{"error":"Unknown control."}');
        case '/v1/chat':
          res.headers.contentType = ContentType('text', 'event-stream');
          res.write('event: conversation\ndata: {"conversationId":"c1","streamId":"s1","messageId":"m1"}\n\n');
          res.write(':\n\n');
          res.write('data: {"event":"delta","data":{"text":"Hel"}}\n\n');
          res.write('data: {"event":"delta","data":{"text":"lo"}}\n\n');
          res.write('data: {"event":"finished","data":{"status":"complete","error":null,"usage":null}}\n\n');
      }
      await res.close();
    });
  });

  tearDownAll(() => server.close(force: true));

  LiveHost host(String fp) => LiveHost('TEST-PC', fp, server.port, 0, [(kind: 'wifi', ip: '127.0.0.1')]);

  test('connects only with the pinned certificate and sends the account token', () async {
    final good = LiveLink(host(fingerprint), () async => 'tok-123');
    expect(await good.connect(), isTrue);
    expect(seenTokens.last, 'Bearer tok-123');
    good.close();

    final wrong = LiveLink(host(fingerprint.replaceRange(0, 2, fingerprint.startsWith('00') ? '11' : '00')), () async => 'tok');
    expect(await wrong.connect(), isFalse);
    wrong.close();
  });

  test('streams a chat reply in order and surfaces PC errors', () async {
    final link = LiveLink(host(fingerprint), () async => 'tok');
    expect(await link.connect(), isTrue);
    final events = await link.chat({'providerId': 'mock', 'model': 'm', 'text': 'hi'}).toList();
    expect(events.map((e) => e['event']).toList(), ['conversation', 'delta', 'delta', 'finished']);
    expect(events.first['data']['conversationId'], 'c1');
    expect(events.where((e) => e['event'] == 'delta').map((e) => e['data']['text']).join(), 'Hello');
    await expectLater(link.post('/v1/control', {'type': 'nope'}), throwsA(isA<LiveError>().having((e) => e.message, 'message', 'Unknown control.')));
    link.close();
  });
}
