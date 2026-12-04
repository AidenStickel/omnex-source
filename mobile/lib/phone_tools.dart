// 5.9: phone integrations (location, calendar, reminders), with permission.
// - Settings → "What the AI may use": Location and Calendar, both off until you turn them on
//   (Android asks for permission the first time).
// - When on, a message from the phone carries where you are and your next 7 days of events; the PC
//   gives them to the AI for that message only.
// - The AI can suggest adding an event or a reminder (```omnex-phone blocks). They show as cards;
//   nothing is added until you tap Add.
import 'dart:convert';

import 'package:device_calendar/device_calendar.dart';
import 'package:material_ui/material_ui.dart';
import 'package:geolocator/geolocator.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:url_launcher/url_launcher.dart';

import 'theme.dart';

const kShareLocation = 'phone.shareLocation';
const kShareCalendar = 'phone.shareCalendar';

final _cal = DeviceCalendarPlugin();

String _iso(DateTime d) => d.toIso8601String().substring(0, 16);

/// Asks Android for permission. Returns false when the person says no.
Future<bool> askPermission(String what) async {
  if (what == 'location') {
    if (!await Geolocator.isLocationServiceEnabled()) return false;
    var p = await Geolocator.checkPermission();
    if (p == LocationPermission.denied) p = await Geolocator.requestPermission();
    return p == LocationPermission.always || p == LocationPermission.whileInUse;
  }
  final has = await _cal.hasPermissions();
  if (has.data == true) return true;
  final r = await _cal.requestPermissions();
  return r.data == true;
}

/// What this message carries from the phone, or null when nothing is shared.
Future<Map<String, dynamic>?> phoneContext() async {
  final prefs = await SharedPreferences.getInstance();
  final loc = prefs.getBool(kShareLocation) ?? false;
  final cal = prefs.getBool(kShareCalendar) ?? false;
  if (!loc && !cal) return null;
  final now = DateTime.now();
  final out = <String, dynamic>{'timezone': now.timeZoneName, 'now': _iso(now)};
  if (loc) {
    try {
      final perm = await Geolocator.checkPermission();
      if (perm == LocationPermission.whileInUse || perm == LocationPermission.always) {
        final pos = await Geolocator.getCurrentPosition(locationSettings: const LocationSettings(accuracy: LocationAccuracy.low, timeLimit: Duration(seconds: 8)));
        out['location'] = {'lat': pos.latitude, 'lon': pos.longitude, 'accuracy': pos.accuracy};
      }
    } catch (_) {/* no fix in time: send without location */}
  }
  if (cal) {
    try {
      final cals = (await _cal.retrieveCalendars()).data ?? [];
      final events = <Map<String, dynamic>>[];
      for (final c in cals) {
        final r = await _cal.retrieveEvents(c.id, RetrieveEventsParams(startDate: now, endDate: now.add(const Duration(days: 7))));
        for (final e in r.data ?? <Event>[]) {
          if (e.start == null) continue;
          events.add({'title': e.title ?? '', 'start': _iso(e.start!.toLocal()), 'end': e.end == null ? '' : _iso(e.end!.toLocal()), 'location': e.location ?? ''});
        }
      }
      events.sort((a, b) => (a['start'] as String).compareTo(b['start'] as String));
      out['events'] = events.take(40).toList();
    } catch (_) {/* calendar unavailable */}
  }
  return out;
}

/// The ```omnex-phone actions in an AI reply.
List<Map<String, dynamic>> phoneActions(String reply) {
  final out = <Map<String, dynamic>>[];
  for (final m in RegExp(r'```omnex-phone[^\n]*\n([\s\S]*?)```').allMatches(reply)) {
    try {
      final v = jsonDecode(m.group(1)!.trim());
      if (v is Map<String, dynamic> && v['action'] is String) out.add(v);
    } catch (_) {/* not JSON: skip */}
  }
  return out;
}

/// The reply without its ```omnex-phone blocks (they show as cards instead).
String withoutPhoneBlocks(String reply) => reply.replaceAll(RegExp(r'```omnex-phone[^\n]*\n[\s\S]*?```'), '').trim();

DateTime? _time(dynamic s) => s is String ? DateTime.tryParse(s) : null;

Future<String> _addEvent(String title, DateTime start, DateTime end, {String? location, String? notes, bool alert = false}) async {
  if (!await askPermission('calendar')) return 'Calendar permission is off.';
  final cals = ((await _cal.retrieveCalendars()).data ?? []).where((c) => c.isReadOnly != true).toList();
  if (cals.isEmpty) return 'No calendar on this phone can be written to.';
  final target = cals.firstWhere((c) => c.isDefault == true, orElse: () => cals.first);
  final e = Event(target.id, title: title, start: start, end: end, description: notes, reminders: alert ? [Reminder(minutes: 0)] : null)..location = location;
  final r = await _cal.createOrUpdateEvent(e);
  return r?.isSuccess == true ? 'Added to ${target.name ?? 'your calendar'}.' : 'Could not add it: ${r?.errors.map((x) => x.errorMessage).join(', ') ?? 'unknown error'}';
}

