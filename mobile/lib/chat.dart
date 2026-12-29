// Chat with any model your PC can reach: local (Ollama, LM Studio),
// subscriptions (Claude, ChatGPT) and API keys. Live link streams the reply;
// otherwise the PC runs it and the reply syncs back.
import 'dart:async';

import 'package:material_ui/material_ui.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:speech_to_text/speech_to_text.dart';
import 'package:image_picker/image_picker.dart';
import 'dart:convert';

import 'hub.dart';
import 'omnex_api.dart';
import 'theme.dart';
import 'ui.dart';
import 'phone_tools.dart';
import 'offline_ai.dart';

/// 5.12: the firewall's explanation from a PRIVACY_CONSENT_REQUIRED error (pure, for tests).
String privacyDetail(String error) => error.replaceFirst(RegExp(r'^.*PRIVACY_CONSENT_REQUIRED:\s*', dotAll: true), '').trim();

class ChatTab extends StatefulWidget {
  const ChatTab({super.key});
  @override
  State<ChatTab> createState() => _ChatTabState();
}

class _ChatTabState extends State<ChatTab> {
  List<Map<String, dynamic>> _convs = [];
  String? _error;
  bool _loading = true;
  final _search = TextEditingController();

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    final hub = HubScope.of(context);
    final local = await PhoneChats.list(); // 5.9: phone AI chats stay on the phone
    int at(Map<String, dynamic> c) => (c['updatedAt'] ?? 0) as int;
    try {
      final c = await hub.conversations();
      if (!mounted) return;
      setState(() {
        _convs = [...local, ...c]..sort((a, b) => at(b).compareTo(at(a)));
        _error = null;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _convs = local;
        _error = friendlyError(e);
        _loading = false;
      });
    }
  }

  void _open(Map<String, dynamic>? c) =>
      Navigator.of(context).push(MaterialPageRoute(builder: (_) => ChatScreen(conversation: c))).then((_) => _load());

  Future<void> _deletePhoneChat(Map<String, dynamic> c) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (d) => AlertDialog(
        title: const Text('Delete this chat?'),
        content: const Text('It is removed from this phone. Phone AI chats are not stored anywhere else.'),
        actions: [TextButton(onPressed: () => Navigator.pop(d, false), child: const Text('Cancel')), FilledButton(onPressed: () => Navigator.pop(d, true), child: const Text('Delete'))],
      ),
    );
    if (ok != true) return;
    await PhoneChats.delete(c['id'] as String);
    await _load();
  }

  @override
  Widget build(BuildContext context) {
    final q = _search.text.toLowerCase();
    // 5.9: archived chats stay in History on the PC; folders and tags show and are searchable.
    final open = _convs.where((c) => c['archived'] != 1 && c['archived'] != true).toList();
    final list = q.isEmpty ? open : open.where((c) => '${c['title']} ${c['model']} ${c['folder'] ?? ''} ${c['tags'] ?? ''}'.toLowerCase().contains(q)).toList();
    return Scaffold(
      floatingActionButton: FloatingActionButton.extended(onPressed: () => _open(null), icon: const Icon(Icons.add), label: const Text('New chat')),
      body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(padding: const EdgeInsets.fromLTRB(16, 16, 16, 96), children: [
          TextField(
            controller: _search,
            onChanged: (_) => setState(() {}),
            decoration: const InputDecoration(prefixIcon: Icon(Icons.search), hintText: 'Search chats'),
          ),
          if (_error != null) ErrorText(_error!),
          if (_loading) const Padding(padding: EdgeInsets.all(24), child: Center(child: CircularProgressIndicator())),
          if (!_loading && list.isEmpty && _error == null) const Padding(padding: EdgeInsets.all(24), child: Muted('No chats yet. Start one with New chat.')),
          for (final c in list)
            Card(
              child: ListTile(
                title: Text((c['title'] ?? 'Chat') as String, maxLines: 1, overflow: TextOverflow.ellipsis),
                subtitle: Text('${(c['folder'] ?? '') != '' ? '📁 ${c['folder']} · ' : ''}${providerLabel((c['providerId'] ?? '') as String)} · ${c['model'] ?? ''} · ${agoText((c['updatedAt'] ?? 0) as int)}',
                    maxLines: 1, overflow: TextOverflow.ellipsis),
                // 5.12: phone AI chats live only on this phone, so they can be deleted here.
                trailing: PhoneChats.isPhone(c['id'] as String?)
                    ? IconButton(tooltip: 'Delete this chat', icon: const Icon(Icons.delete_outline), onPressed: () => _deletePhoneChat(c))
                    : null,
                onTap: () => _open(c),
              ),
            ),
        ]),
      ),
    );
  }
}

