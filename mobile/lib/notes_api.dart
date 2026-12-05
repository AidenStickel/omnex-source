// 5.8.4 (N127): Notes on every device. The phone reads and writes the same
// synced rows as Omnex on the computer (tables `notes` and `note_files`), so a
// note written here appears on every signed-in device within seconds. Files
// travel through the sync server's private storage like chat attachments.
import 'dart:convert';
import 'dart:math';
import 'dart:typed_data';

import 'package:shared_preferences/shared_preferences.dart';
import 'package:supabase_flutter/supabase_flutter.dart';
import 'package:uuid/uuid.dart';

import 'omnex_api.dart';

/// 5.12: the note changed on another device since this phone loaded it.
class NoteConflict implements Exception {
  final Note theirs;
  NoteConflict(this.theirs);
  @override
  String toString() => 'This note was changed on another device.';
}

/// 5.12: the sync row's `ts` for a save: never behind the row already on the server,
/// so a phone clock that runs a little slow can't make the server ignore the save (pure, for tests).
int nextTs(int now, int remoteTs) => max(now, remoteTs + 1);

const _draftsKey = 'notes.drafts';

const _bucket = 'omnex-files';

class CheckItem {
  String id, text;
  bool done;
  CheckItem(this.id, this.text, this.done);
  Map<String, dynamic> toJson() => {'id': id, 'text': text, 'done': done};
}

class NoteFile {
  final String id, noteId, name, mime;
  final int size, createdAt;
  NoteFile(this.id, this.noteId, this.name, this.mime, this.size, this.createdAt);
  bool get isImage => mime.startsWith('image/');
}

class Note {
  String id, title, body, device;
  List<CheckItem> items;
  bool pinned;
  int createdAt, updatedAt;
  List<NoteFile> files;
  Note({required this.id, this.title = '', this.body = '', this.device = '', List<CheckItem>? items, this.pinned = false, int? createdAt, int? updatedAt, List<NoteFile>? files})
      : items = items ?? [],
        files = files ?? [],
        createdAt = createdAt ?? DateTime.now().millisecondsSinceEpoch,
        updatedAt = updatedAt ?? DateTime.now().millisecondsSinceEpoch;

  String get heading {
    if (title.trim().isNotEmpty) return title.trim();
    final first = body.trim().split('\n').first;
    if (first.isNotEmpty) return first.length > 60 ? '${first.substring(0, 60)}…' : first;
    if (items.isNotEmpty && items.first.text.isNotEmpty) return items.first.text;
    return 'Untitled';
  }

  /// Plain text for "Chat about this note" (same wording as the desktop).
  String asPrompt() {
    final parts = [if (title.trim().isNotEmpty) '# ${title.trim()}', if (body.trim().isNotEmpty) body.trim(), for (final i in items) '- [${i.done ? 'x' : ' '}] ${i.text}'];
    return 'Here is a note of mine:\n\n${parts.join('\n')}\n\n';
  }
}

/// Tolerant checklist parsing (pure, for tests).
List<CheckItem> parseItems(dynamic raw) {
  dynamic v = raw;
  if (raw is String) {
    try {
      v = jsonDecode(raw);
    } catch (_) {
      return [];
    }
  }
  if (v is! List) return [];
  return [
    for (final e in v)
      if (e is Map && e['text'] is String) CheckItem((e['id'] ?? const Uuid().v4()).toString(), e['text'] as String, e['done'] == true)
  ];
}

String mimeFor(String name) {
  final ext = name.split('.').last.toLowerCase();
  return switch (ext) {
    'png' => 'image/png',
    'jpg' || 'jpeg' => 'image/jpeg',
    'gif' => 'image/gif',
    'webp' => 'image/webp',
    'pdf' => 'application/pdf',
    'txt' || 'md' => 'text/plain',
    _ => 'application/octet-stream',
  };
}

class NotesApi {
  SupabaseClient get _c => Supabase.instance.client;
  final _api = OmnexApi();

