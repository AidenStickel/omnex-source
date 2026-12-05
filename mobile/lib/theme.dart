// Omnex Mobile follows the desktop theme (synced setting `ui.theme`). The
// palettes mirror THEME_CARDS in src/pages/SettingsPage.tsx.
import 'package:material_ui/material_ui.dart';

class OmnexPalette {
  final String id, name;
  final Brightness brightness;
  final Color bg, panel, accent, accentDeep, text, muted;
  const OmnexPalette(this.id, this.name, this.brightness, this.bg, this.panel, this.accent, this.accentDeep, this.text, this.muted);
}

const ok = Color(0xFF7CE38B);
const warn = Color(0xFFFFC66D);
const bad = Color(0xFFFF8A80);

/// 5.12: status colors that stay readable on the Light look (the pastel ones are for dark backgrounds).
extension StatusColors on OmnexPalette {
  bool get _light => brightness == Brightness.light;
  Color get ok => _light ? const Color(0xFF1B7A35) : const Color(0xFF7CE38B);
  Color get warn => _light ? const Color(0xFF8A5A00) : const Color(0xFFFFC66D);
  Color get bad => _light ? const Color(0xFFB3261E) : const Color(0xFFFF8A80);
}

const palettes = <String, OmnexPalette>{
  // 5.5: new looks 1-3 (Mica Violet is the default for new installs).
  'mica': OmnexPalette('mica', 'Mica Violet', Brightness.dark, Color(0xFF1F1D24), Color(0xFF2A2830), Color(0xFFB794FF), Color(0xFF9D6BFF),
      Color(0xFFF3F2F6), Color(0x99F3F2F6)),
  'graphite': OmnexPalette('graphite', 'Graphite Pro', Brightness.dark, Color(0xFF17181B), Color(0xFF1E1F23), Color(0xFFA78BFA), Color(0xFF8B5CF6),
      Color(0xFFE6E6EA), Color(0x99E6E6EA)),
  'sand': OmnexPalette('sand', 'Sand & Ink', Brightness.light, Color(0xFFF4EFE6), Color(0xFFFBF8F2), Color(0xFF5B2A86), Color(0xFF7C46AB),
      Color(0xFF2B1D3A), Color(0x992B1D3A)),
  'dark': OmnexPalette('dark', 'Omnex Dark', Brightness.dark, Color(0xFF0F0D17), Color(0xFF1F1B31), Color(0xFFB384F8), Color(0xFF8B3DF0),
      Color(0xFFECE9F6), Color(0x99ECE9F6)),
  'light': OmnexPalette('light', 'Light', Brightness.light, Color(0xFFF6F4FB), Color(0xFFFFFFFF), Color(0xFF7A2BE0), Color(0xFF9A5CF0),
      Color(0xFF1C1530), Color(0x991C1530)),
  'oled': OmnexPalette('oled', 'OLED Black', Brightness.dark, Color(0xFF000000), Color(0xFF121016), Color(0xFFB384F8), Color(0xFF8B3DF0),
      Color(0xFFECE9F6), Color(0x99ECE9F6)),
  // 5.7.1: Carbon Pro replaced Aurora Glass and is the default (flat charcoal, one quiet violet accent).
  'carbon': OmnexPalette('carbon', 'Carbon Pro', Brightness.dark, Color(0xFF111111), Color(0xFF181818), Color(0xFFB49CFB), Color(0xFF8B5CF6),
      Color(0xFFEDEDED), Color(0x99EDEDED)),
  'bento': OmnexPalette('bento', 'Bento Board', Brightness.dark, Color(0xFF0E0E10), Color(0xFF1B1B1F), Color(0xFFC6F432), Color(0xFF5B8CFF),
      Color(0xFFF2F2F2), Color(0x99F2F2F2)),
  'synthwave': OmnexPalette('synthwave', 'Synthwave Command', Brightness.dark, Color(0xFF1A0B2E), Color(0xFF2E1446), Color(0xFFFF2E88),
      Color(0xFFFF9E3D), Color(0xFFFFE9F6), Color(0x99FFE9F6)),
  'orbit': OmnexPalette('orbit', 'Orbit', Brightness.dark, Color(0xFF0B0920), Color(0xFF1A1640), Color(0xFF7C5CFF), Color(0xFFA9A5D0),
      Color(0xFFECEBFF), Color(0x99ECEBFF)),
  'workbench': OmnexPalette('workbench', 'Workbench', Brightness.dark, Color(0xFF1E1E1E), Color(0xFF252526), Color(0xFF3794FF), Color(0xFF007ACC),
      Color(0xFFD4D4D4), Color(0x99D4D4D4)),
};

