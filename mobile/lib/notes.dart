// 5.8.4 (N127): Notes on the phone. Same notes as Omnex on your computers:
// checklists, pins and attached pictures or files, synced live.
import 'dart:async';
import 'dart:io';
import 'dart:typed_data';

import 'package:image_picker/image_picker.dart';
import 'package:material_ui/material_ui.dart';
import 'package:open_filex/open_filex.dart';
import 'package:path_provider/path_provider.dart';
import 'package:supabase_flutter/supabase_flutter.dart';
import 'package:uuid/uuid.dart';

import 'chat.dart';
import 'notes_api.dart';
import 'theme.dart';
import 'ui.dart';

class NotesTab extends StatefulWidget {
  const NotesTab({super.key});
  @override
  State<NotesTab> createState() => _NotesTabState();
}

class _NotesTabState extends State<NotesTab> {
  final _api = NotesApi();
  List<Note> _notes = [];
  String _q = '';
  String? _error;
  bool _loading = true;
  RealtimeChannel? _live;
  Timer? _debounce;

  @override
  void initState() {
    super.initState();
    _load();
    try {
      _live = _api.watch(() {
        _debounce?.cancel();
        _debounce = Timer(const Duration(milliseconds: 600), _load);
      });
    } catch (_) {}
  }

  @override
  void dispose() {
    _debounce?.cancel();
    if (_live != null) Supabase.instance.client.removeChannel(_live!);
    super.dispose();
  }

  Future<void> _load() async {
    try {
      final n = await _api.list();
      if (!mounted) return;
      setState(() {
        _notes = n;
        _error = null;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = friendlyError(e);
        _loading = false;
      });
    }
  }

  Future<void> _open(Note n) async {
    await Navigator.of(context).push(MaterialPageRoute(builder: (_) => NoteEditor(note: n)));
    _load();
  }

  void _new({bool checklist = false}) => _open(Note(id: const Uuid().v4(), items: checklist ? [CheckItem(const Uuid().v4(), '', false)] : []));

  bool _match(Note n) {
    final s = _q.trim().toLowerCase();
    if (s.isEmpty) return true;
    return [n.title, n.body, ...n.items.map((i) => i.text), ...n.files.map((f) => f.name)].any((t) => t.toLowerCase().contains(s));
  }

  @override
  Widget build(BuildContext context) {
    final p = PaletteScope.of(context);
    final shown = _notes.where(_match).toList();
    return Scaffold(
      backgroundColor: Colors.transparent,
      floatingActionButton: FloatingActionButton.extended(onPressed: () => _new(), icon: const Icon(Icons.edit_note), label: const Text('Note')),
      body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(padding: const EdgeInsets.fromLTRB(16, 12, 16, 96), children: [
          Row(children: [
            Expanded(child: TextField(decoration: const InputDecoration(hintText: 'Search notes', prefixIcon: Icon(Icons.search), isDense: true), onChanged: (v) => setState(() => _q = v))),
            const SizedBox(width: 8),
            IconButton.outlined(tooltip: 'New checklist', onPressed: () => _new(checklist: true), icon: const Icon(Icons.checklist)),
          ]),
          const SizedBox(height: 6),
          const Muted('Notes sync live to every device you\'re signed in on.'),
          if (_error != null) ErrorText(_error!),
          if (_loading) const Padding(padding: EdgeInsets.all(24), child: Center(child: CircularProgressIndicator())),
          if (!_loading && shown.isEmpty)
            Card(child: ListTile(leading: const Icon(Icons.sticky_note_2_outlined), title: Text(_notes.isEmpty ? 'No notes yet' : 'No notes match'), subtitle: const Text('Jot an idea here or on your computer and it shows up everywhere.'))),
          for (final n in shown)
            Card(
              child: ListTile(
                onTap: () => _open(n),
                leading: Icon(n.items.isNotEmpty ? Icons.checklist : Icons.sticky_note_2_outlined, color: p.accent),
                title: Row(children: [
                  Expanded(child: Text(n.heading, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontWeight: FontWeight.w600))),
                  if (n.pinned) Icon(Icons.push_pin_outlined, size: 16, color: p.accent),
                ]),
                subtitle: Text(
                  [
                    if (n.body.trim().isNotEmpty && n.title.trim().isNotEmpty) n.body.trim().split('\n').first,
                    if (n.items.isNotEmpty) '${n.items.where((i) => i.done).length}/${n.items.length} done',
                    '${agoText(n.updatedAt)}${n.device.isNotEmpty ? ' · ${n.device}' : ''}${n.files.isNotEmpty ? ' · ${n.files.length} file${n.files.length == 1 ? '' : 's'}' : ''}',
                  ].join('\n'),
                  maxLines: 3,
                ),
              ),
            ),
        ]),
      ),
    );
  }
}

