import 'package:flutter_test/flutter_test.dart';
import 'package:omnex_mobile/theme.dart';
import 'package:omnex_mobile/updates.dart';

void main() {
  test('versions compare numerically', () {
    expect(newer('5.10.0', '5.4.0'), isTrue);
    expect(newer('v5.5.0', '5.4.0'), isTrue);
    expect(newer('5.4.0', '5.4.0'), isFalse);
    expect(newer('5.2.0', '5.4.0'), isFalse);
    expect(newer('5.5.0+3', '5.5.0'), isFalse);
  });

  test('release JSON finds the phone APK and its checksum', () {
    final r = Release.parse({
      'tag_name': 'v5.5.0',
      'body': 'notes',
      'assets': [
        {'name': 'Omnex_5.5.0_x64-setup.exe', 'browser_download_url': 'https://x/setup.exe'},
        {'name': 'Omnex-Mobile.apk', 'browser_download_url': 'https://x/Omnex-Mobile.apk', 'size': 55000000, 'digest': 'sha256:abc123'},
      ],
    })!;
    expect(r.version, '5.5.0');
    expect(r.url, 'https://x/Omnex-Mobile.apk');
    expect(r.sha256, 'abc123');
    expect(Release.parse({'tag_name': 'v1', 'assets': []}), isNull);
  });

  test('only recent devices on older versions count as behind', () {
    final now = DateTime.now().millisecondsSinceEpoch;
    final all = [
      FleetDevice('me', 'Phone', 'android', '5.5.0', now, true),
      FleetDevice('pc', 'PC', 'windows', '5.4.0', now, false),
      FleetDevice('mac', 'Mac', 'mac', '5.5.0', now, false),
      FleetDevice('old', 'Old laptop', 'windows', '4.0.0', now - 60 * 86400000, false),
    ];
    expect(Updates.behind(all, '5.5.0').map((d) => d.id), ['pc']);
  });

  test('new looks 1-3 are available on the phone', () {
    expect(paletteFor('mica').name, 'Mica Violet');
    expect(paletteFor('graphite').name, 'Graphite Pro');
    expect(paletteFor('sand').brightness.name, 'light');
    expect(platformLabel('android'), 'Android phone');
  });
}

// 5.6 built-in notifications
void notifyTests() {}
