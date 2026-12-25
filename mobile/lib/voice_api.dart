// Phone voice update: talking to the PC's /v1/voice and /v1/pair (src-tauri/src/phone_voice.rs,
// phone_pair.rs). Pure parsing here is tested in voice_test.dart; the HTTP calls need a PC.
import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'live_link.dart';
import 'secure_session.dart';

/// Something the PC wants the phone to do itself (a timer).
class PhoneAction {
  final String kind;
  final Map<String, dynamic> data;
  const PhoneAction(this.kind, this.data);
  int get seconds => (data['seconds'] as num?)?.toInt() ?? 0;
  String get label => (data['label'] ?? '') as String;
}

class VoiceReply {
  final String heard, status, reply, via;
  final List<String> actions;
  final List<PhoneAction> phoneActions;
  final String? confirmId;
  final Uint8List? audio;
  final String? audioMime;
  /// 'main' (the owner's voice), 'fast' (Kokoro twin) or null (no audio).
  final String? voice;
  final Map<String, int> timings;

  const VoiceReply({
    this.heard = '',
    this.status = 'done',
    this.reply = '',
    this.via = '',
    this.actions = const [],
    this.phoneActions = const [],
    this.confirmId,
    this.audio,
    this.audioMime,
    this.voice,
    this.timings = const {},
  });

  factory VoiceReply.error(String message) => VoiceReply(status: 'error', reply: message);

  static VoiceReply parse(dynamic v) {
    if (v is! Map) return VoiceReply.error('Your PC sent an answer this phone did not understand.');
    Uint8List? audio;
    final a = v['audio'];
    if (a is String && a.isNotEmpty) {
      try {
        audio = base64Decode(a);
      } catch (_) {}
    }
    final t = v['timings'];
    return VoiceReply(
      heard: (v['heard'] ?? '') as String,
      status: (v['status'] ?? 'done') as String,
      reply: (v['reply'] ?? '') as String,
      via: (v['via'] ?? '') as String,
      actions: [for (final x in (v['actions'] as List? ?? const [])) if (x is String) x],
      phoneActions: [
        for (final x in (v['phoneActions'] as List? ?? const []))
          if (x is Map && x['kind'] is String) PhoneAction(x['kind'] as String, Map<String, dynamic>.from(x))
      ],
      confirmId: v['confirmId'] as String?,
      audio: audio,
      audioMime: v['audioMime'] as String?,
      voice: v['voice'] as String?,
      timings: {
        if (t is Map)
          for (final e in t.entries)
            if (e.value is num) e.key.toString(): (e.value as num).toInt()
      },
    );
  }

  String get voiceLabel => switch (voice) { 'main' => 'Main voice', 'fast' => 'Fast voice', _ => 'No voice' };
}

/// The request body for one turn.
Map<String, dynamic> voiceRequest({Uint8List? wav, String? text, String? confirmId, bool? yes, String voice = 'main'}) => {
      if (wav != null) 'audio': base64Encode(wav),
      'text': ?text,
      'confirmId': ?confirmId,
      'yes': ?yes,
      'voice': voice,
    };

/// What to say when the PC can't be reached (spoken in the phone's own voice).
String unreachableMessage(Object e) {
  if (e is LiveError && e.message.contains('Not connected')) {
    return "Your PC isn't reachable right now. Check that it's on and that Tailscale or the same Wi-Fi is on, then tap the mic to try again.";
  }
  if (isTransportError(e)) return "I couldn't reach your PC. Tap the mic to try again.";
  final m = e is LiveError ? e.message : e.toString();
  return m.length > 200 ? '${m.substring(0, 200)}…' : m;
}

// ---------------------------------------------------------------- pairing without the sync server

class PairedPc {
  final String name, ip, fingerprint, token, check;
  final int port;
  const PairedPc({required this.name, required this.ip, required this.port, required this.fingerprint, required this.token, this.check = ''});

  Map<String, dynamic> toJson() => {'name': name, 'ip': ip, 'port': port, 'fingerprint': fingerprint, 'token': token, 'check': check};

  static PairedPc? fromJson(String? raw) {
    if (raw == null || raw.isEmpty) return null;
    try {
      final v = jsonDecode(raw) as Map<String, dynamic>;
      if (v['token'] is! String || v['fingerprint'] is! String || v['ip'] is! String || v['port'] is! int) return null;
      return PairedPc(name: (v['name'] ?? 'PC') as String, ip: v['ip'] as String, port: v['port'] as int, fingerprint: v['fingerprint'] as String, token: v['token'] as String, check: (v['check'] ?? '') as String);
    } catch (_) {
      return null;
    }
  }