class ChatScreen extends StatefulWidget {
  final Map<String, dynamic>? conversation;
  /// 5.8.4: text to start with (a shared link or text, or "Chat about this note").
  final String? initialText;
  /// 5.8.4: a picture shared from another app, attached to the first message.
  final ({String name, String data})? initialPhoto;
  const ChatScreen({super.key, this.conversation, this.initialText, this.initialPhoto});
  @override
  State<ChatScreen> createState() => _ChatScreenState();
}

class _ChatScreenState extends State<ChatScreen> {
  final _input = TextEditingController();
  final _scroll = ScrollController();
  List<Map<String, dynamic>> _msgs = [];
  String? _conv, _provider, _model, _error, _projectId;
  String _reply = '';
  /// N206: waiting for the home AI, or fetching an answer after a lost connection.
  String? _wait;
  bool _sending = false, _loading = true;
  /// 5.6: research the web for the next message (cited sources).
  bool _web = false;
  /// 5.6: photos to send with the next message (camera or gallery).
  final List<({String name, String data})> _photos = [];
  int _photosSent = 0;

  Future<void> _pickPhoto(ImageSource src) async {
    final f = await ImagePicker().pickImage(source: src, maxWidth: 1600, maxHeight: 1600, imageQuality: 80);
    if (f == null) return;
    final bytes = await f.readAsBytes();
    if (bytes.length > 6 * 1024 * 1024) {
      if (mounted) toast(context, 'That photo is too large.');
      return;
    }
    setState(() => _photos.add((name: f.name.isEmpty ? 'photo.jpg' : f.name, data: base64Encode(bytes))));
  }

  /// 5.6 push-to-talk: hold the mic, speak, release; the words go in the box.
  final _speech = SpeechToText();
  bool _listening = false;
  String _beforeTalk = '';

  Future<void> _talkStart() async {
    final ok = await _speech.initialize(onError: (e) => setState(() => _listening = false));
    if (!ok) {
      if (mounted) toast(context, "Speech recognition isn't available. Allow the microphone for Omnex in Android settings.");
      return;
    }
    _beforeTalk = _input.text.isEmpty ? '' : '${_input.text.trimRight()} ';
    setState(() => _listening = true);
    await _speech.listen(
      // On-device recognition when the phone supports it, so audio stays on the phone.
      listenOptions: SpeechListenOptions(onDevice: true, partialResults: true, cancelOnError: true),
      onResult: (r) => setState(() => _input.text = _beforeTalk + r.recognizedWords),
    );
  }

  Future<void> _talkStop() async {
    await _speech.stop();
    if (mounted) setState(() => _listening = false);
    // 5.8.4 (N128): voice messages. Letting go sends what you said (Settings → Voice to turn off).
    final p = await SharedPreferences.getInstance();
    if (!(p.getBool('voice.autoSend') ?? true)) return;
    await Future.delayed(const Duration(milliseconds: 500)); // the last words arrive just after stop
    if (mounted && _input.text.trim().isNotEmpty && _input.text.trim() != _beforeTalk.trim()) _send();
  }
  StreamSubscription<ChatUpdate>? _sub;