  Future<List<Note>> list() async {
    final rows = await _c.from('omnex_rows').select('key,data,tbl').inFilter('tbl', ['notes', 'note_files']).eq('deleted', false);
    final files = <String, List<NoteFile>>{};
    final notes = <Note>[];
    for (final r in rows) {
      final d = r['data'];
      if (d is! Map) continue;
      if (r['tbl'] == 'note_files') {
        final f = NoteFile(r['key'] as String, (d['note_id'] ?? '') as String, (d['name'] ?? 'file') as String, (d['mime'] ?? '') as String, (d['size'] ?? 0) as int, (d['created_at'] ?? 0) as int);
        files.putIfAbsent(f.noteId, () => []).add(f);
      } else {
        notes.add(noteFrom(r['key'] as String, d));
      }
    }
    for (final n in notes) {
      n.files = (files[n.id] ?? [])..sort((a, b) => a.createdAt.compareTo(b.createdAt));
    }
    notes.sort((a, b) => a.pinned != b.pinned ? (a.pinned ? -1 : 1) : b.updatedAt.compareTo(a.updatedAt));
    return notes;
  }

  static Note noteFrom(String id, Map d) => Note(
        id: id,
        title: (d['title'] ?? '') as String,
        body: (d['body'] ?? '') as String,
        device: (d['device'] ?? '') as String,
        items: parseItems(d['items']),
        pinned: d['pinned'] == 1 || d['pinned'] == true,
        createdAt: (d['created_at'] ?? 0) as int,
        updatedAt: (d['updated_at'] ?? 0) as int,
      );

  Future<void> _push(String tbl, String key, Map<String, dynamic>? data, {bool deleted = false, int? ts}) async {
    await _c.rpc('omnex_push', params: {
      'rows': [
        {'tbl': tbl, 'key': key, 'data': data, 'deleted': deleted, 'ts': ts ?? DateTime.now().millisecondsSinceEpoch, 'device': await _api.deviceId()}
      ]
    });
  }

  /// 5.12: the note as it is on the server now, with its sync timestamp.
  Future<({Note? note, int ts})> remote(String id) async {
    final rows = await _c.from('omnex_rows').select('key,data,ts,deleted').eq('tbl', 'notes').eq('key', id).limit(1);
    if (rows.isEmpty) return (note: null, ts: 0);
    final r = rows.first;
    final ts = (r['ts'] ?? 0) as int;
    if (r['deleted'] == true || r['data'] is! Map) return (note: null, ts: ts);
    return (note: noteFrom(id, r['data'] as Map), ts: ts);
  }

  /// Saves the note. 5.12: [base] is the version this phone last loaded or saved; a newer
  /// version from another device throws [NoteConflict] instead of being overwritten (unless [force]).
  Future<Note> save(Note n, {int? base, bool force = false}) async {
    final now = DateTime.now().millisecondsSinceEpoch;
    final r = await remote(n.id);
    final theirs = r.note;
    if (!force && base != null && theirs != null && theirs.updatedAt > base) throw NoteConflict(theirs);
    n.updatedAt = max(now, (theirs?.updatedAt ?? 0) + 1);
    n.device = 'Phone';
    await _push('notes', n.id, _noteData(n), ts: nextTs(now, r.ts));
    await clearDraft(n.id);
    return n;
  }

  Map<String, dynamic> _noteData(Note n) => {
        'id': n.id,
        'title': n.title.trim(),
        'body': n.body,
        'items': jsonEncode([for (final i in n.items) i.toJson()]),
        'pinned': n.pinned ? 1 : 0,
        'device': n.device,
        'created_at': n.createdAt,
        'updated_at': n.updatedAt,
      };

  // ------------------------------------------------------------ 5.12: unsaved edits stay on the phone

  static Future<Map<String, dynamic>> _drafts() async {
    try {
      return Map<String, dynamic>.from(jsonDecode((await SharedPreferences.getInstance()).getString(_draftsKey) ?? '{}') as Map);
    } catch (_) {
      return {};
    }
  }

