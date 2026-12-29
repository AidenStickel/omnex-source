// N206 Home AI on every device: the phone's half. The wait line for the home AI's queue, waking the
// PC with a wake-on-LAN packet (same Wi-Fi only: mobile data can't reach it), and when a lost
// connection can still fetch the finished answer from the chat (src-tauri/src/home_queue.rs).
import 'dart:io';

import 'live_link.dart';

/// "Waiting for the home AI: 2 ahead of you, about 1 min." from a `queue` event's data.
String queueLine(Map<String, dynamic>? d) {
  const head = 'Waiting for the home AI';
  if (d == null) return '$head.';
  final pos = (d['position'] as num?)?.toInt() ?? 0;
  final ahead = (d['ahead'] as num?)?.toInt() ?? pos;
  final secs = (d['waitSeconds'] as num?)?.toInt();
  final where = pos <= 1 ? 'next in line' : '$ahead ahead of you';
  if (secs == null || secs <= 0) return '$head: $where.';
  final wait = secs < 60 ? '$secs s' : '${(secs / 60).round()} min';
  return '$head: $where, about $wait.';
}

/// The wake-on-LAN packet: six 0xFF bytes, then the card address sixteen times.
List<int> magicPacket(String mac) {
  final hex = mac.replaceAll(RegExp(r'[^0-9A-Fa-f]'), '');
  if (hex.length != 12 || !RegExp(r'^[0-9A-Fa-f:-]+$').hasMatch(mac) || RegExp(r'^0+$').hasMatch(hex)) {
    throw FormatException('Not a network card address: $mac');
  }
  final bytes = [for (var i = 0; i < 12; i += 2) int.parse(hex.substring(i, i + 2), radix: 16)];
  return [for (var i = 0; i < 6; i++) 0xFF, for (var i = 0; i < 16; i++) ...bytes];
}

/// Where the packet goes: the home network's broadcast address, then everyone on this network.
List<String> wakeTargets(WakeInfo w) => {if (w.broadcast.isNotEmpty) w.broadcast, '255.255.255.255'}.toList();

/// Sends the wake packet (UDP port 9). Works when the phone is on the PC's Wi-Fi and the PC allows
/// wake-on-LAN (a setting on the PC's network card, sometimes also in its BIOS).
Future<void> wakePc(WakeInfo w) async {
  final packet = magicPacket(w.mac);
  final s = await RawDatagramSocket.bind(InternetAddress.anyIPv4, 0);
  try {
    s.broadcastEnabled = true;
    for (final t in wakeTargets(w)) {
      final a = InternetAddress.tryParse(t);
      if (a != null) s.send(packet, a, 9);
    }
  } finally {
    s.close();
  }
}

/// After the connection dropped mid-answer: the PC has the question (we know the chat and the
/// answer's id) and keeps answering, so the phone can fetch the answer from the chat.
bool canRecover(String? conversationId, String? messageId, Object error) => conversationId != null && messageId != null && error is! LiveError;
