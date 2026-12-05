// Shared bits for the Omnex Mobile screens.
import 'dart:async';
import 'dart:io';

import 'package:material_ui/material_ui.dart';

import 'hub.dart';
import 'live_link.dart';
import 'theme.dart';

class HubScope extends InheritedNotifier<Hub> {
  const HubScope({super.key, required Hub hub, required super.child}) : super(notifier: hub);
  static Hub of(BuildContext c) => c.dependOnInheritedWidgetOfExactType<HubScope>()!.notifier!;
}

Widget brand({double size = 28}) => Row(mainAxisSize: MainAxisSize.min, children: [
      Image.asset('assets/omnex-mark.png', width: size, height: size),
      const SizedBox(width: 10),
      Text('OMNEX', style: TextStyle(fontSize: size * 0.7, fontWeight: FontWeight.w800, letterSpacing: 3)),
    ]);

String friendlyError(Object e) {
  // 5.12: live-link failures say what went wrong (a changed certificate, an unreachable PC).
  if (e is LiveUnreachable || e is TlsException) return describeLinkError(e);
  if (e is TimeoutException && e.message == 'Your PC stopped answering.') return 'Your PC stopped answering. The connection may have dropped; try again.';
  final s = e.toString();
  if (s.contains('SocketException') || s.contains('Failed host lookup') || s.contains('Connection refused') || s.contains('TimeoutException')) {
    return "Can't reach your Omnex server. Turn on Tailscale and make sure your PC is on.";
  }
  return s.replaceFirst('Invalid argument(s): ', '').replaceFirst(RegExp(r'^[A-Za-z]*(Exception|Error): '), '');
}

/// 5.12: the tabs in each mode (main.dart builds them; Settings and the tutorial describe them).
const simpleTabs = ['home', 'chat', 'notes', 'tasks'];
const advancedTabs = ['home', 'chat', 'code', 'notes', 'stats', 'tasks', 'pc'];
const tabLabels = {'home': 'Home', 'chat': 'Chat', 'code': 'Code', 'notes': 'Notes', 'stats': 'Stats', 'tasks': 'Tasks', 'pc': 'PC'};
String tabsText(bool advanced) => (advanced ? advancedTabs : simpleTabs).map((t) => tabLabels[t]).join(', ');

/// 5.12: tells a tab whether it is the one on screen (the others stop polling).
class TabActive extends InheritedWidget {
  final bool active;
  const TabActive({super.key, required this.active, required super.child});
  /// Rebuilds the caller when the tab is shown or hidden.
  static bool of(BuildContext c) => c.dependOnInheritedWidgetOfExactType<TabActive>()?.active ?? true;
  static bool peek(BuildContext c) => c.getInheritedWidgetOfExactType<TabActive>()?.active ?? true;
  @override
  bool updateShouldNotify(TabActive old) => old.active != active;
}

/// 5.12: true when a polling screen is really on screen: its tab is shown, no other
/// screen covers it and the app is in the foreground.
bool onScreen(State s) => s.mounted && TabActive.peek(s.context) && (ModalRoute.isCurrentOf(s.context) ?? true) && appInForeground();

String untilText(int ms) {
  final d = DateTime.fromMillisecondsSinceEpoch(ms).difference(DateTime.now());
  if (d.isNegative) return 'any moment now';
  if (d.inDays > 0) return 'in ${d.inDays}d ${d.inHours % 24}h';
  if (d.inHours > 0) return 'in ${d.inHours}h ${d.inMinutes % 60}m';
  return 'in ${d.inMinutes + 1}m';
}

String agoText(int ms) {
  if (ms <= 0) return 'never';
  final d = DateTime.now().difference(DateTime.fromMillisecondsSinceEpoch(ms));
  if (d.inSeconds < 60) return 'just now';
  if (d.inMinutes < 60) return '${d.inMinutes}m ago';
  if (d.inHours < 24) return '${d.inHours}h ago';
  return '${d.inDays}d ago';
}

String money(num? v) {
  final x = (v ?? 0).toDouble();
  if (x == 0) return r'$0';
  if (x < 0.01) return r'<$0.01';
  return '\$${x.toStringAsFixed(x < 100 ? 2 : 0)}';
}

String compact(num? v) {
  final x = (v ?? 0).toDouble();
  if (x >= 1e9) return '${(x / 1e9).toStringAsFixed(1)}B';
  if (x >= 1e6) return '${(x / 1e6).toStringAsFixed(1)}M';
  if (x >= 1e4) return '${(x / 1e3).toStringAsFixed(0)}K';
  if (x >= 1e3) return '${(x / 1e3).toStringAsFixed(1)}K';
  return x.toStringAsFixed(0);
}

class SectionTitle extends StatelessWidget {
  final String text;
  final Widget? trailing;
  const SectionTitle(this.text, {super.key, this.trailing});
  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.only(top: 18, bottom: 6),
        child: Row(children: [
          Expanded(child: Text(text.toUpperCase(), style: TextStyle(fontSize: 12, letterSpacing: 1.4, fontWeight: FontWeight.w700, color: PaletteScope.of(context).muted))),
          ?trailing,
        ]),
      );
}

class StatTile extends StatelessWidget {
  final String label, value;
  final String? sub;
  final Color? color;
  const StatTile(this.label, this.value, {super.key, this.sub, this.color});
  @override
  Widget build(BuildContext context) {
    final p = PaletteScope.of(context);
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(label, style: TextStyle(fontSize: 12, color: p.muted)),
          const SizedBox(height: 4),
          Text(value, style: TextStyle(fontSize: 22, fontWeight: FontWeight.w800, color: color ?? p.text)),
          if (sub != null) Padding(padding: const EdgeInsets.only(top: 2), child: Text(sub!, style: TextStyle(fontSize: 12, color: p.muted))),
        ]),
      ),
    );
  }
}

/// Two tiles per row.
Widget tileGrid(List<Widget> tiles) => Column(children: [
      for (var i = 0; i < tiles.length; i += 2)
        Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Expanded(child: tiles[i]),
          const SizedBox(width: 10),
          Expanded(child: i + 1 < tiles.length ? tiles[i + 1] : const SizedBox()),
        ]),
    ]);

class Muted extends StatelessWidget {
  final String text;
  const Muted(this.text, {super.key});
  @override
  Widget build(BuildContext context) => Text(text, style: TextStyle(color: PaletteScope.of(context).muted, fontSize: 13));
}

class ErrorText extends StatelessWidget {
  final String text;
  const ErrorText(this.text, {super.key});
  @override
  Widget build(BuildContext context) => Padding(padding: const EdgeInsets.symmetric(vertical: 8), child: Text(text, style: TextStyle(color: PaletteScope.of(context).bad)));
}

Color stateColor(String s, OmnexPalette p) {
  if (s == 'completed' || s == 'accepted') return p.ok;
  if (s == 'failed' || s == 'rejected' || s == 'blocked' || s == 'unknown_submission') return p.bad;
  if (s == 'waiting_limit' || s == 'paused') return p.warn;
  return p.accent;
}

void toast(BuildContext context, String text) => ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(text)));