  @override
  void initState() {
    super.initState();
    final c = widget.conversation;
    _conv = c?['id'] as String?;
    _provider = c?['providerId'] as String?;
    _model = c?['model'] as String?;
    _projectId = c?['projectId'] as String?;
    if (widget.initialText != null) _input.text = widget.initialText!;
    if (widget.initialPhoto != null) _photos.add(widget.initialPhoto!);
    WidgetsBinding.instance.addPostFrameCallback((_) => _init());
  }

  @override
  void dispose() {
    _sub?.cancel();
    super.dispose();
  }

  /// 5.9: the phone AI is downloaded (offers "Answer on this phone" when the PC can't be reached).
  bool _phoneReady = false;
  bool get _onPhone => _provider == PhoneAi.providerId;

  Future<void> _init() async {
    PhoneAi.installed().then((r) {
      if (mounted) setState(() => _phoneReady = r);
    });
    // 5.12: a chat opened by id (handed off from the PC) continues on its own model.
    if (_provider == null && _conv != null && !PhoneChats.isPhone(_conv)) {
      try {
        final c = (await HubScope.of(context).conversations()).where((c) => c['id'] == _conv).firstOrNull;
        if (mounted && c != null && '${c['providerId'] ?? ''}'.isNotEmpty && '${c['model'] ?? ''}'.isNotEmpty) {
          setState(() {
            _provider = c['providerId'] as String;
            _model = c['model'] as String;
            _projectId ??= c['projectId'] as String?;
          });
        }
      } catch (_) {}
    }
    if (_provider == null) {
      final p = await SharedPreferences.getInstance();
      if (!mounted) return;
      setState(() {
        _provider = p.getString('chat.provider');
        _model = p.getString('chat.model');
      });
    }
    await _loadMessages();
  }

