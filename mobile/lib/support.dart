// 5.8.5: pay what you want on the phone. A Support card for Settings and the occasional
// corner nudge (P5) on Home, with the same rules as the desktop: after a big update or two
// weeks after first use, at most every 60 days, never after "I supported" or "Don't remind me".
// "I supported" and "Don't remind me" are synced settings shared with your computers.
// Payment opens in the browser; Omnex never sees card details.
import 'package:material_ui/material_ui.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:url_launcher/url_launcher.dart';

import 'omnex_api.dart';
import 'theme.dart';
import 'ui.dart';

const kofiUrl = 'https://ko-fi.com/omnex';
const paypalUrl = 'https://paypal.me/AidenStickel935';
/// Set when the owner's GitHub Sponsors profile is approved.
const String? sponsorsUrl = null;
const _day = 86400000;

String minorOf(String v) => v.split('.').take(2).join('.');

/// Whether the nudge should show (pure, for tests).
bool nudgeDue({required bool supported, required bool off, required int lastAt, required String lastVersion, required int firstAt, required String version, required int now}) {
  if (supported || off || version.isEmpty) return false;
  if (now - lastAt < 60 * _day) return false;
  final big = lastVersion.isNotEmpty && minorOf(lastVersion) != minorOf(version);
  return big || now - firstAt >= 14 * _day;
}

Future<void> openSupport(String target, {int? amount}) async {
  final url = switch (target) {
    'paypal' => amount != null && amount > 0 ? '$paypalUrl/${amount}USD' : paypalUrl,
    'sponsors' => sponsorsUrl ?? kofiUrl,
    _ => kofiUrl,
  };
  await launchUrl(Uri.parse(url), mode: LaunchMode.externalApplication);
}

class SupportCard extends StatefulWidget {
  const SupportCard({super.key});
  @override
  State<SupportCard> createState() => _SupportCardState();
}

class _SupportCardState extends State<SupportCard> {
  int _amount = 5;
  bool _monthly = false, _supported = false, _off = false;

  @override
  void initState() {
    super.initState();
    OmnexApi().settings(['support.supported', 'support.nudgeOff']).then((s) {
      if (mounted) {
        setState(() {
          _supported = s['support.supported'] == '1';
          _off = s['support.nudgeOff'] == '1';
        });
      }
    }).catchError((_) {});
  }

  Future<void> _flag(String key, bool on) async {
    try {
      await OmnexApi().pushSetting(key, on ? '1' : '0');
    } catch (e) {
      if (mounted) toast(context, friendlyError(e));
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = PaletteScope.of(context);
    return Card(
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10), side: BorderSide(color: p.accent.withValues(alpha: 0.35))),
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Row(children: [Icon(Icons.favorite_outline, color: p.accent), const SizedBox(width: 10), const Expanded(child: Text('Free. Pay what you want.', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 15)))]),
          const SizedBox(height: 6),
          const Muted('Everything stays free. Chip in once or monthly if Omnex helps you.'),
          const SizedBox(height: 12),
          SegmentedButton<bool>(
            segments: const [ButtonSegment(value: false, label: Text('One time')), ButtonSegment(value: true, label: Text('Monthly'))],
            selected: {_monthly},
            onSelectionChanged: (s) => setState(() => _monthly = s.first),
          ),
          const SizedBox(height: 12),
          Row(children: [
            for (final a in const [3, 5, 10, 25])
              Expanded(
                child: Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 3),
                  child: OutlinedButton(
                    style: OutlinedButton.styleFrom(side: BorderSide(color: _amount == a ? p.accent : carbonLine, width: _amount == a ? 2 : 1)),
                    onPressed: () => setState(() => _amount = a),
                    child: Text('\$$a', style: const TextStyle(fontWeight: FontWeight.w700)),
                  ),
                ),
              ),
          ]),
          const SizedBox(height: 10),
          SizedBox(width: double.infinity, child: FilledButton.icon(onPressed: () => openSupport('kofi', amount: _amount), icon: const Icon(Icons.coffee_outlined), label: Text('Support with Ko-fi · \$$_amount${_monthly ? ' a month' : ''}'))),
          const SizedBox(height: 6),
          Row(children: [
            if (sponsorsUrl != null) Expanded(child: OutlinedButton(onPressed: () => openSupport('sponsors'), child: const Text('GitHub Sponsors'))),
            if (sponsorsUrl != null) const SizedBox(width: 8),
            Expanded(child: OutlinedButton(onPressed: () => openSupport('paypal', amount: _monthly ? null : _amount), child: const Text('PayPal'))),
          ]),
          if (_monthly) const Padding(padding: EdgeInsets.only(top: 6), child: Muted('For monthly, choose "Make this monthly" on Ko-fi. Cancel there anytime.')),
          const Padding(padding: EdgeInsets.only(top: 6), child: Muted('Opens in your browser. Omnex never sees your card.')),
          SwitchListTile(
            contentPadding: EdgeInsets.zero,
            value: _supported,
            onChanged: (v) {
              setState(() => _supported = v);
              _flag('support.supported', v);
            },
            title: const Text('I supported Omnex'),
            subtitle: const Text('Stops the reminders on all your devices (honor system).'),
          ),
          SwitchListTile(
            contentPadding: EdgeInsets.zero,
            value: _off,
            onChanged: (v) {
              setState(() => _off = v);
              _flag('support.nudgeOff', v);
            },
            title: const Text("Don't show support reminders"),
          ),
        ]),
      ),
    );
  }
}