  /// As a live-link host (the paired address first; [synced] adds the PC's other addresses).
  LiveHost asHost({LiveHost? synced}) {
    final more = synced != null && synced.fingerprint == fingerprint ? synced.addresses.where((a) => a.ip != ip) : const <({String kind, String ip})>[];
    return LiveHost(name, fingerprint, synced?.fingerprint == fingerprint ? synced!.port : port, 0, [(kind: ip.startsWith('100.') ? 'tailscale' : 'wifi', ip: ip), ...more], wake: synced?.wake);
  }
}

/// The 4-byte check both screens show ("AB:CD:EF:12"), same as phone_pair::check_of.
String checkOf(String fingerprint) => fingerprint.split(':').take(4).join(':').toUpperCase();

/// "192.168.1.20", "100.64.1.2:20130" or "[fd7a::1]:20130" → (host, port).
({String host, int port})? parseAddress(String s, {int defaultPort = 20130}) {
  final t = s.trim().replaceFirst(RegExp(r'^https?://'), '').replaceFirst(RegExp(r'/.*$'), '');
  if (t.isEmpty) return null;
  final v6 = RegExp(r'^\[([0-9a-fA-F:]+)\](?::(\d+))?$').firstMatch(t);
  if (v6 != null) return (host: v6.group(1)!, port: int.tryParse(v6.group(2) ?? '') ?? defaultPort);
  final parts = t.split(':');
  if (parts.length > 2) return InternetAddress.tryParse(t) != null ? (host: t, port: defaultPort) : null;
  final host = parts[0];
  final port = parts.length == 2 ? int.tryParse(parts[1]) : defaultPort;
  if (port == null || port < 1 || port > 65535) return null;
  if (!RegExp(r'^[A-Za-z0-9.\-]+$').hasMatch(host)) return null;
  return (host: host, port: port);
}

class PairStore {
  static const key = 'omnex.pairedPc';
  final KeyValueStore store;
  PairStore({KeyValueStore? store}) : store = store ?? SecureKeyStore();

  Future<PairedPc?> load() async {
    try {
      return PairedPc.fromJson(await store.read(key));
    } catch (_) {
      return null;
    }
  }

  Future<void> save(PairedPc p) => store.write(key, jsonEncode(p.toJson()));
  Future<void> forget() => store.delete(key);
}

/// Pairs with the 6-digit code the PC shows. The PC's certificate is learned here (the reply also
/// names it, and both screens show the same 4-byte check), then pinned for every later request.
Future<PairedPc> pairWithPc(String address, String code, {String name = 'Phone'}) async {
  final a = parseAddress(address);
  if (a == null) throw LiveError('Type your PC\'s address as shown on the PC, like 100.101.102.103.');
  String? seen;
  final http = HttpClient(context: SecurityContext(withTrustedRoots: false))
    ..connectionTimeout = const Duration(seconds: 6)
    ..badCertificateCallback = (cert, h, p) {
      seen = fingerprintOf(cert.der);
      return true;
    };
  try {
    final host = a.host.contains(':') ? '[${a.host}]' : a.host;
    final req = await http.postUrl(Uri.parse('https://$host:${a.port}/v1/pair')).timeout(const Duration(seconds: 8));
    req.headers.contentType = ContentType.json;
    req.write(jsonEncode({'code': code.replaceAll(RegExp(r'\D'), ''), 'name': name}));
    final res = await req.close().timeout(const Duration(seconds: 15));
    final body = await res.transform(utf8.decoder).join();
    final v = parsePairReply(res.statusCode, body, seen);
    return PairedPc(name: v.pc, ip: a.host, port: a.port, fingerprint: v.fingerprint, token: v.token, check: checkOf(v.fingerprint));
  } on LiveError {
    rethrow;
  } catch (e) {
    throw LiveError(describeLinkError(e));
  } finally {
    http.close(force: true);
  }
}

/// Checks the PC's pairing answer. [seen]: the certificate this phone actually saw.
({String token, String fingerprint, String pc}) parsePairReply(int status, String body, String? seen) {
  Map? v;
  try {
    v = jsonDecode(body) as Map?;
  } catch (_) {}
  if (status >= 400) throw LiveError((v?['error'] as String?) ?? 'Your PC answered $status.');
  final token = v?['token'], fp = v?['fingerprint'];
  if (token is! String || token.length < 32 || fp is! String) throw LiveError('Your PC sent a pairing answer this phone did not understand. Update Omnex on the PC.');
  if (seen != null && seen != fp) throw LiveError("The PC's certificate doesn't match its answer, so this phone didn't pair. Try again on your home Wi-Fi or Tailscale.");
  return (token: token, fingerprint: fp, pc: (v?['pc'] ?? 'PC') as String);
}