/// One suggested action with an Add button.
class PhoneActionCard extends StatefulWidget {
  final Map<String, dynamic> action;
  const PhoneActionCard(this.action, {super.key});
  @override
  State<PhoneActionCard> createState() => _PhoneActionCardState();
}

class _PhoneActionCardState extends State<PhoneActionCard> {
  String? _done;
  bool _busy = false;

  Future<void> _run() async {
    final a = widget.action;
    setState(() => _busy = true);
    String msg;
    try {
      switch (a['action']) {
        case 'add_event':
          final s = _time(a['start']);
          final e = _time(a['end']) ?? s?.add(const Duration(hours: 1));
          msg = s == null ? 'The time is missing.' : await _addEvent('${a['title'] ?? 'Event'}', s, e!, location: a['location'] as String?, notes: a['notes'] as String?);
        case 'add_reminder':
          final w = _time(a['when']);
          msg = w == null ? 'The time is missing.' : await _addEvent('${a['title'] ?? 'Reminder'}', w, w.add(const Duration(minutes: 15)), alert: true);
        case 'open_map':
          final ok = await launchUrl(Uri.https('www.google.com', '/maps/search/', {'api': '1', 'query': '${a['query'] ?? ''}'}), mode: LaunchMode.externalApplication);
          msg = ok ? 'Opened Maps.' : 'Could not open Maps.';
        default:
          msg = 'Omnex doesn\'t know this action.';
      }
    } catch (e) {
      msg = 'Could not do it: $e';
    }
    if (mounted) setState(() { _done = msg; _busy = false; });
  }

  @override
  Widget build(BuildContext context) {
    final p = PaletteScope.of(context);
    final a = widget.action;
    final (icon, label) = switch (a['action']) {
      'add_event' => (Icons.event, 'Add to calendar: ${a['title'] ?? ''}\n${a['start'] ?? ''}${(a['location'] ?? '') != '' ? ' · ${a['location']}' : ''}'),
      'add_reminder' => (Icons.alarm, 'Remind me: ${a['title'] ?? ''}\n${a['when'] ?? ''}'),
      'open_map' => (Icons.map_outlined, 'Open in Maps: ${a['query'] ?? ''}'),
      _ => (Icons.help_outline, '${a['action']}'),
    };
    return Container(
      margin: const EdgeInsets.only(top: 8),
      padding: const EdgeInsets.all(10),
      decoration: BoxDecoration(border: Border.all(color: p.accent.withValues(alpha: 0.5)), borderRadius: BorderRadius.circular(10)),
      child: Row(children: [
        Icon(icon, color: p.accent),
        const SizedBox(width: 10),
        Expanded(child: Text(_done ?? label, style: TextStyle(color: p.text, height: 1.3))),
        if (_done == null) FilledButton(onPressed: _busy ? null : _run, child: Text(a['action'] == 'open_map' ? 'Open' : 'Add')),
      ]),
    );
  }
}

/// Settings → What the AI may use.
class PhoneToolsSettings extends StatefulWidget {
  const PhoneToolsSettings({super.key});
  @override
  State<PhoneToolsSettings> createState() => _PhoneToolsSettingsState();
}

class _PhoneToolsSettingsState extends State<PhoneToolsSettings> {
  bool _loc = false, _cal = false;
  String? _msg;
  @override
  void initState() {
    super.initState();
    SharedPreferences.getInstance().then((p) => setState(() {
          _loc = p.getBool(kShareLocation) ?? false;
          _cal = p.getBool(kShareCalendar) ?? false;
        }));
  }

  Future<void> _set(String key, String what, bool on) async {
    if (on && !await askPermission(what)) {
      setState(() => _msg = 'Android said no, so this stays off. You can allow it in the phone\'s settings.');
      return;
    }
    final p = await SharedPreferences.getInstance();
    await p.setBool(key, on);
    setState(() {
      if (key == kShareLocation) {
        _loc = on;
      } else {
        _cal = on;
      }
      _msg = null;
    });
  }

  @override
  Widget build(BuildContext context) {
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      SwitchListTile(
        title: const Text('Location'),
        subtitle: const Text('Where you are (about a block) goes with each message, for "near me" questions.'),
        value: _loc,
        onChanged: (v) => _set(kShareLocation, 'location', v),
      ),
      SwitchListTile(
        title: const Text('Calendar and reminders'),
        subtitle: const Text('Your next 7 days of events go with each message, and the AI can suggest events and reminders you add with one tap.'),
        value: _cal,
        onChanged: (v) => _set(kShareCalendar, 'calendar', v),
      ),
      if (_msg != null) Padding(padding: const EdgeInsets.symmetric(horizontal: 16), child: Text(_msg!, style: const TextStyle(color: bad))),
    ]);
  }
}