/// P5 on the phone: a small card above the tab bar, from time to time.
class SupportNudge extends StatefulWidget {
  final String version;
  const SupportNudge({super.key, required this.version});
  @override
  State<SupportNudge> createState() => _SupportNudgeState();
}

class _SupportNudgeState extends State<SupportNudge> {
  bool _show = false;

  @override
  void initState() {
    super.initState();
    Future.delayed(const Duration(seconds: 90), _check);
  }

  Future<void> _check() async {
    if (!mounted || widget.version.isEmpty) return;
    try {
      final p = await SharedPreferences.getInstance();
      final now = DateTime.now().millisecondsSinceEpoch;
      p.getInt('support.firstAt') ?? await p.setInt('support.firstAt', now);
      if ((p.getString('support.lastVersion') ?? '').isEmpty) await p.setString('support.lastVersion', widget.version);
      final s = await OmnexApi().settings(['support.supported', 'support.nudgeOff']);
      final due = nudgeDue(
        supported: s['support.supported'] == '1',
        off: s['support.nudgeOff'] == '1',
        lastAt: p.getInt('support.lastAt') ?? 0,
        lastVersion: p.getString('support.lastVersion') ?? '',
        firstAt: p.getInt('support.firstAt') ?? now,
        version: widget.version,
        now: now,
      );
      if (!due || !mounted) return;
      await p.setInt('support.lastAt', now);
      await p.setString('support.lastVersion', widget.version);
      setState(() => _show = true);
      Future.delayed(const Duration(seconds: 20), () {
        if (mounted) setState(() => _show = false);
      });
    } catch (_) {}
  }

  @override
  Widget build(BuildContext context) {
    if (!_show) return const SizedBox.shrink();
    final p = PaletteScope.of(context);
    return Card(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(14, 12, 4, 12),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Icon(Icons.favorite_outline, color: p.accent),
          const SizedBox(width: 10),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              const Text('Omnex is free', style: TextStyle(fontWeight: FontWeight.w700)),
              const Muted('Pay what you want, if you want.'),
              const SizedBox(height: 8),
              Wrap(spacing: 8, children: [
                FilledButton(
                    onPressed: () {
                      openSupport('kofi', amount: 5);
                      setState(() => _show = false);
                    },
                    child: const Text('Support')),
                TextButton(onPressed: () => setState(() => _show = false), child: const Text('Not now')),
                TextButton(
                    onPressed: () {
                      OmnexApi().pushSetting('support.nudgeOff', '1').catchError((_) {});
                      setState(() => _show = false);
                    },
                    child: const Text("Don't remind me")),
              ]),
            ]),
          ),
          IconButton(onPressed: () => setState(() => _show = false), icon: const Icon(Icons.close, size: 18)),
        ]),
      ),
    );
  }
}
