// 5.5: update Omnex Mobile from inside the app, and keep every device on the
// same version.
// - Checks the latest Omnex release on GitHub for Omnex-Mobile.apk.
// - Downloads it with progress, checks its SHA-256 when GitHub publishes one,
//   then opens Android's installer (Android always asks you to confirm).
// - Publishes this phone's version as synced setting fleet.device.<id>, reads
//   fleet.updateRequest from other devices, and can ask every device to update.
import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:crypto/crypto.dart';
import 'package:open_filex/open_filex.dart';
import 'package:package_info_plus/package_info_plus.dart';
import 'package:path_provider/path_provider.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'omnex_api.dart';

const releasesApi = 'https://api.github.com/repos/AidenStickel/Omnex/releases/latest';
const apkName = 'Omnex-Mobile.apk';

/// Numeric dotted-version compare: newer('5.10.0', '5.4.0') == true.
bool newer(String a, String b) {
  List<int> p(String s) => s.replaceFirst(RegExp(r'^v'), '').split(RegExp(r'[.+-]')).take(3).map((x) => int.tryParse(x) ?? 0).toList();
  final x = p(a), y = p(b);
  for (var i = 0; i < 3; i++) {
    final xi = i < x.length ? x[i] : 0, yi = i < y.length ? y[i] : 0;
    if (xi != yi) return xi > yi;
  }
  return false;
}

class Release {
  final String version, url;
  final int size;
  final String? sha256, notes;
  Release(this.version, this.url, this.size, this.sha256, this.notes);

  /// Parses GitHub's "latest release" JSON; null when it has no phone app.
  static Release? parse(Map<String, dynamic> j) {
    final tag = (j['tag_name'] ?? '') as String;
    for (final a in (j['assets'] as List? ?? const [])) {
      if (a is Map && a['name'] == apkName && a['browser_download_url'] is String) {
        final digest = a['digest'] as String?;
        return Release(tag.replaceFirst(RegExp(r'^v'), ''), a['browser_download_url'] as String, (a['size'] ?? 0) as int,
            digest != null && digest.startsWith('sha256:') ? digest.substring(7) : null, j['body'] as String?);
      }
    }
    return null;
  }
}

class FleetDevice {
  final String id, name, platform, version;
  final int at;
  final bool me;
  FleetDevice(this.id, this.name, this.platform, this.version, this.at, this.me);
}

class UpdateRequest {
  final String version, fromName;
  final int at;
  final List<String> targets;
  UpdateRequest(this.version, this.fromName, this.at, this.targets);
}

String platformLabel(String p) => const {'windows': 'Windows', 'mac': 'Mac', 'android': 'Android phone', 'linux': 'Linux'}[p] ?? p;

class Updates {
  static Future<String> currentVersion() async => (await PackageInfo.fromPlatform()).version;

  static Future<Release?> latest() async {
    final c = HttpClient()..connectionTimeout = const Duration(seconds: 10);
    try {
      final req = await c.getUrl(Uri.parse(releasesApi));
      req.headers.set(HttpHeaders.acceptHeader, 'application/vnd.github+json');
      req.headers.set(HttpHeaders.userAgentHeader, 'OmnexMobile');
      final res = await req.close().timeout(const Duration(seconds: 20));
      final body = await res.transform(utf8.decoder).join();
      if (res.statusCode != 200) throw HttpException("GitHub answered ${res.statusCode}");
      return Release.parse(jsonDecode(body) as Map<String, dynamic>);
    } finally {
      c.close();
    }
  }

