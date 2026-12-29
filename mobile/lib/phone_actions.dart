// Phone voice 9.5: Android intents for phone commands, and finding apps and contacts by a spoken name.
// Pure (tested in local_voice_test.dart); phone_bridge.dart sends the intents.
import 'voice_wake.dart' show normalizeSpeech, similarity;

/// One Android intent, as data.
class IntentSpec {
  final String action;
  final String? data;
  final Map<String, Object> extras;
  final String? package;
  const IntentSpec(this.action, {this.data, this.extras = const {}, this.package});

  Map<String, Object?> toJson() => {'action': action, 'data': data, 'extras': extras, 'package': package};
  @override
  String toString() => 'IntentSpec(${toJson()})';
}

const _alarm = 'android.intent.extra.alarm.';

/// A timer in the Clock app, started without opening it.
IntentSpec timerSpec(int seconds, String label) => IntentSpec('android.intent.action.SET_TIMER', extras: {
      '${_alarm}LENGTH': seconds.clamp(1, 86400),
      if (label.isNotEmpty) '${_alarm}MESSAGE': label,
      '${_alarm}SKIP_UI': true,
    });

IntentSpec alarmSpec(int hour, int minute, String label) => IntentSpec('android.intent.action.SET_ALARM', extras: {
      '${_alarm}HOUR': hour,
      '${_alarm}MINUTES': minute,
      if (label.isNotEmpty) '${_alarm}MESSAGE': label,
      '${_alarm}SKIP_UI': true,
    });

/// Music apps by the name people say.
const musicApps = {
  'spotify': 'com.spotify.music',
  'youtube music': 'com.google.android.apps.youtube.music',
  'youtube': 'com.google.android.youtube',
  'pandora': 'com.pandora.android',
  'apple music': 'com.apple.android.music',
  'amazon music': 'com.amazon.mp3',
  'soundcloud': 'com.soundcloud.android',
  'deezer': 'deezer.android.app',
  'tidal': 'com.aspiro.tidal',
};

/// "Play X" in the music app (Android's play-from-search).
IntentSpec playSpec(String query, String? app) => IntentSpec('android.media.action.MEDIA_PLAY_FROM_SEARCH',
    extras: {'query': query, 'android.intent.extra.focus': 'vnd.android.cursor.item/*'}, package: app == null ? null : musicApps[app]);

/// Turn-by-turn directions in Google Maps.
IntentSpec navigateSpec(String destination) => IntentSpec('android.intent.action.VIEW', data: 'google.navigation:q=${Uri.encodeComponent(destination)}', package: 'com.google.android.apps.maps');

/// The dialer with the number filled in (you press Call).
IntentSpec dialSpec(String number) => IntentSpec('android.intent.action.DIAL', data: 'tel:${cleanNumber(number)}');

/// The messages app with the text filled in (you press Send).
IntentSpec composeSpec(String number, String body) => IntentSpec('android.intent.action.SENDTO', data: 'smsto:${cleanNumber(number)}', extras: {'sms_body': body});

String cleanNumber(String n) => n.replaceAll(RegExp(r'[^0-9+*#]'), '');

/// A spoken phone number ("555 123 4567"), or null when it's a name.
String? spokenNumber(String who) {
  final d = cleanNumber(who);
  return d.length >= 3 && RegExp(r'^[0-9+*# -]+$').hasMatch(who.trim()) ? d : null;
}

// ---------------------------------------------------------------- apps

class AppEntry {
  final String label, package;
  const AppEntry(this.label, this.package);
}

/// The Omnex screens: "open notes" means Omnex's Notes on the PC, not an app called Notes.
const omnexPages = {'notes', 'tasks', 'chat', 'chats', 'settings', 'statistics', 'stats', 'voice', 'home', 'agents', 'code', 'browser', 'server', 'usage', 'dashboard', 'images', 'library', 'learn', 'docs', 'workflows'};

/// The installed app whose name sounds most like [spoken] (at least 0.8 alike), or null.
AppEntry? matchApp(String spoken, List<AppEntry> apps) {
  final want = normalizeSpeech(spoken).replaceAll(' ', '');
  if (want.isEmpty) return null;
  AppEntry? best;
  var score = 0.0;
  for (final a in apps) {
    final name = normalizeSpeech(a.label).replaceAll(' ', '');
    var s = similarity(want, name);
    // "maps" for "Google Maps", "photos" for "Google Photos".
    final words = normalizeSpeech(a.label).split(' ');
    if (words.length > 1) s = [s, similarity(want, words.last), similarity(want, words.skip(1).join())].reduce((x, y) => x > y ? x : y) - 0.01;
    if (s > score) {
      score = s;
      best = a;
    }
  }
  return score >= 0.8 ? best : null;
}

// ---------------------------------------------------------------- contacts

class ContactEntry {
  final String name, number;
  final String kind; // mobile, home, work…
  const ContactEntry(this.name, this.number, [this.kind = '']);
}

const _family = {
  'mom': ['mom', 'mum', 'mother', 'mommy', 'mama', 'ma'],
  'dad': ['dad', 'father', 'daddy', 'papa', 'pa'],
};

String _familyKey(String w) {
  for (final e in _family.entries) {
    if (e.value.contains(w)) return e.key;
  }
  return w;
}

/// The contacts that best match a spoken name: one when it's clear, several when two sound alike
/// (then Omnex asks which), none when nothing is close.
List<ContactEntry> matchContact(String spoken, List<ContactEntry> contacts) {
  final want = _familyKey(normalizeSpeech(spoken));
  if (want.isEmpty) return const [];
  final scored = <(double, ContactEntry)>[];
  for (final c in contacts) {
    final n = normalizeSpeech(c.name);
    final first = n.split(' ').first;
    final s = [similarity(want, _familyKey(n)), similarity(want, _familyKey(first)) - 0.02].reduce((a, b) => a > b ? a : b);
    if (s >= 0.8) scored.add((s, c));
  }
  if (scored.isEmpty) return const [];
  scored.sort((a, b) => b.$1.compareTo(a.$1));
  final top = scored.first.$1;
  final close = scored.where((x) => top - x.$1 < 0.03).map((x) => x.$2).toList();
  // The same person with several numbers is one choice (mobile first).
  final names = close.map((c) => c.name).toSet();
  if (names.length == 1) {
    close.sort((a, b) => (a.kind == 'mobile' ? 0 : 1).compareTo(b.kind == 'mobile' ? 0 : 1));
    return [close.first];
  }
  return close;
}

/// "dad I'll be home at 6" → (Dad, "I'll be home at 6"): the longest start (up to 3 words) that is a contact.
(ContactEntry, String)? splitRecipient(String rest, List<ContactEntry> contacts) {
  final words = rest.trim().split(RegExp(r'\s+'));
  for (var n = words.length > 3 ? 3 : words.length - 1; n >= 1; n--) {
    final found = matchContact(words.take(n).join(' '), contacts);
    if (found.length == 1) return (found.first, words.skip(n).join(' '));
  }
  return null;
}
