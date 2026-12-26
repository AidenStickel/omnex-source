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

/// N206: how to wake the PC from the same Wi-Fi (its network card address and broadcast address).
class WakeInfo {
  final String mac, broadcast;
  const WakeInfo(this.mac, this.broadcast);
}

class LiveHost {
  final String name, fingerprint;
  final int port, updatedAt;
  final List<({String kind, String ip})> addresses;
  /// N206: null when the PC didn't publish it (older Omnex, or no network card found).
  final WakeInfo? wake;
  LiveHost(this.name, this.fingerprint, this.port, this.updatedAt, this.addresses, {this.wake});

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
      final w = v['wake'];
      final wake = w is Map && w['mac'] is String ? WakeInfo(w['mac'] as String, w['broadcast'] is String ? w['broadcast'] as String : '') : null;
      return LiveHost((v['name'] ?? 'PC') as String, fp, port, (v['updatedAt'] ?? 0) as int, list, wake: wake);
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
  /// The PC's HTTP status, when it answered with an error (404: an older PC without the route).
  final int? status;
  LiveError(this.message, {this.status});
  @override
  String toString() => message;
}

/// 5.12: the phone couldn't open a connection to the PC, so nothing reached it
/// (safe to send the same request through the sync server instead).
class LiveUnreachable implements Exception {
  final Object cause;
  LiveUnreachable(this.cause);
  @override
  String toString() => 'SocketException: ${describeLinkError(cause)}';
}

/// 5.12: true for network failures (socket, TLS, timeout) that mean the live link dropped.
bool isTransportError(Object e) =>
    e is LiveUnreachable || e is SocketException || e is TlsException || e is TimeoutException || e is HttpException;

/// 5.12: plain words for why the live link failed (shown in the Connection sheet).
String describeLinkError(Object e) {
  if (e is LiveUnreachable) return describeLinkError(e.cause);
  if (e is TlsException) {
    return "Your PC's link certificate doesn't match the one this phone knows. If the PC made a new one, wait a minute for it to sync.";
  }
  if (e is TimeoutException) return 'Your PC took too long to answer.';
  if (e is SocketException) return "Couldn't reach your PC at this address. Is it on, and is Tailscale or the same Wi-Fi on?";
  if (e is LiveError) return e.message;
  return e.toString();
}

/// 5.12: the first PC version that has each live-link route (older PCs answer 404).
const featureSince = {'/v1/code': '5.10.0', '/v1/chrome': '5.11.0'};

/// Numeric dotted-version compare: true when [a] is older than [b].
bool versionBelow(String a, String b) {
  List<int> p(String s) => s.replaceFirst(RegExp(r'^v'), '').split(RegExp(r'[.+-]')).take(3).map((x) => int.tryParse(x) ?? 0).toList();
  final x = p(a), y = p(b);
  for (var i = 0; i < 3; i++) {
    final xi = i < x.length ? x[i] : 0, yi = i < y.length ? y[i] : 0;
    if (xi != yi) return xi < yi;
  }
  return false;
}

class LiveLink {
  final LiveHost host;
  final Future<String?> Function() token;
  late final HttpClient _http;
  /// 5.12: actions (POSTs) never reuse a pooled connection, so a failure to connect
  /// reliably means the PC got nothing (see [LiveUnreachable]).
  late final HttpClient _once;
  String? base;
  /// 5.12: the PC's Omnex version from /v1/hello (empty until connected).
  String pcVersion = '';
  /// 5.12: why the last connect failed, by address.
  final Map<String, String> lastErrors = {};
  /// 5.12: the kind ('tailscale' or 'wifi') of the address in use.
  String? kind;

  /// N206: this phone's device id, sent so the home AI's per-device limits apply to it.
  final Future<String?> Function()? device;

  LiveLink(this.host, this.token, {this.device}) {
    HttpClient pinned() => HttpClient(context: SecurityContext(withTrustedRoots: false))
      ..connectionTimeout = const Duration(seconds: 4)
      ..badCertificateCallback = (cert, h, p) => fingerprintOf(cert.der) == host.fingerprint;
    _http = pinned();
    _once = pinned();
  }

  void close() {
    _http.close(force: true);
    _once.close(force: true);
  }

  /// Tries each published address and keeps the first that answers.
  Future<bool> connect() async {
    for (final a in host.addresses) {
      final b = 'https://${a.ip.contains(':') ? '[${a.ip}]' : a.ip}:${host.port}';
      try {
        final hello = await _get('$b/v1/hello').timeout(const Duration(seconds: 5));
        pcVersion = hello is Map && hello['version'] is String ? hello['version'] as String : '';
        lastErrors.remove(a.ip);
        base = b;
        kind = a.kind;
        return true;
      } catch (e) {
        lastErrors[a.ip] = describeLinkError(e);
      }
    }
    drop();
    return false;
  }

  /// 5.12: re-checks the address in use with a quick /v1/hello, and reconnects when it stopped answering.
  Future<bool> check() async {
    final b = base;
    if (b != null) {
      try {
        await _get('$b/v1/hello').timeout(const Duration(seconds: 5));
        return true;
      } catch (_) {}
    }
    return connect();
  }