class NoteEditor extends StatefulWidget {
  final Note note;
  /// Text shared from another app, added to the note on open.
  final String? sharedText;
  final ({String name, Uint8List bytes})? sharedFile;
  const NoteEditor({super.key, required this.note, this.sharedText, this.sharedFile});
  @override
  State<NoteEditor> createState() => _NoteEditorState();
}

class _NoteEditorState extends State<NoteEditor> {
  final _api = NotesApi();
  late final Note n = widget.note;
  late final _title = TextEditingController(text: n.title);
  late final _body = TextEditingController(text: n.body);
  Timer? _save;
  bool _dirty = false, _busy = false;
  String? _error;
  final _thumbs = <String, Uint8List>{};

  @override
  void initState() {
    super.initState();
    if (widget.sharedText != null) {
      _body.text = n.body.isEmpty ? widget.sharedText! : '${n.body}\n${widget.sharedText!}';
      n.body = _body.text;
      _changed();
    }
    final f = widget.sharedFile;
    if (f != null) WidgetsBinding.instance.addPostFrameCallback((_) => _attachBytes(f.name, f.bytes));
    for (final file in n.files.where((f) => f.isImage)) {
      _api.download(file).then((b) {
        if (b != null && mounted) setState(() => _thumbs[file.id] = b);
      });
    }
  }

  @override
  void dispose() {
    _save?.cancel();
    if (_dirty) _api.save(n);
    super.dispose();
  }

  void _changed() {
    _dirty = true;
    _save?.cancel();
    _save = Timer(const Duration(milliseconds: 800), () async {
      try {
        await _api.save(n);
        if (mounted) setState(() => _dirty = false);
      } catch (e) {
        if (mounted) setState(() => _error = friendlyError(e));
      }
    });
    setState(() {});
  }

  Future<void> _attachBytes(String name, Uint8List bytes) async {
    setState(() => _busy = true);
    try {
      final f = await _api.attach(n, name, bytes);
      if (f.isImage) _thumbs[f.id] = bytes;
      _dirty = false;
    } catch (e) {
      _error = friendlyError(e);
    }
    if (mounted) setState(() => _busy = false);
  }

  Future<void> _pick(ImageSource src) async {
    final f = await ImagePicker().pickImage(source: src, maxWidth: 2400, maxHeight: 2400, imageQuality: 85);
    if (f == null) return;
    await _attachBytes(f.name.isEmpty ? 'photo.jpg' : f.name, await f.readAsBytes());
  }

  Future<void> _openFile(NoteFile f) async {
    final bytes = _thumbs[f.id] ?? await _api.download(f);
    if (bytes == null) {
      if (mounted) toast(context, "This file hasn't reached the server yet.");
      return;
    }
    final dir = await getTemporaryDirectory();
    final file = File('${dir.path}/${f.id}-${f.name}');
    await file.writeAsBytes(bytes);
    await OpenFilex.open(file.path);
  }

