// Shared bits for the Omnex Mobile screens.
import 'package:material_ui/material_ui.dart';

import 'hub.dart';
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
  final s = e.toString();
  if (s.contains('SocketException') || s.contains('Failed host lookup') || s.contains('Connection refused') || s.contains('TimeoutException')) {
    return "Can't reach your Omnex server. Turn on Tailscale and make sure your PC is on.";
  }
  return s.replaceFirst('Invalid argument(s): ', '').replaceFirst(RegExp(r'^[A-Za-z]*(Exception|Error): '), '');
}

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
  Widget build(BuildContext context) => Padding(padding: const EdgeInsets.symmetric(vertical: 8), child: Text(text, style: const TextStyle(color: bad)));
}

Color stateColor(String s, OmnexPalette p) {
  if (s == 'completed' || s == 'accepted') return ok;
  if (s == 'failed' || s == 'rejected' || s == 'blocked' || s == 'unknown_submission') return bad;
  if (s == 'waiting_limit' || s == 'paused') return warn;
  return p.accent;
}

void toast(BuildContext context, String text) => ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(text)));
