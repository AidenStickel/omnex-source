// CRT Bot's check-in from the PC (GET /v1/companion, src-tauri/src/companion/phone.rs), or the short version in the
// synced PC status when the live link is down. Pure: which clip mirrors what he does at home, the widget's picture
// and lines, and which alerts are new. Tests: test/companion_test.dart.

/// The moods the PC knows (src/lib/companion/emotions.ts).
const moods = [
  'sad', 'angry', 'annoyed', 'bored', 'tired', 'scared', 'embarrassed', 'jealous', 'lonely', //
  'joyful', 'proud', 'excited', 'loving', 'relieved', 'silly', 'confident', 'grateful', //
  'curious', 'confused', 'focused', 'suspicious', 'determined', 'nervous', //
  'sarcastic', 'smug', 'shy', 'nostalgic', 'sleepygrumpy', 'hyper',
];

String moodWord(String? emo) => switch (emo) {
      'sleepygrumpy' => 'sleepy and grumpy',
      null || '' => '',
      _ => emo,
    };

class BotAlert {
  final int id, at;
  final String say;
  final bool urgent;
  const BotAlert(this.id, this.at, this.say, this.urgent);
}

class BotStatus {
  /// The companion runs on the PC.
  final bool on;
  final String state, where, doing, mode;
  final String? emo;
  final double k;
  final bool asleep, visible;
  final int deskAt, at;
  final String deskBy;
  final List<BotAlert> alerts;
  /// False for the short synced version (no animation, no desk time).
  final bool live;
  const BotStatus({
    required this.on,
    required this.state,
    required this.where,
    this.doing = '',
    this.mode = '',
    this.emo,
    this.k = 0,
    this.asleep = false,
    this.visible = true,
    this.deskAt = 0,
    this.deskBy = '',
    this.at = 0,
    this.alerts = const [],
    this.live = true,
  });

  static List<BotAlert> _alerts(dynamic v) => [
        for (final a in (v is List ? v : const []))
          if (a is Map && a['say'] is String) BotAlert((a['id'] ?? 0) as int, (a['at'] ?? 0) as int, a['say'] as String, a['urgent'] == true),
      ];

  /// From GET /v1/companion.
  static BotStatus parse(Map v) => BotStatus(
        on: v['on'] == true,
        state: (v['state'] ?? 'off') as String,
        where: (v['where'] ?? 'pc') as String,
        doing: (v['doing'] ?? '') as String,
        mode: (v['mode'] ?? '') as String,
        emo: v['emo'] as String?,
        k: ((v['k'] ?? 0) as num).toDouble(),
        asleep: v['asleep'] == true,
        visible: v['visible'] != false,
        deskAt: (v['deskAt'] ?? 0) as int,
        deskBy: (v['deskBy'] ?? '') as String,
        at: (v['at'] ?? 0) as int,
        alerts: _alerts(v['alerts']),
      );

  /// From the synced PC status (`companion`: mood, where, alerts) when the live link is down.
  static BotStatus? fromSnapshot(Map? pcStatus) {
    final c = pcStatus?['companion'];
    if (c is! Map) return null;
    return BotStatus(
      on: c['on'] == true,
      state: c['on'] == true ? 'idle' : 'off',
      where: (c['where'] ?? 'pc') as String,
      emo: c['emo'] as String?,
      k: c['emo'] == null ? 0 : 0.7,
      at: (pcStatus?['at'] ?? 0) as int,
      alerts: _alerts(c['alerts']),
      live: false,
    );
  }

  bool get onPhone => where == 'phone';
  bool get moody => emo != null && moods.contains(emo) && k >= 0.35;
}

/// The clip that mirrors what he's doing at home. [has] tells which clips the phone has (pure).
String clipFor(BotStatus s, bool Function(String) has) {
  if (!s.on) return 'sleeping';
  if (s.asleep || s.state == 'sleeping') return 'sleeping';
  const calm = {'idle', 'watch', 'moving', 'drop'};
  if (calm.contains(s.state)) {
    if (s.moody && has('mood_${s.emo}')) return 'mood_${s.emo}';
    return s.state == 'moving' ? 'moving' : 'idle';
  }
  if (has(s.state)) return s.state;
  if (s.moody && has('mood_${s.emo}')) return 'mood_${s.emo}';
  return 'idle';
}

/// One line for the phone and the widget: "Feeling joyful · Typing along while you work".
String moodLine(BotStatus s) {
  if (!s.on) return 'CRT Bot is off on your PC';
  final feel = s.moody ? 'Feeling ${moodWord(s.emo)}' : (s.asleep ? 'Sleepy' : 'Doing fine');
  final doing = s.doing.isNotEmpty ? s.doing : (s.onPhone ? 'With you on your phone' : '');
  return doing.isEmpty ? feel : '$feel · $doing';
}

String _ago(int ms) {
  final m = (ms / 60000).floor();
  if (m < 1) return 'just now';
  if (m < 60) return '$m min ago';
  final h = (m / 60).floor();
  if (h < 24) return '$h h ago';
  return '${(h / 24).floor()} d ago';
}

/// "You were at the desk 12 min ago (keyboard)" (pure).
String deskLine(BotStatus s, int now) {
  if (!s.live || s.deskAt <= 0) return '';
  final gap = now - s.deskAt;
  if (gap < 90 * 1000) return "You're at your desk right now";
  return 'Last at your desk ${_ago(gap)}${s.deskBy == 'camera' ? ' (camera)' : ''}';
}

/// The widget's picture (a drawable in res/drawable-nodpi, made by scripts/companion-phone-frames.mjs).
String widgetImage(BotStatus? s) {
  if (s == null || !s.on || s.asleep) return 'crt_sleeping';
  if (s.onPhone) return 'crt_waving';
  if (s.moody) return 'crt_mood_${s.emo}';
  const plain = {'thinking', 'talking', 'happy', 'worried', 'sorry', 'excited', 'surprised', 'waving'};
  if (plain.contains(s.state)) return 'crt_${s.state}';
  return 'crt_idle';
}

/// Alerts newer than [seen], oldest first, at most [max] (pure).
List<BotAlert> newAlerts(BotStatus s, int seen, {int max = 3}) {
  final fresh = s.alerts.where((a) => a.id > seen).toList()..sort((a, b) => a.id.compareTo(b.id));
  return fresh.length > max ? fresh.sublist(fresh.length - max) : fresh;
}

/// Hand-off: he comes over to the phone when you're away from the PC for this long (pure).
const awayForHandoffMs = 2 * 60 * 1000;

bool shouldHandOff(BotStatus s, int now, {required bool enabled}) =>
    enabled && s.live && s.on && !s.onPhone && s.deskAt > 0 && now - s.deskAt >= awayForHandoffMs;
