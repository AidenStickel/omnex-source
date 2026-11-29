// Live link (5.4): a direct, encrypted connection to the host PC over
// Tailscale or home Wi-Fi (src-tauri/src/link.rs). The PC uses a self-signed
// certificate; its SHA-256 fingerprint arrives through sync (setting
// `mobile.liveHost`) and is the only certificate this client accepts.
import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:crypto/crypto.dart';

/// Same format as link::fingerprint: lowercase hex pairs joined with ':'.
String fingerprintOf(List<int> der) => sha256.convert(der).bytes.map((b) => b.toRadixString(16).padLeft(2, '0')).join(':');

class LiveHost {
  final String name, fingerprint;
  final int port, updatedAt;
  final List<({String kind, String ip})> addresses;
  LiveHost(this.name, this.fingerprint, this.port, this.updatedAt, this.addresses);

  static LiveHost? parse(String? raw) {
    if (raw == null || raw.isEmpty) return null;
    try {
      final v = jsonDecode(raw) as Map<String, dynamic>;
      final fp = v['fingerprint'] as String?, port = v['port'] as int?;
      if (fp == null || port == null) return null;
      final list = [
        for (final a in (v['addresses'] as List? ?? const []))
          if (a is Map && a['ip'] is String) (kind: (a['kind'] ?? 'wifi') as String, ip: a['ip'] as String)
      ];
      // Tailscale first: it works away from home too.
      list.sort((a, b) => a.kind == b.kind ? 0 : (a.kind == 'tailscale' ? -1 : 1));
      return LiveHost((v['name'] ?? 'PC') as String, fp, port, (v['updatedAt'] ?? 0) as int, list);
    } catch (_) {
      return null;
    }
  }
}

/// One server-sent event.
class SseEvent {
  final String event;
  final String data;
  SseEvent(this.event, this.data);
}

/// Splits an SSE byte stream into events (comments and keep-alives dropped).
Stream<SseEvent> parseSse(Stream<String> lines) async* {
  var event = 'message';
  final data = <String>[];
  await for (final line in lines) {
    if (line.isEmpty) {
      if (data.isNotEmpty) yield SseEvent(event, data.join('\n'));
      event = 'message';
      data.clear();
    } else if (line.startsWith(':')) {
      continue;
    } else if (line.startsWith('event:')) {
      event = line.substring(6).trim();
    } else if (line.startsWith('data:')) {
      data.add(line.substring(5).startsWith(' ') ? line.substring(6) : line.substring(5));
    }
  }
  if (data.isNotEmpty) yield SseEvent(event, data.join('\n'));
}

class LiveError implements Exception {
  final String message;
  LiveError(this.message);
  @override
  String toString() => message;
}

class LiveLink {
  final LiveHost host;
  final Future<String?> Function() token;
  late final HttpClient _http;
  String? base;

  LiveLink(this.host, this.token) {
    _http = HttpClient(context: SecurityContext(withTrustedRoots: false))
      ..connectionTimeout = const Duration(seconds: 4)
      ..badCertificateCallback = (cert, h, p) => fingerprintOf(cert.der) == host.fingerprint;
  }

  void close() => _http.close(force: true);

  /// Tries each published address and keeps the first that answers.
  Future<bool> connect() async {
    for (final a in host.addresses) {
      final b = 'https://${a.ip.contains(':') ? '[${a.ip}]' : a.ip}:${host.port}';
      try {
        await _get('$b/v1/hello').timeout(const Duration(seconds: 5));
        base = b;
        return true;
      } catch (_) {}
    }
    base = null;
    return false;
  }

  Future<HttpClientRequest> _open(String method, String url) async {
    final req = await _http.openUrl(method, Uri.parse(url));
    final t = await token();
    if (t != null) req.headers.set(HttpHeaders.authorizationHeader, 'Bearer $t');
    return req;
  }

  Future<dynamic> _read(HttpClientResponse res) async {
    final body = await res.transform(utf8.decoder).join();
    if (res.statusCode >= 400) {
      String msg = body;
      try {
        msg = (jsonDecode(body) as Map)['error'] as String? ?? body;
      } catch (_) {}
      throw LiveError(msg.isEmpty ? 'Your PC answered ${res.statusCode}.' : msg);
    }
    return body.isEmpty ? null : jsonDecode(body);
  }

  Future<dynamic> _get(String url) async => _read(await (await _open('GET', url)).close());

  Future<dynamic> get(String path) {
    if (base == null) throw LiveError('Not connected to your PC.');
    return _get('$base$path').timeout(const Duration(seconds: 20));
  }

  Future<dynamic> post(String path, Object body) async {
    if (base == null) throw LiveError('Not connected to your PC.');
    final req = await _open('POST', '$base$path');
    req.headers.contentType = ContentType.json;
    req.write(jsonEncode(body));
    return _read(await req.close()).timeout(const Duration(seconds: 60));
  }

  /// Streams a chat reply. Yields decoded events: first
  /// {event: conversation, data: {conversationId, streamId, messageId}},
  /// then {event: delta, data: {text}} … {event: finished, data: {...}}.
  Stream<Map<String, dynamic>> chat(Map<String, dynamic> body) async* {
    if (base == null) throw LiveError('Not connected to your PC.');
    final req = await _open('POST', '$base/v1/chat');
    req.headers.contentType = ContentType.json;
    req.headers.set(HttpHeaders.acceptHeader, 'text/event-stream');
    req.write(jsonEncode(body));
    final res = await req.close();
    if (res.statusCode >= 400) {
      await _read(res);
      return;
    }
    final lines = res.transform(utf8.decoder).transform(const LineSplitter());
    await for (final e in parseSse(lines)) {
      final d = jsonDecode(e.data);
      if (e.event == 'conversation') {
        yield {'event': 'conversation', 'data': d};
      } else if (d is Map<String, dynamic>) {
        yield d;
        if (d['event'] == 'finished') return;
      }
    }
  }
}