  /// Keeps an edit that hasn't reached the server ([base]: the version it was made on).
  Future<void> saveDraft(Note n, int base) async {
    final all = await _drafts();
    all[n.id] = {..._noteData(n), 'base': base};
    await (await SharedPreferences.getInstance()).setString(_draftsKey, jsonEncode(all));
  }

  Future<void> clearDraft(String id) async {
    final all = await _drafts();
    if (all.remove(id) == null) return;
    await (await SharedPreferences.getInstance()).setString(_draftsKey, jsonEncode(all));
  }

  /// Sends edits left on the phone. One that clashes with a newer edit from another device
  /// is saved as a separate note, so neither is lost. Returns how many were sent.
  Future<int> flushDrafts() async {
    var sent = 0;
    for (final e in (await _drafts()).entries) {
      final d = e.value as Map;
      final n = noteFrom(e.key, d);
      try {
        await save(n, base: (d['base'] ?? 0) as int);
        sent++;
      } on NoteConflict {
        final copy = Note(id: const Uuid().v4(), title: '${n.title.trim().isEmpty ? n.heading : n.title.trim()} (phone copy)', body: n.body, items: n.items, pinned: n.pinned);
        await save(copy);
        await clearDraft(e.key);
        sent++;
      } catch (_) {
        // Still offline: try again next time.
      }
    }
    return sent;
  }

  Future<void> delete(Note n) async {
    for (final f in n.files) {
      await removeFile(f);
    }
    await _push('notes', n.id, null, deleted: true);
  }

  String _path(String fileId) => '${_c.auth.currentUser?.id}/note_files/$fileId';

  /// Uploads the file first, then publishes its row, so other devices can fetch it right away.
  Future<NoteFile> attach(Note n, String name, Uint8List bytes) async {
    if (bytes.length > 50 * 1024 * 1024) throw ArgumentError('That file is larger than 50 MB.');
    final id = const Uuid().v4();
    await _c.storage.from(_bucket).uploadBinary(_path(id), bytes, fileOptions: const FileOptions(upsert: true, contentType: 'application/octet-stream'));
    final now = DateTime.now().millisecondsSinceEpoch;
    await _push('note_files', id, {'id': id, 'note_id': n.id, 'name': name, 'mime': mimeFor(name), 'size': bytes.length, 'path': '', 'created_at': now});
    await save(n, force: true);
    final f = NoteFile(id, n.id, name, mimeFor(name), bytes.length, now);
    n.files.add(f);
    return f;
  }

  Future<Uint8List?> download(NoteFile f) async {
    try {
      return await _c.storage.from(_bucket).download(_path(f.id));
    } catch (_) {
      return null;
    }
  }

  Future<void> removeFile(NoteFile f) async {
    try {
      await _c.storage.from(_bucket).remove([_path(f.id)]);
    } catch (_) {}
    await _push('note_files', f.id, null, deleted: true);
  }

  /// Live changes: fires whenever any note row changes on any device.
  /// 5.12: filtered on the server, so other synced rows (messages, snapshots) aren't sent to the phone.
  RealtimeChannel watch(void Function() onChange) {
    return _c
        .channel('omnex-notes-${const Uuid().v4()}')
        .onPostgresChanges(
            event: PostgresChangeEvent.all,
            schema: 'public',
            table: 'omnex_rows',
            filter: const PostgresChangeFilter(type: PostgresChangeFilterType.inFilter, column: 'tbl', value: ['notes', 'note_files']),
            callback: (p) {
              final t = (p.newRecord['tbl'] ?? p.oldRecord['tbl']);
              if (t == null || t == 'notes' || t == 'note_files') onChange();
            })
        .subscribe();
  }

  /// 5.12: live changes to one note (the open editor).
  RealtimeChannel watchNote(String id, void Function() onChange) {
    return _c
        .channel('omnex-note-${const Uuid().v4()}')
        .onPostgresChanges(
            event: PostgresChangeEvent.all,
            schema: 'public',
            table: 'omnex_rows',
            filter: PostgresChangeFilter(type: PostgresChangeFilterType.eq, column: 'key', value: id),
            callback: (_) => onChange())
        .subscribe();
  }
}