  /// 5.12: forgets the address in use after a network failure.
  void drop() {
    base = null;
    kind = null;
  }

  /// 5.12: a clear message when the PC runs an Omnex older than the feature at [path].
  void _requireFeature(String path) {
    final since = featureSince[path];
    if (since != null && pcVersion.isNotEmpty && versionBelow(pcVersion, since)) {
      throw LiveError('Update Omnex on your PC to use this. It needs $since or newer; your PC has $pcVersion.');
    }
  }

  /// Opens the request; a failure here means nothing reached the PC.
  Future<HttpClientRequest> _connect(String method, String url) async {
    final HttpClientRequest req;
    try {
      req = await _once.openUrl(method, Uri.parse(url));
    } catch (e) {
      throw LiveUnreachable(e);
    }
    req.persistentConnection = false; // a fresh connection every time (see _once)
    final t = await token();
    if (t != null) req.headers.set(HttpHeaders.authorizationHeader, 'Bearer $t');
    final d = await device?.call();
    if (d != null && d.isNotEmpty) req.headers.set('x-omnex-device', d);
    return req;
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
      throw LiveError(msg.isEmpty ? 'Your PC answered ${res.statusCode}.' : msg, status: res.statusCode);
    }
    return body.isEmpty ? null : jsonDecode(body);
  }

  Future<dynamic> _get(String url) async => _read(await (await _open('GET', url)).close());

  Future<dynamic> get(String path) {
    if (base == null) throw LiveError('Not connected to your PC.');
    return _get('$base$path').timeout(const Duration(seconds: 20));
  }

  /// 5.12: [timeout] covers the whole request: connecting, the PC's work and the answer.
  Future<dynamic> post(String path, Object body, {Duration timeout = const Duration(seconds: 60)}) async {
    if (base == null) throw LiveError('Not connected to your PC.');
    _requireFeature(path);
    final req = await _connect('POST', '$base$path');
    Future<dynamic> run() async {
      req.headers.contentType = ContentType.json;
      req.write(jsonEncode(body));
      return _read(await req.close());
    }

    return run().timeout(timeout);
  }

  /// Phone companion: raw bytes (a camera picture) on the pooled connection, so a stream of pictures doesn't open a
  /// new TLS connection each time. [timeout] covers the whole request.
  Future<dynamic> postBytes(String path, List<int> bytes, String contentType, {Map<String, String> headers = const {}, Duration timeout = const Duration(seconds: 8)}) async {
    if (base == null) throw LiveError('Not connected to your PC.');
    Future<dynamic> run() async {
      final HttpClientRequest req;
      try {
        req = await _open('POST', '$base$path');
      } catch (e) {
        throw LiveUnreachable(e);
      }
      req.headers.contentType = ContentType.parse(contentType);
      headers.forEach(req.headers.set);
      req.contentLength = bytes.length;
      req.add(bytes);
      return _read(await req.close());
    }

    return run().timeout(timeout);
  }

  /// Phone voice 9.5: server-sent events from a POST (the streamed voice reply). [idle] ends it when
  /// nothing arrives for that long.
  Stream<SseEvent> stream(String path, Object body, {Duration open = const Duration(seconds: 75), Duration idle = const Duration(seconds: 30)}) async* {
    if (base == null) throw LiveError('Not connected to your PC.');
    final req = await _connect('POST', '$base$path');
    req.headers.contentType = ContentType.json;
    req.headers.set(HttpHeaders.acceptHeader, 'text/event-stream');
    req.write(jsonEncode(body));
    final res = await req.close().timeout(open);
    if (res.statusCode >= 400) {
      await _read(res);
      return;
    }
    final lines = res.transform(utf8.decoder).transform(const LineSplitter()).timeout(idle, onTimeout: (sink) {
      sink.addError(TimeoutException('Your PC stopped answering.'));
      sink.close();
    });
    yield* parseSse(lines);
  }

  /// Streams a chat reply. Yields decoded events: first
  /// {event: conversation, data: {conversationId, streamId, messageId}},
  /// then {event: delta, data: {text}} … {event: finished, data: {...}}.
  /// 5.12: [idle] ends the stream with a TimeoutException when no line arrives for that long
  /// (the PC sends a keep-alive every 15 seconds).
  Stream<Map<String, dynamic>> chat(Map<String, dynamic> body, {Duration idle = const Duration(seconds: 45)}) async* {
    if (base == null) throw LiveError('Not connected to your PC.');
    final req = await _connect('POST', '$base/v1/chat');
    req.headers.contentType = ContentType.json;
    req.headers.set(HttpHeaders.acceptHeader, 'text/event-stream');
    req.write(jsonEncode(body));
    // Web research runs before the first byte, so waiting for the reply to start may take longer.
    final res = await req.close().timeout(const Duration(minutes: 3));
    if (res.statusCode >= 400) {
      await _read(res);
      return;
    }
    final lines = res.transform(utf8.decoder).transform(const LineSplitter()).timeout(idle, onTimeout: (sink) {
      sink.addError(TimeoutException('Your PC stopped answering.'));
      sink.close();
    });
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