  Future<void> _loadMessages() async {
    if (_conv == null) {
      setState(() => _loading = false);
      return;
    }
    try {
      final m = PhoneChats.isPhone(_conv) ? await PhoneChats.messages(_conv!) : await HubScope.of(context).messages(_conv!);
      if (!mounted) return;
      setState(() {
        _msgs = m;
        _loading = false;
      });
      _toEnd();
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = friendlyError(e);
        _loading = false;
      });
    }
  }

  void _toEnd() => WidgetsBinding.instance.addPostFrameCallback((_) {
        if (_scroll.hasClients) _scroll.jumpTo(_scroll.position.maxScrollExtent);
      });

  Future<void> _pickModel() async {
    final picked = await showModalBottomSheet<(String, String)>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (_) => const FractionallySizedBox(heightFactor: 0.85, child: ModelPicker()),
    );
    if (picked == null || !mounted) return;
    // 5.12: phone AI chats stay on the phone and PC chats on the PC, so crossing over starts a new chat.
    final crossing = _conv != null && PhoneChats.isPhone(_conv) != (picked.$1 == PhoneAi.providerId);
    if (crossing) {
      toast(context, picked.$1 == PhoneAi.providerId ? 'Phone AI chats stay on this phone, so this starts a new chat.' : 'Your PC can\'t continue a phone AI chat, so this starts a new chat.');
    }
    setState(() {
      _provider = picked.$1;
      _model = picked.$2;
      if (crossing) {
        _conv = null;
        _msgs = [];
        _error = null;
      }
    });
    final p = await SharedPreferences.getInstance();
    await p.setString('chat.provider', picked.$1);
    await p.setString('chat.model', picked.$2);
  }

  Future<void> _send({String privacy = 'check', String? retryText}) async {
    final text = retryText ?? _input.text.trim();
    if ((text.isEmpty && _photos.isEmpty) || _sending) return;
    if (_provider == null || _model == null) {
      await _pickModel();
      if (_provider == null) return;
    }
    if (!mounted) return;
    if (_onPhone) return _sendPhone(text, save: true);
    final hub = HubScope.of(context);
    setState(() {
      _sending = true;
      _error = null;
      _reply = '';
      if (_msgs.isEmpty || _msgs.last['role'] != 'user' || _msgs.last['content'] != text) {
        _msgs = [..._msgs, {'id': 'local-${_msgs.length}', 'role': 'user', 'content': text, 'status': 'complete'}];
      }
      if (retryText == null) _input.clear();
      _photosSent = _photos.length;
    });
    _toEnd();
    // 5.12: through the sync server only the first photo travels; say so instead of dropping them silently.
    if (!hub.live && _photos.length > 1) toast(context, 'Through the sync server only the first photo is sent. Use the live link to send all of them.');
    final done = Completer<void>();
    final phone = await phoneContext();
    // 5.12: the privacy firewall's question. Asked after this send ends, so the photos are still here for the retry.
    String? consent;
    _sub = hub
        .chat(
            conversationId: PhoneChats.isPhone(_conv) ? null : _conv,
            projectId: _projectId,
            providerId: _provider!,
            model: _model!,
            text: text,
            privacy: privacy,
            web: _web,
            images: List.of(_photos),
            phone: phone)
        .listen(
      (u) {
        if (u.error != null && u.error!.contains('PRIVACY_CONSENT_REQUIRED')) {
          consent = privacyDetail(u.error!);
          setState(() => _conv = u.conversationId ?? _conv);
          if (!done.isCompleted) done.complete();
          return;
        }
        setState(() {
          _conv = u.conversationId ?? _conv;
          _reply = u.text;
          _wait = u.done ? null : u.wait;
          if (u.error != null) _error = u.error;
        });
        _toEnd();
      },
      onError: (Object e) {
        final s = e.toString();
        if (s.contains('PRIVACY_CONSENT_REQUIRED')) {
          consent = privacyDetail(s);
        } else {
          setState(() => _error = friendlyError(e));
        }
        if (!done.isCompleted) done.complete();
      },
      onDone: () {
        if (!done.isCompleted) done.complete();
      },
      cancelOnError: true,
    );
    await done.future;
    await _sub?.cancel();
    if (!mounted) return;
    final ask = consent;
    if (ask != null) {
      setState(() {
        _sending = false;
        _reply = '';
      });
      await _askPrivacy(text, ask);
      return;
    }
    // Photos stay attached until a send works.
    if (_error == null && _photosSent > 0) setState(() => _photos.clear());
    setState(() => _sending = false);
    await _loadMessages();
    if (mounted) setState(() { _reply = ''; _wait = null; });
  }

  /// 5.9: answers on the phone. [save] keeps it as a phone AI chat; otherwise (a PC chat the PC couldn't
  /// answer) the reply shows here only, marked as answered on the phone.
  Future<void> _sendPhone(String text, {required bool save}) async {
    if (_photos.isNotEmpty) {
      toast(context, "The phone AI reads text only, so the photos weren't sent.");
      setState(() => _photos.clear());
    }
    final before = _msgs.isNotEmpty && _msgs.last['role'] == 'user' && _msgs.last['content'] == text ? _msgs.sublist(0, _msgs.length - 1) : List.of(_msgs);
    setState(() {
      _sending = true;
      _error = null;
      _reply = '';
      if (_msgs.isEmpty || _msgs.last['role'] != 'user' || _msgs.last['content'] != text) {
        _msgs = [..._msgs, {'id': 'local-${_msgs.length}', 'role': 'user', 'content': text, 'status': 'complete'}];
      }
      if (save) _input.clear();
    });
    _toEnd();
    var out = '';
    try {
      await for (final t in PhoneAi.reply(before, text)) {
        out = t;
        if (!mounted) return;
        setState(() => _reply = out);
        _toEnd();
      }
    } catch (e) {
      if (mounted) setState(() => _error = friendlyError(e));
    }
    if (!mounted) return;
    setState(() {
      if (out.trim().isNotEmpty) {
        _msgs = [..._msgs, {'id': 'local-${_msgs.length}', 'role': 'assistant', 'content': save ? out.trim() : '${out.trim()}\n\n_(Answered on this phone: your PC could not be reached.)_', 'status': 'complete'}];
      }
      _sending = false;
      _reply = '';
    });
    // 5.12: never under a PC chat's id (PhoneChats.save starts a new phone chat then).
    if (save) _conv = await PhoneChats.save(_conv, _msgs);
    _toEnd();
  }

  Future<void> _askPrivacy(String text, String detail) async {
    final choice = await showDialog<String>(
      context: context,
      builder: (c) => AlertDialog(
        title: const Text('Sensitive information'),
        content: Text(detail.isEmpty ? 'The privacy firewall found something sensitive in this message.' : detail),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c), child: const Text('Cancel')),
          TextButton(onPressed: () => Navigator.pop(c, 'redact'), child: const Text('Hide it and send')),
          FilledButton(onPressed: () => Navigator.pop(c, 'allow'), child: const Text('Send anyway')),
        ],
      ),
    );
    if (choice != null && mounted) {
      setState(() => _sending = false);
      await _send(privacy: choice, retryText: text);
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = PaletteScope.of(context);
    final hub = HubScope.of(context);
    return Scaffold(
      appBar: AppBar(
        title: Text((widget.conversation?['title'] ?? 'New chat') as String, overflow: TextOverflow.ellipsis),
        actions: [
          if (_sending && (hub.live || _onPhone)) IconButton(tooltip: 'Stop', icon: const Icon(Icons.stop_circle_outlined), onPressed: _onPhone ? PhoneAi.stop : hub.cancelChat),
          // 5.9: hand this chat to the PC (phone AI chats stay on the phone).
          if (_conv != null && !PhoneChats.isPhone(_conv))
            IconButton(
              tooltip: 'Continue on PC',
              icon: const Icon(Icons.computer_outlined),
              onPressed: () async {
                try {
                  await OmnexApi().relay(kind: 'control', payload: {'type': 'openChat', 'id': _conv});
                  if (context.mounted) ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Opening this chat on your PC…')));
                } catch (e) {
                  if (context.mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(friendlyError(e))));
                }
              },
            ),
        ],
      ),
      body: Column(children: [
        Expanded(
          child: _loading
              ? const Center(child: CircularProgressIndicator())
              : ListView(controller: _scroll, padding: const EdgeInsets.all(12), children: [
                  if (_msgs.isEmpty && !_sending)
                    Padding(
                        padding: const EdgeInsets.all(24),
                        child: Muted(_onPhone
                            ? 'This AI runs on your phone: no PC or internet needed, and the chat stays on this phone.'
                            : hub.live
                                ? 'Replies stream live from your PC.'
                                : 'Your PC runs the chat; the reply appears when it syncs (a few seconds).')),
                  for (final m in _msgs) Bubble(m),
                  if (_sending) Bubble({'role': 'assistant', 'content': _reply.isEmpty ? (_wait ?? '…') : (_wait == null ? _reply : '$_reply\n\n_${_wait}_'), 'status': 'streaming'}),
                  if (_error != null) ErrorText(_error!),
                  // 5.9: the PC couldn't answer; the phone AI can.
                  if (_error != null && !_sending && !_onPhone && _phoneReady && _msgs.isNotEmpty && _msgs.last['role'] == 'user')
                    Align(
                      alignment: Alignment.centerLeft,
                      child: OutlinedButton.icon(
                        icon: const Icon(Icons.phone_android),
                        label: const Text('Answer on this phone'),
                        onPressed: () => _sendPhone('${_msgs.last['content']}', save: false),
                      ),
                    ),
                ]),
        ),
        Material(
          color: p.panel,
          child: SafeArea(
            top: false,
            child: Padding(
              padding: const EdgeInsets.fromLTRB(8, 6, 8, 8),
              child: Column(children: [
                InkWell(
                  onTap: _sending ? null : _pickModel,
                  child: Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                    child: Row(children: [
                      Icon(Icons.memory, size: 16, color: p.accent),
                      const SizedBox(width: 6),
                      Expanded(
                          child: Text(_model == null ? 'Choose a model' : '${providerLabel(_provider!)} · $_model',
                              overflow: TextOverflow.ellipsis, style: TextStyle(color: p.accent, fontSize: 13))),
                      Icon(Icons.expand_more, size: 18, color: p.muted),
                    ]),
                  ),
                ),
                if (_photos.isNotEmpty)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 4),
                    child: Wrap(spacing: 6, children: [
                      for (var i = 0; i < _photos.length; i++)
                        InputChip(
                          avatar: const Icon(Icons.image_outlined, size: 18),
                          label: Text(_photos[i].name, overflow: TextOverflow.ellipsis),
                          onDeleted: () => setState(() => _photos.removeAt(i)),
                        ),
                    ]),
                  ),
                Row(children: [
                  PopupMenuButton<ImageSource>(
                    tooltip: 'Add a photo',
                    icon: Icon(Icons.add_photo_alternate_outlined, color: p.muted),
                    enabled: !_sending,
                    onSelected: _pickPhoto,
                    itemBuilder: (_) => const [
                      PopupMenuItem(value: ImageSource.camera, child: Text('Take a photo')),
                      PopupMenuItem(value: ImageSource.gallery, child: Text('Choose from gallery')),
                    ],
                  ),
                  IconButton(
                    tooltip: _web ? 'Web research on: searches the web and cites sources' : 'Research the web for this message',
                    isSelected: _web,
                    onPressed: _sending ? null : () => setState(() => _web = !_web),
                    icon: Icon(Icons.public, color: _web ? p.accent : p.muted),
                  ),
                  Expanded(
                    child: TextField(
                      controller: _input,
                      minLines: 1,
                      maxLines: 6,
                      textInputAction: TextInputAction.newline,
                      decoration: const InputDecoration(hintText: 'Message', isDense: true),
                    ),
                  ),
                  const SizedBox(width: 6),
                  GestureDetector(
                    onLongPressStart: _sending ? null : (_) => _talkStart(),
                    onLongPressEnd: (_) => _talkStop(),
                    child: IconButton(
                      tooltip: 'Hold to send a voice message',
                      onPressed: () => toast(context, "Hold the mic and speak; let go to send it to your PC's AI."),
                      icon: Icon(_listening ? Icons.mic : Icons.mic_none, color: _listening ? p.bad : p.muted),
                    ),
                  ),
                  IconButton.filled(onPressed: _sending ? null : () => _send(), icon: const Icon(Icons.arrow_upward)),
                ]),
              ]),
            ),
          ),
        ),
      ]),
    );
  }
}