  /// Downloads the APK (reporting progress 0..1), verifies it, opens the installer.
  static Future<void> install(Release r, void Function(double) progress) async {
    final dir = await getTemporaryDirectory();
    final file = File('${dir.path}/Omnex-Mobile-${r.version}.apk');
    final c = HttpClient();
    try {
      final req = await c.getUrl(Uri.parse(r.url));
      req.headers.set(HttpHeaders.userAgentHeader, 'OmnexMobile');
      final res = await req.close();
      if (res.statusCode != 200) throw HttpException('Download failed (${res.statusCode}).');
      final total = res.contentLength > 0 ? res.contentLength : r.size;
      final sink = file.openWrite();
      var got = 0;
      final hasher = AccumulatorSink<Digest>();
      final hash = sha256.startChunkedConversion(hasher);
      await for (final chunk in res) {
        sink.add(chunk);
        hash.add(chunk);
        got += chunk.length;
        if (total > 0) progress(got / total);
      }
      await sink.close();
      hash.close();
      final sum = hasher.events.single.toString();
      if (r.sha256 != null && sum != r.sha256) {
        await file.delete();
        throw StateError("The download didn't match GitHub's checksum, so it wasn't installed.");
      }
    } finally {
      c.close();
    }
    final res = await OpenFilex.open(file.path, type: 'application/vnd.android.package-archive');
    if (res.type != ResultType.done) {
      throw StateError(res.message.isEmpty ? "Android couldn't open the installer. Allow Omnex to install apps when asked." : res.message);
    }
  }

  // ------------------------------------------------------------ fleet

  static Future<String> deviceName() async => (await SharedPreferences.getInstance()).getString('device.name') ?? 'Android phone';

  static Future<void> setDeviceName(String n) async => (await SharedPreferences.getInstance()).setString('device.name', n.trim().isEmpty ? 'Android phone' : n.trim());

  /// Writes this phone's version so other devices can see it.
  static Future<void> publish(OmnexApi api) async {
    final id = await api.deviceId();
    await api.pushSetting('fleet.device.$id', jsonEncode({'name': await deviceName(), 'platform': 'android', 'version': await currentVersion(), 'at': DateTime.now().millisecondsSinceEpoch}));
  }

  static Future<(List<FleetDevice>, UpdateRequest?)> fleet(OmnexApi api) async {
    final me = await api.deviceId();
    final rows = await api.settingsWithPrefix('fleet.');
    final devices = <FleetDevice>[];
    UpdateRequest? req;
    rows.forEach((k, v) {
      try {
        final d = jsonDecode(v) as Map<String, dynamic>;
        if (k == 'fleet.updateRequest') {
          req = UpdateRequest((d['version'] ?? '') as String, (d['fromName'] ?? 'another device') as String, (d['at'] ?? 0) as int,
              [for (final t in (d['targets'] as List? ?? const [])) t.toString()]);
        } else if (k.startsWith('fleet.device.')) {
          final id = k.substring('fleet.device.'.length);
          devices.add(FleetDevice(id, (d['name'] ?? 'Device') as String, (d['platform'] ?? '') as String, (d['version'] ?? '?') as String, (d['at'] ?? 0) as int, id == me));
        }
      } catch (_) {}
    });
    devices.sort((a, b) => a.me ? -1 : (b.me ? 1 : b.at.compareTo(a.at)));
    return (devices, req);
  }

  /// Devices seen in the last 30 days that run an older version than [version].
  static List<FleetDevice> behind(List<FleetDevice> all, String version) =>
      all.where((d) => !d.me && DateTime.now().millisecondsSinceEpoch - d.at < 30 * 86400000 && newer(version, d.version)).toList();

  static Future<void> requestUpdate(OmnexApi api, String version, List<String> targets) async {
    final me = await api.deviceId();
    await api.pushSetting(
        'fleet.updateRequest',
        jsonEncode({'version': version, 'from': me, 'fromName': await deviceName(), 'at': DateTime.now().millisecondsSinceEpoch, 'targets': targets}));
  }
}

/// Minimal sink to collect the chunked SHA-256 result.
class AccumulatorSink<T> implements Sink<T> {
  final events = <T>[];
  @override
  void add(T event) => events.add(event);
  @override
  void close() {}
}
