// 5.9 (phone parity): an AI that runs on the phone itself. Download it once (about 0.5 GB); then chat
// with it with no PC and no internet. Its chats stay on this phone. When the PC can't be reached, a
// PC chat can be answered here instead ("Answer on this phone").
import 'dart:async';
import 'dart:convert';

import 'package:flutter_gemma/flutter_gemma.dart';
import 'package:material_ui/material_ui.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'ui.dart';

class PhoneAi {
  static const providerId = 'phone';
  static const modelId = 'Qwen2.5 0.5B';
  static const label = 'Phone AI (offline)';
  static const sizeText = 'about 0.5 GB';
  // Qwen 2.5 0.5B Instruct for MediaPipe (Apache 2.0, no sign-in needed to download).
  static const _url = 'https://huggingface.co/litert-community/Qwen2.5-0.5B-Instruct/resolve/main/Qwen2.5-0.5B-Instruct_multi-prefill-seq_q8_ekv1280.task';
  static final String _file = _url.split('/').last;
  static const _system = "You are Omnex, a helpful assistant running offline on the user's phone. Answer clearly and briefly.";

  /// Phone voice 9.5: the lighter build (--dart-define=OMNEX_LITE=true, Gradle OMNEX_LITE=1) leaves the
  /// phone AI's engine out (about 10 MB of the download). Voice commands without the PC still work.
  static const lite = bool.fromEnvironment('OMNEX_LITE');
  static const liteMessage = 'This lighter build of Omnex leaves out the phone AI. Install the full build to use it.';

  static Future<void>? _initing;
  static Future<void> _init() => _initing ??= FlutterGemma.initialize();

  /// The download percent while downloading, else null.
  static final ValueNotifier<int?> progress = ValueNotifier(null);

  static Future<bool> installed() async {
    if (lite) return false;
    try {
      await _init();
      return await FlutterGemma.isModelInstalled(_file);
    } catch (_) {
      return false;
    }
  }

  static InferenceInstallationBuilder _builder() => FlutterGemma.installModel(modelType: ModelType.qwen, fileType: ModelFileType.task);

  static Future<void> download() async {
    if (progress.value != null) return;
    if (lite) throw StateError(liteMessage);
    progress.value = 0;
    try {
      await _init();
      await _builder().fromNetwork(_url).withProgress((p) => progress.value = p).install();
    } finally {
      progress.value = null;
    }
  }

  static Future<void> remove() async {
    await _close();
    await _init();
    await FlutterGemma.uninstallModel(_file);
  }

  static InferenceModel? _model;
  static Future<InferenceModel> _load() async {
    if (_model != null) return _model!;
    await _init();
    if (!await FlutterGemma.isModelInstalled(_file)) throw StateError('Download the phone AI first: Settings → Phone AI.');
    // Installing again is instant when the file is there; it makes this the active model after a restart.
    await _builder().fromNetwork(_url).install();
    return _model = await FlutterGemma.getActiveModel(maxTokens: 2048);
  }

  static Future<void> _close() async {
    try {
      await _model?.close();
    } catch (_) {}
    _model = null;
  }

  static bool _stop = false;
  static InferenceChat? _chat;
  static Future<void> stop() async {
    _stop = true;
    try {
      await _chat?.stopGeneration();
    } catch (_) {}
  }

  /// Streams the reply so far. [history] is the conversation before [text].
  static Stream<String> reply(List<Map<String, dynamic>> history, String text) async* {
    final model = await _load();
    final chat = await model.createChat(temperature: 0.7, topK: 40, topP: 0.95, modelType: ModelType.qwen, systemInstruction: _system);
    _chat = chat;
    _stop = false;
    try {
      // The last few turns, so it remembers the conversation (the model is small, so keep it short).
      final recent = history.where((m) => '${m['content'] ?? ''}'.trim().isNotEmpty && (m['role'] == 'user' || m['role'] == 'assistant')).toList();
      for (final m in recent.skip(recent.length > 6 ? recent.length - 6 : 0)) {
        final t = '${m['content']}';
        await chat.addQueryChunk(Message.text(text: t.length > 1200 ? t.substring(0, 1200) : t, isUser: m['role'] == 'user'));
      }
      await chat.addQueryChunk(Message.text(text: text, isUser: true));
      var out = '';
      await for (final r in chat.generateChatResponseAsync()) {
        if (_stop) break;
        if (r is TextResponse) {
          out += r.token;
          yield out;
        }
      }
    } finally {
      _chat = null;
      try {
        await chat.close();
      } catch (_) {}
    }
  }
}

/// Phone AI chats, kept on this phone (they never reach the PC or the sync server).
class PhoneChats {
  static const _key = 'phoneai.chats';