class Bubble extends StatelessWidget {
  final Map<String, dynamic> m;
  const Bubble(this.m, {super.key});
  @override
  Widget build(BuildContext context) {
    final p = PaletteScope.of(context);
    final mine = m['role'] == 'user';
    final err = m['status'] == 'error';
    return Align(
      alignment: mine ? Alignment.centerRight : Alignment.centerLeft,
      child: Container(
        constraints: BoxConstraints(maxWidth: MediaQuery.sizeOf(context).width * 0.86),
        margin: const EdgeInsets.symmetric(vertical: 4),
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
        decoration: BoxDecoration(
          color: mine ? p.accentDeep.withValues(alpha: 0.35) : p.panel,
          borderRadius: BorderRadius.circular(14),
          border: err ? Border.all(color: p.bad) : null,
        ),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          SelectableText(
            err && ((m['content'] ?? '') as String).isEmpty ? (m['error'] ?? 'Error') as String : (mine ? (m['content'] ?? '') as String : withoutPhoneBlocks((m['content'] ?? '') as String)),
            style: TextStyle(color: p.text, height: 1.35),
          ),
          // 5.9: events, reminders and map searches the AI suggested; nothing happens until you tap.
          if (!mine && m['status'] != 'streaming') for (final a in phoneActions((m['content'] ?? '') as String)) PhoneActionCard(a),
        ]),
      ),
    );
  }
}

