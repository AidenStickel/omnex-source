// 5.8.4 (N128): Share to Omnex. Android hands shared text, links and pictures
// to MainActivity.kt; this asks for them and offers: save as a note (synced
// to every device) or ask the AI on your PC.
import 'dart:convert';

import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';
import 'package:uuid/uuid.dart';

import 'chat.dart';
import 'notes.dart';
import 'notes_api.dart';

class Shared {
  final String kind; // text | image
  final String? text, subject, name;
  final Uint8List? bytes;
  Shared(this.kind, {this.text, this.subject, this.name, this.bytes});

  /// From the channel's map (pure, for tests).
  static Shared? fromMap(dynamic m) {
    if (m is! Map) return null;
    final kind = m['kind'];
    if (kind == 'text' && m['text'] is String) return Shared('text', text: m['text'] as String, subject: m['subject'] as String?);
    if (kind == 'image' && m['bytes'] is Uint8List) return Shared('image', bytes: m['bytes'] as Uint8List, name: (m['name'] ?? 'shared.jpg') as String, text: m['text'] as String?);
    return null;
  }

  String get preview => kind == 'image' ? 'A picture${text != null && text!.isNotEmpty ? ' and "${text!.length > 60 ? '${text!.substring(0, 60)}…' : text}"' : ''}' : (text!.length > 160 ? '${text!.substring(0, 160)}…' : text!);
}

class ShareIntake {
  static const _ch = MethodChannel('omnex/share');

  /// Call once from the main screen: handles a share that opened the app, and later ones.
  static void listen(BuildContext Function() context) {
    _ch.setMethodCallHandler((call) async {
      if (call.method == 'shared') await _take(context());
    });
    WidgetsBinding.instance.addPostFrameCallback((_) => _take(context()));
  }

  static Future<void> _take(BuildContext context) async {
    Shared? s;
    try {
      s = Shared.fromMap(await _ch.invokeMethod('take'));
    } catch (_) {
      return; // not Android, or nothing shared
    }
    if (s == null || !context.mounted) return;
    final shared = s;
    final choice = await showModalBottomSheet<String>(
      context: context,
      showDragHandle: true,
      builder: (c) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(20, 0, 20, 16),
          child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
            const Text('Shared to Omnex', style: TextStyle(fontSize: 20, fontWeight: FontWeight.w700)),
            const SizedBox(height: 6),
            Text(shared.preview, maxLines: 4, overflow: TextOverflow.ellipsis),
            const SizedBox(height: 14),
            ListTile(leading: const Icon(Icons.sticky_note_2_outlined), title: const Text('Save as a note'), subtitle: const Text('Syncs to every device'), onTap: () => Navigator.pop(c, 'note')),
            ListTile(leading: const Icon(Icons.chat_bubble_outline), title: const Text('Ask the AI'), subtitle: const Text('Opens a chat with it'), onTap: () => Navigator.pop(c, 'chat')),
          ]),
        ),
      ),
    );
    if (!context.mounted || choice == null) return;
    final nav = Navigator.of(context);
    if (choice == 'note') {
      final title = shared.subject ?? '';
      nav.push(MaterialPageRoute(
          builder: (_) => NoteEditor(
                note: Note(id: const Uuid().v4(), title: title),
                sharedText: shared.text,
                sharedFile: shared.bytes == null ? null : (name: shared.name ?? 'shared.jpg', bytes: shared.bytes!),
              )));
    } else {
      nav.push(MaterialPageRoute(
          builder: (_) => ChatScreen(
                initialText: shared.text,
                initialPhoto: shared.bytes == null || shared.bytes!.length > 6 * 1024 * 1024 ? null : (name: shared.name ?? 'shared.jpg', data: base64Encode(shared.bytes!)),
              )));
    }
  }
}