  Future<void> _delete() async {
    final ok = await showDialog<bool>(
        context: context,
        builder: (c) => AlertDialog(
              title: const Text('Delete this note?'),
              content: const Text('It is removed from every device.'),
              actions: [TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Cancel')), FilledButton(onPressed: () => Navigator.pop(c, true), child: const Text('Delete'))],
            ));
    if (ok != true) return;
    _save?.cancel();
    _dirty = false;
    await _api.delete(n);
    if (mounted) Navigator.of(context).pop();
  }

  @override
  Widget build(BuildContext context) {
    final p = PaletteScope.of(context);
    return Scaffold(
      appBar: AppBar(
        title: Text(_dirty ? 'Saving…' : 'Saved', style: TextStyle(fontSize: 14, color: p.muted)),
        actions: [
          IconButton(tooltip: n.pinned ? 'Unpin' : 'Pin', icon: Icon(n.pinned ? Icons.push_pin : Icons.push_pin_outlined), onPressed: () {
            n.pinned = !n.pinned;
            _changed();
          }),
          IconButton(
              tooltip: 'Chat about this note',
              icon: const Icon(Icons.chat_bubble_outline),
              onPressed: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => ChatScreen(initialText: n.asPrompt())))),
          IconButton(tooltip: 'Delete', icon: const Icon(Icons.delete_outline), onPressed: _delete),
        ],
      ),
      body: ListView(padding: const EdgeInsets.all(16), children: [
        TextField(
            controller: _title,
            style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w700),
            decoration: const InputDecoration(hintText: 'Title', filled: false, border: InputBorder.none),
            onChanged: (v) {
              n.title = v;
              _changed();
            }),
        TextField(
            controller: _body,
            maxLines: null,
            minLines: 4,
            decoration: const InputDecoration(hintText: 'Write your note…'),
            onChanged: (v) {
              n.body = v;
              _changed();
            }),
        const SizedBox(height: 10),
        for (final i in n.items)
          Row(children: [
            Checkbox(
                value: i.done,
                onChanged: (v) {
                  i.done = v ?? false;
                  _changed();
                }),
            Expanded(
                child: TextFormField(
                    initialValue: i.text,
                    style: TextStyle(decoration: i.done ? TextDecoration.lineThrough : null, color: i.done ? p.muted : null),
                    decoration: const InputDecoration(hintText: 'List item', isDense: true, filled: false, border: InputBorder.none),
                    onChanged: (v) {
                      i.text = v;
                      _changed();
                    })),
            IconButton(
                icon: const Icon(Icons.close, size: 18),
                onPressed: () {
                  n.items.remove(i);
                  _changed();
                }),
          ]),
        Align(
          alignment: Alignment.centerLeft,
          child: TextButton.icon(
              onPressed: () {
                n.items.add(CheckItem(const Uuid().v4(), '', false));
                _changed();
              },
              icon: const Icon(Icons.add),
              label: const Text('Add a list item')),
        ),
        if (n.files.isNotEmpty) ...[
          const SectionTitle('Files'),
          Wrap(spacing: 8, runSpacing: 8, children: [
            for (final f in n.files)
              InputChip(
                avatar: _thumbs[f.id] != null ? ClipRRect(borderRadius: BorderRadius.circular(4), child: Image.memory(_thumbs[f.id]!, width: 28, height: 28, fit: BoxFit.cover)) : const Icon(Icons.insert_drive_file_outlined, size: 18),
                label: Text(f.name, overflow: TextOverflow.ellipsis),
                onPressed: () => _openFile(f),
                onDeleted: () async {
                  await _api.removeFile(f);
                  setState(() => n.files.remove(f));
                },
              ),
          ]),
        ],
        const SizedBox(height: 12),
        Row(children: [
          OutlinedButton.icon(onPressed: _busy ? null : () => _pick(ImageSource.camera), icon: const Icon(Icons.photo_camera_outlined), label: const Text('Camera')),
          const SizedBox(width: 8),
          OutlinedButton.icon(onPressed: _busy ? null : () => _pick(ImageSource.gallery), icon: const Icon(Icons.image_outlined), label: const Text('Photo')),
          if (_busy) const Padding(padding: EdgeInsets.only(left: 12), child: SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2))),
        ]),
        if (_error != null) ErrorText(_error!),
        const SizedBox(height: 8),
        Muted('${n.device.isNotEmpty ? 'Last changed on ${n.device} · ' : ''}${agoText(n.updatedAt)}'),
      ]),
    );
  }
}