/// Every model the PC can reach, grouped Local / Subscriptions / API keys, with search.
class ModelPicker extends StatefulWidget {
  const ModelPicker({super.key});
  @override
  State<ModelPicker> createState() => _ModelPickerState();
}

class _ModelPickerState extends State<ModelPicker> {
  List<ModelGroup> _groups = [];
  bool _loading = true;
  String? _error;
  final _q = TextEditingController();
  bool _phone = false;

  @override
  void initState() {
    super.initState();
    PhoneAi.installed().then((r) {
      if (mounted) setState(() => _phone = r);
    });
    WidgetsBinding.instance.addPostFrameCallback((_) async {
      try {
        final g = await HubScope.of(context).models();
        if (mounted) setState(() => _groups = g);
      } catch (e) {
        if (mounted) setState(() => _error = friendlyError(e));
      } finally {
        if (mounted) setState(() => _loading = false);
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    final p = PaletteScope.of(context);
    final q = _q.text.toLowerCase();
    const order = [('local', 'Local on your PC'), ('subscription', 'Your subscriptions'), ('api', 'API keys')];
    return Column(children: [
      Padding(
        padding: const EdgeInsets.symmetric(horizontal: 16),
        child: TextField(controller: _q, onChanged: (_) => setState(() {}), decoration: const InputDecoration(prefixIcon: Icon(Icons.search), hintText: 'Search models')),
      ),
      Expanded(
        child: _loading
            ? const Center(child: CircularProgressIndicator())
            : ListView(padding: const EdgeInsets.all(16), children: [
                // 5.9: the AI on this phone (works with no PC and no internet).
                const SectionTitle('On this phone'),
                ListTile(
                  dense: true,
                  leading: const Icon(Icons.phone_android),
                  title: const Text(PhoneAi.label),
                  subtitle: Text(_phone ? 'Works with no PC and no internet' : 'Download it first: Settings → Phone AI (${PhoneAi.sizeText})'),
                  enabled: _phone,
                  onTap: () => Navigator.pop(context, (PhoneAi.providerId, PhoneAi.modelId)),
                ),
                if (_error != null) ErrorText(_error!),
                for (final (g, title) in order) ...[
                  if (_groups.any((x) => x.group == g)) SectionTitle(title),
                  for (final pg in _groups.where((x) => x.group == g)) ...[
                    Padding(
                      padding: const EdgeInsets.only(top: 8, bottom: 2),
                      child: Text(pg.label, style: TextStyle(fontWeight: FontWeight.w700, color: pg.available ? p.text : p.muted)),
                    ),
                    if (!pg.available) Muted(pg.detail ?? 'Not available right now'),
                    if (pg.available && pg.models.isEmpty) const Muted('No models found'),
                    for (final m in pg.models.where((m) => q.isEmpty || '${pg.label} ${m.label} ${m.id}'.toLowerCase().contains(q)))
                      ListTile(
                        dense: true,
                        title: Text(m.label),
                        subtitle: m.label == m.id ? null : Text(m.id),
                        enabled: pg.available,
                        onTap: () => Navigator.pop(context, (pg.providerId, m.id)),
                      ),
                  ],
                ],
                if (_groups.isEmpty && _error == null) const Muted('No models yet. Your PC publishes its models every 10 minutes, or right away over the live link.'),
              ]),
      ),
    ]);
  }
}