/// 5.9: the looks you can pick.
const keptPalettes = ['carbon', 'light'];

/// The synced value may be a bare id or a JSON string ("\"dark\"").
OmnexPalette paletteFor(String? raw) {
  var id = (raw ?? 'carbon').replaceAll('"', '').trim();
  if (id == 'aurora') id = 'carbon'; // 5.7.1: Aurora Glass was replaced by Carbon Pro.
  // 5.9: only Carbon Pro and Light remain (Sand & Ink becomes Light, the rest Carbon Pro), like the desktop.
  if (!keptPalettes.contains(id)) id = id == 'sand' ? 'light' : 'carbon';
  return palettes[id] ?? palettes['carbon']!;
}

/// 5.8.4: Carbon Pro on the phone matches the desktop: hairline borders, tighter corners, flat bars.
const carbonLine = Color(0xFF2A2A2A);

ThemeData themeFor(OmnexPalette p) {
  final scheme = ColorScheme.fromSeed(seedColor: p.accentDeep, brightness: p.brightness, surface: p.bg, primary: p.accent);
  final carbon = p.id == 'carbon';
  return ThemeData(
    colorScheme: scheme,
    scaffoldBackgroundColor: p.bg,
    appBarTheme: AppBarTheme(backgroundColor: p.bg, foregroundColor: p.text, elevation: 0, scrolledUnderElevation: 0),
    cardTheme: CardThemeData(
      color: p.panel,
      elevation: 0,
      margin: const EdgeInsets.symmetric(vertical: 6),
      shape: carbon ? RoundedRectangleBorder(borderRadius: BorderRadius.circular(10), side: const BorderSide(color: carbonLine)) : null,
    ),
    dividerColor: carbon ? carbonLine : null,
    outlinedButtonTheme: carbon
        ? OutlinedButtonThemeData(style: OutlinedButton.styleFrom(side: const BorderSide(color: carbonLine), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8))))
        : null,
    filledButtonTheme: carbon ? FilledButtonThemeData(style: FilledButton.styleFrom(shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)))) : null,
    chipTheme: carbon ? ChipThemeData(side: const BorderSide(color: carbonLine), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8))) : null,
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: p.panel,
      border: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: BorderSide.none),
    ),
    navigationBarTheme: NavigationBarThemeData(
        backgroundColor: carbon ? p.bg : p.panel,
        indicatorColor: p.accent.withValues(alpha: carbon ? 0.16 : 0.3),
        surfaceTintColor: Colors.transparent,
        elevation: 0),
    textTheme: ThemeData(brightness: p.brightness).textTheme.apply(bodyColor: p.text, displayColor: p.text),
  );
}

/// Lets screens read the current palette (muted text, accent) without passing it around.
class PaletteScope extends InheritedWidget {
  final OmnexPalette palette;
  const PaletteScope({super.key, required this.palette, required super.child});
  static OmnexPalette of(BuildContext c) => c.dependOnInheritedWidgetOfExactType<PaletteScope>()?.palette ?? palettes['dark']!;
  @override
  bool updateShouldNotify(PaletteScope old) => old.palette.id != palette.id;
}