  static Future<List<Map<String, dynamic>>> _all() async {
    final p = await SharedPreferences.getInstance();
    try {
      return (jsonDecode(p.getString(_key) ?? '[]') as List).cast<Map<String, dynamic>>();
    } catch (_) {
      return [];
    }
  }

  static Future<void> _put(List<Map<String, dynamic>> all) async {
    final p = await SharedPreferences.getInstance();
    await p.setString(_key, jsonEncode(all));
  }

  /// Chats for the chat list (newest first), without their messages.
  static Future<List<Map<String, dynamic>>> list() async =>
      (await _all()).map((c) => {for (final e in c.entries) if (e.key != 'messages') e.key: e.value}).toList();

  static Future<List<Map<String, dynamic>>> messages(String id) async {
    final c = (await _all()).where((c) => c['id'] == id).firstOrNull;
    return ((c?['messages'] as List?) ?? []).cast<Map<String, dynamic>>();
  }

  static bool isPhone(String? id) => id != null && id.startsWith('phone-');

  /// Saves a chat's messages; returns its id (new chats get one).
  /// 5.12: a PC chat's id is never reused here (that copy would be hidden and duplicate the PC chat).
  static Future<String> save(String? id, List<Map<String, dynamic>> msgs) async {
    final all = await _all();
    final cid = isPhone(id) ? id! : 'phone-${DateTime.now().millisecondsSinceEpoch}';
    final first = msgs.firstWhere((m) => m['role'] == 'user', orElse: () => {'content': 'Phone AI chat'});
    final title = '${first['content']}'.replaceAll('\n', ' ');
    all.removeWhere((c) => c['id'] == cid);
    all.insert(0, {
      'id': cid,
      'title': title.length > 60 ? '${title.substring(0, 60)}…' : title,
      'providerId': PhoneAi.providerId,
      'model': PhoneAi.modelId,
      'updatedAt': DateTime.now().millisecondsSinceEpoch,
      'messages': msgs.length > 200 ? msgs.sublist(msgs.length - 200) : msgs,
    });
    await _put(all.take(50).toList());
    return cid;
  }

  static Future<void> delete(String id) async => _put((await _all())..removeWhere((c) => c['id'] == id));
}

/// Settings → Phone AI: download, status, remove.
class PhoneAiSettings extends StatefulWidget {
  const PhoneAiSettings({super.key});
  @override
  State<PhoneAiSettings> createState() => _PhoneAiSettingsState();
}

class _PhoneAiSettingsState extends State<PhoneAiSettings> {
  bool? _ready;
  String? _msg;

  @override
  void initState() {
    super.initState();
    _check();
  }

  Future<void> _check() async {
    final r = await PhoneAi.installed();
    if (mounted) setState(() => _ready = r);
  }

  Future<void> _download() async {
    setState(() => _msg = null);
    try {
      await PhoneAi.download();
      if (mounted) setState(() => _msg = 'Ready. Pick "${PhoneAi.label}" in the model list.');
    } catch (e) {
      if (mounted) setState(() => _msg = "The download didn't finish (${friendlyError(e)}). Try again on Wi-Fi.");
    }
    await _check();
  }

  Future<void> _remove() async {
    try {
      await PhoneAi.remove();
      if (mounted) setState(() => _msg = 'Removed. Your phone AI chats are still here.');
    } catch (e) {
      if (mounted) setState(() => _msg = friendlyError(e));
    }
    await _check();
  }

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.all(16),
      child: ValueListenableBuilder<int?>(
        valueListenable: PhoneAi.progress,
        builder: (context, pct, _) => Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          const Muted('A small AI that runs on this phone: no PC, no internet, nothing leaves the phone. '
              "It's quicker and simpler than your PC's AIs, so it suits short questions, drafts and translations."),
          const SizedBox(height: 12),
          if (pct != null) ...[
            LinearProgressIndicator(value: pct / 100),
            const SizedBox(height: 6),
            Text('Downloading… $pct%'),
          ] else if (_ready == null)
            const LinearProgressIndicator()
          else if (PhoneAi.lite)
            const Muted(PhoneAi.liteMessage)
          else if (_ready!)
            Wrap(spacing: 8, runSpacing: 8, crossAxisAlignment: WrapCrossAlignment.center, children: [
              const Text('✓ Downloaded'),
              OutlinedButton(onPressed: _remove, child: const Text('Remove')),
            ])
          else
            FilledButton.icon(onPressed: _download, icon: const Icon(Icons.download), label: const Text('Download (${PhoneAi.sizeText})')),
          if (_msg != null) Padding(padding: const EdgeInsets.only(top: 8), child: Muted(_msg!)),
        ]),
      ),
    );
  }
}
