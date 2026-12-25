// Phone voice update: the microphone, the phone's own speech models, the PC round trip and playback.
// - "Hey Omnex" is heard ON THE PHONE: Silero voice-activity detection finds bursts of speech and a
//   small streaming English model (sherpa-onnx zipformer, about 44 MB, downloaded once from its
//   official source and checked by SHA-256) turns each burst into text for voice_wake.dart.
//   No audio leaves the phone until the wake phrase is heard or the mic button is tapped.
// - Hands-free runs in an Android foreground service (persistent notification; Android shows its mic
//   indicator). It keeps listening with the screen off while Omnex stays open in the background.
//   Swiping Omnex away from recent apps stops it.
// - Replies play in the voice the PC sends (the owner's main voice or the fast Kokoro twin). The phone's
//   own Android voice speaks only the short "your PC isn't reachable" message.
import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:math' as math;

import 'package:android_intent_plus/android_intent.dart';
import 'package:audioplayers/audioplayers.dart';
import 'package:crypto/crypto.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart' show rootBundle;
import 'package:flutter_foreground_task/flutter_foreground_task.dart';
import 'package:flutter_tts/flutter_tts.dart';
import 'package:path_provider/path_provider.dart';
import 'package:record/record.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:sherpa_onnx/sherpa_onnx.dart' as sherpa;
import 'package:speech_to_text/speech_to_text.dart';
import 'package:uuid/uuid.dart';
import 'package:url_launcher/url_launcher.dart';

import 'hub.dart';
import 'live_link.dart' show LiveError, isTransportError;
import 'local_voice.dart';
import 'notes_api.dart';
import 'offline_ai.dart' show PhoneAi;
import 'phone_bridge.dart';
import 'voice_api.dart';
import 'voice_flow.dart';
import 'voice_route.dart';
import 'voice_stream.dart';
import 'wake_profile.dart';

// ---------------------------------------------------------------- models

class ModelFile {
  final String name, url, sha256;
  final int size;
  const ModelFile(this.name, this.url, this.sha256, this.size);
}

const _hf = 'https://huggingface.co/csukuangfj/sherpa-onnx-streaming-zipformer-en-20M-2023-02-17/resolve/d42f2d9f7ca24806fb667456a18a9f1b60f70d16';

/// The wake models, from k2-fsa's official releases (Apache-2.0). Checked by SHA-256 after download.
const voiceModels = [
  ModelFile('silero_vad.onnx', 'https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/silero_vad.onnx', '9e2449e1087496d8d4caba907f23e0bd3f78d91fa552479bb9c23ac09cbb1fd6', 643854),
  ModelFile('encoder.int8.onnx', '$_hf/encoder-epoch-99-avg-1.int8.onnx', '3810755ce7c3ab26b42a8bcf39d191308fa27fb0f53358823ba46141d03b7eb3', 42845182),
  ModelFile('decoder.int8.onnx', '$_hf/decoder-epoch-99-avg-1.int8.onnx', '21e2a2acd961b3ac72f55be2f10f1a285e1b0b0ba010d7c0b6eab141411b163c', 539499),
  ModelFile('joiner.int8.onnx', '$_hf/joiner-epoch-99-avg-1.int8.onnx', 'e085d73b593cf9b0707f370dbd656d58327d3fe36d80d849202ef81df02cb01e', 259572),
  ModelFile('tokens.txt', '$_hf/tokens.txt', '49e3c2646595fd907228b3c6787069658f67b17377c60aeb8619c4551b2316fb', 5048),
];

int get voiceModelBytes => voiceModels.fold(0, (a, m) => a + m.size);

Future<Directory> voiceModelDir() async {
  final d = Directory('${(await getApplicationSupportDirectory()).path}/voice-models');
  await d.create(recursive: true);
  return d;
}

Future<String> _sha256Of(File f) async => (await sha256.bind(f.openRead()).first).toString();

/// Whether every model file is there with the right size (the checksum was checked on download).
Future<bool> voiceModelsReady() async {
  final d = await voiceModelDir();
  for (final m in voiceModels) {
    final f = File('${d.path}/${m.name}');
    if (!await f.exists() || await f.length() != m.size) return false;
  }
  return true;
}

/// Downloads the missing model files. [progress] gets 0..1.
Future<void> downloadVoiceModels(void Function(double) progress) async {
  final d = await voiceModelDir();
  final http = HttpClient()..connectionTimeout = const Duration(seconds: 15);
  var done = 0;
  try {
    for (final m in voiceModels) {
      final f = File('${d.path}/${m.name}');
      if (await f.exists() && await f.length() == m.size) {
        done += m.size;
        continue;
      }
      final part = File('${f.path}.part');
      final req = await http.getUrl(Uri.parse(m.url));
      final res = await req.close();
      if (res.statusCode != 200) throw HttpException('The voice model download answered ${res.statusCode}.');
      final sink = part.openWrite();
      await for (final c in res) {
        sink.add(c);
        done += c.length;
        progress(math.min(1, done / voiceModelBytes));
      }
      await sink.close();
      if (await _sha256Of(part) != m.sha256) {
        await part.delete();
        throw const FileSystemException('A downloaded voice model was damaged (checksum mismatch). Try again.');
      }
      await part.rename(f.path);
    }
    progress(1);
  } finally {
    http.close(force: true);
  }
}

// ---------------------------------------------------------------- foreground service

@pragma('vm:entry-point')
void voiceServiceStart() => FlutterForegroundTask.setTaskHandler(_KeepAlive());

/// The service only keeps Omnex running with its notification; listening happens in the app.
class _KeepAlive extends TaskHandler {
  @override
  Future<void> onStart(DateTime timestamp, TaskStarter starter) async {}
  @override
  void onRepeatEvent(DateTime timestamp) {}
  @override
  Future<void> onDestroy(DateTime timestamp, bool isTimeout) async {}
}

// ---------------------------------------------------------------- the engine

class VoiceEngine extends ChangeNotifier {
  final Hub hub;
  final VoiceFlow flow = VoiceFlow();
  final _rec = AudioRecorder();
  final _player = AudioPlayer();
  final _tts = FlutterTts();
  StreamSubscription<Uint8List>? _mic;
  sherpa.VoiceActivityDetector? _vad;
  sherpa.OnlineRecognizer? _asr;
  final _energy = EnergyVad();
  final List<double> _pending = [];
  /// The last few seconds of audio: the detector's speech bursts start a little late, so the wake check
  /// reads from here with some lead-in (2 s of lead-in; see the PR notes for the PC clip test).
  final List<double> _recent = [];
  bool _busy = false;
  bool modelsReady = false;
  double? downloading;
  String error = '';
  final List<String> log = [];
  // Phone voice 9.5
  final phone = AndroidPhone();
  late final LocalVoice local = LocalVoice(device: phone, saveNote: _saveNote, ai: _phoneAi);
  /// The owner's trained wake check (null until trained on the Voice screen).
  WakeProfile? wakeProfile;
  Float32List? _primer;
  StreamPlayer? _stream;
  /// The PC has no streamed route (older Omnex): use /v1/voice.
  bool _noStream = false;
  /// "Main voice, started in 0.4 s" for the last streamed reply.
  String voiceNote = '';
  Completer<String>? _enroll;

  static const wakeKey = 'voice.wakeProfile';

  VoiceEngine(this.hub) {
    flow.matcher = (t) => wakeCheck(t, wakeProfile, phrase: flow.wakePhrase);
  }

  static const _window = 512; // 32 ms at 16 kHz (Silero's window)

  bool get handsFree => flow.handsFree;

  Future<void> init() async {
    modelsReady = await voiceModelsReady();
    try {
      wakeProfile = WakeProfile.fromJson((await SharedPreferences.getInstance()).getString(wakeKey));
    } catch (_) {}
    notifyListeners();
  }

  Future<void> getModels() async {
    downloading = 0;
    error = '';
    notifyListeners();
    try {
      await downloadVoiceModels((p) {
        downloading = p;
        notifyListeners();
      });
      modelsReady = true;
    } catch (e) {
      error = e.toString();
    } finally {
      downloading = null;
      notifyListeners();
    }
  }

  void _loadModels() {
    if (_vad != null || !modelsReady) return;
    sherpa.initBindings();
    final dir = voiceModelDirSync!;
    _vad = sherpa.VoiceActivityDetector(
      config: sherpa.VadModelConfig(
        sileroVad: sherpa.SileroVadModelConfig(model: '$dir/silero_vad.onnx', minSilenceDuration: 0.35, minSpeechDuration: 0.2, maxSpeechDuration: 5),
        numThreads: 1,
        debug: false,
      ),
      bufferSizeInSeconds: 10,
    );
    _asr = sherpa.OnlineRecognizer(sherpa.OnlineRecognizerConfig(
      model: sherpa.OnlineModelConfig(
        transducer: sherpa.OnlineTransducerModelConfig(encoder: '$dir/encoder.int8.onnx', decoder: '$dir/decoder.int8.onnx', joiner: '$dir/joiner.int8.onnx'),
        tokens: '$dir/tokens.txt',
        numThreads: 2,
        debug: false,
      ),
      enableEndpoint: false,
    ));
  }

  static String? voiceModelDirSync;

  /// Text for a short recording, on the phone.
  String _transcribe(Float32List samples) {
    final asr = _asr;
    if (asr == null) return '';
    final s = asr.createStream();
    // Half a second of silence first: a fresh stream mishears its first syllables otherwise.
    s.acceptWaveform(samples: Float32List(8000), sampleRate: 16000);
    // 9.5: and a short spoken primer, so the start of the real words isn't dropped (voice_route.dart).
    var prefix = '';
    final p = _primer;
    if (p != null) {
      s.acceptWaveform(samples: p, sampleRate: 16000);
      s.acceptWaveform(samples: Float32List(12800), sampleRate: 16000);
      while (asr.isReady(s)) {
        asr.decode(s);
      }
      prefix = asr.getResult(s).text;
    }
    s.acceptWaveform(samples: samples, sampleRate: 16000);
    s.acceptWaveform(samples: Float32List(8000), sampleRate: 16000); // tail padding
    s.inputFinished();
    while (asr.isReady(s)) {
      asr.decode(s);
    }
    final text = asr.getResult(s).text;
    s.free();
    return primedSuffix(text, prefix);
  }

  Future<void> _loadPrimer() async {
    if (_primer != null) return;
    try {
      final b = await rootBundle.load('assets/voice/primer.pcm');
      _primer = pcm16ToFloat(b.buffer.asUint8List(b.offsetInBytes, b.lengthInBytes));
    } catch (_) {}
  }

  Future<bool> _openMic() async {
    if (_mic != null) return true;
    if (!await _rec.hasPermission()) {
      error = 'Omnex needs the microphone. Allow it in Android settings.';
      notifyListeners();
      return false;
    }
    voiceModelDirSync ??= (await voiceModelDir()).path;
    await _loadPrimer();
    try {
      _loadModels();
    } catch (e) {
      error = 'The voice models could not load: $e';
    }
    final stream = await _rec.startStream(const RecordConfig(encoder: AudioEncoder.pcm16bits, sampleRate: 16000, numChannels: 1, echoCancel: true, noiseSuppress: true));
    _mic = stream.listen(_onAudio);
    return true;
  }

  Future<void> _closeMic() async {
    await _mic?.cancel();
    _mic = null;
    await _rec.stop();
    _vad?.clear();
    _pending.clear();
    _recent.clear();
  }

  void _onAudio(Uint8List bytes) {
    // While a reply plays, the phone doesn't listen to itself.
    if (flow.phase == VoicePhase.speaking || flow.phase == VoicePhase.sending) return;
    _pending.addAll(pcm16ToFloat(bytes));
    while (_pending.length >= _window) {
      final frame = Float32List.fromList(_pending.sublist(0, _window));
      _pending.removeRange(0, _window);
      _recent.addAll(frame);
      if (_recent.length > 7 * 16000) _recent.removeRange(0, _recent.length - 7 * 16000);
      final vad = _vad;
      bool speech;
      if (vad != null) {
        vad.acceptWaveform(frame);
        speech = vad.isDetected();
      } else {
        speech = _energy.isSpeech(frame);
      }
      _run(flow.onFrame(frame, speech));
      final enroll = _enroll;
      if (vad != null && enroll != null) {
        while (!vad.isEmpty()) {
          final seg = vad.front();
          vad.pop();
          final want = math.min(_recent.length, seg.samples.length + 32000);
          final text = _transcribe(Float32List.fromList(_recent.sublist(_recent.length - want)));
          if (!enroll.isCompleted && text.trim().isNotEmpty) enroll.complete(text);
        }
        continue;
      }
      if (vad != null) {
        if (flow.phase == VoicePhase.waiting) {
          while (!vad.isEmpty()) {
            final seg = vad.front();
            vad.pop();
            final want = math.min(_recent.length, seg.samples.length + 32000);
            final burst = Float32List.fromList(_recent.sublist(_recent.length - want));
            final text = _transcribe(burst);
            if (text.trim().isNotEmpty) _run(flow.onWakeText(text, burst));
          }
        } else if (!vad.isEmpty()) {
          vad.clear();
        }
      }
    }
    notifyListeners();
  }

  // ---------- controls ----------

  Future<void> talk() async {
    error = '';
    if (!hub.live && !modelsReady) return _talkAndroid();
    if (!await _openMic()) return;
    _run(flow.pushToTalk());
    notifyListeners();
  }

  Future<void> setHandsFree(bool on) async {
    error = '';
    if (on) {
      if (!modelsReady) {
        error = 'Get the wake word model first (about ${(voiceModelBytes / 1e6).round()} MB, once).';
        notifyListeners();
        return;
      }
      if (!await _openMic()) return;
      await _startService();
      flow.wakePhrase = 'Hey Omnex';
      _run(flow.startHandsFree());
    } else {
      flow.stop();
      await _closeMic();
      await FlutterForegroundTask.stopService();
    }
    notifyListeners();
  }

  Future<void> _startService() async {
    if (!Platform.isAndroid) return;
    await FlutterForegroundTask.requestNotificationPermission();
    FlutterForegroundTask.init(
      androidNotificationOptions: AndroidNotificationOptions(channelId: 'omnex_voice', channelName: 'Hey Omnex', channelDescription: 'Shown while Omnex listens for “Hey Omnex”.'),
      iosNotificationOptions: const IOSNotificationOptions(),
      foregroundTaskOptions: ForegroundTaskOptions(eventAction: ForegroundTaskEventAction.nothing(), allowWakeLock: true),
    );
    if (await FlutterForegroundTask.isRunningService) return;
    await FlutterForegroundTask.startService(
      serviceTypes: const [ForegroundServiceTypes.microphone],
      notificationTitle: 'Listening for “Hey Omnex”',
      notificationText: 'Audio stays on this phone until you say the wake phrase. Open Omnex to stop.',
      callback: voiceServiceStart,
    );
  }

  final _stt = SpeechToText();

  /// No PC and no phone speech model: Android's own recognizer hears one command.
  Future<void> _talkAndroid() async {
    if (!await _stt.initialize()) {
      error = "Speech recognition isn't available. Allow the microphone for Omnex in Android settings.";
      notifyListeners();
      return;
    }
    flow.phase = VoicePhase.command;
    flow.status = 'Listening… speak now';
    notifyListeners();
    var handled = false;
    await _stt.listen(
      listenOptions: SpeechListenOptions(onDevice: true, partialResults: false, cancelOnError: true, listenFor: const Duration(seconds: 8), pauseFor: const Duration(seconds: 2)),
      onResult: (r) {
        if (!r.finalResult || handled) return;
        handled = true;
        if (r.recognizedWords.trim().isEmpty) {
          flow.stop();
          notifyListeners();
          return;
        }
        flow.phase = VoicePhase.sending;
        flow.heard = r.recognizedWords;
        unawaited(_guard(() => _command(text: r.recognizedWords)));
      },
    );
  }

  // ---------- training "Hey Omnex" on the owner ----------

  /// The next thing said, as the phone's speech model hears it ('' after [wait] of nothing).
  Future<String> hearOnce({Duration wait = const Duration(seconds: 8)}) async {
    if (!modelsReady) throw StateError('Get the wake word model first.');
    final c = _enroll = Completer<String>();
    if (!await _openMic()) {
      _enroll = null;
      return '';
    }
    final t = Timer(wait, () {
      if (!c.isCompleted) c.complete('');
    });
    final text = await c.future;
    t.cancel();
    _enroll = null;
    if (!handsFree) await _closeMic();
    return text;
  }

  Future<void> saveWakeProfile(WakeProfile? p) async {
    wakeProfile = p;
    final prefs = await SharedPreferences.getInstance();
    if (p == null) {
      await prefs.remove(wakeKey);
    } else {
      await prefs.setString(wakeKey, jsonEncode(p.toJson()));
    }
    notifyListeners();
  }

  /// A tapped Confirm or Cancel.
  void answer(bool yes) => _run(flow.answer(yes));

  /// A typed command (no microphone).
  Future<void> send(String text) async {
    flow.phase = VoicePhase.sending;
    flow.heard = text;
    notifyListeners();
    await _guard(() => _command(text: text));
  }

  // ---------- effects ----------

  void _run(List<Effect> effects) {
    for (final e in effects) {
      unawaited(_do(e));
    }
  }

  Future<void> _do(Effect e) async {
    switch (e) {
      case Beep():
        await _beep();
      case SendAudio(:final wav):
        await _guard(() => _command(wav: wav));
      case SendConfirm(:final id, :final yes):
        await _guard(() async => LocalVoice.isLocal(id) ? _local(await local.confirm(id, yes), '') : _pc(voiceRequest(confirmId: id, yes: yes)));
      case PlayReply(:final reply):
        await _play(reply);
      case SayLocal(:final text):
        await _sayLocal(text);
      case HearAnswer(:final samples):
        _run(flow.onAnswerText(_transcribe(samples)));
    }
    notifyListeners();
  }

  /// One command at a time.
  Future<void> _guard(Future<void> Function() f) async {
    if (_busy) return;
    _busy = true;
    notifyListeners();
    try {
      await f();
    } finally {
      _busy = false;
      notifyListeners();
    }
  }

  /// 16 kHz mono WAV → samples (for the phone's own speech model).
  static Float32List _samplesOf(Uint8List wav) => pcm16ToFloat(Uint8List.sublistView(wav, wav.length >= 44 ? 44 : 0));

  /// 9.5: a spoken ([wav]) or typed ([text]) command: on the phone, on the PC, or both (voice_route.dart).
  Future<void> _command({Uint8List? wav, String? text}) async {
    final pcUp = hub.live;
    if (text != null) {
      final lr = await local.handle(text, pcReachable: pcUp);
      if (lr != null) return _local(lr, text);
      return _pc(voiceRequest(text: text), heard: text);
    }
    final phoneText = wav != null && _asr != null ? _transcribe(_samplesOf(wav)) : null;
    switch (routeCommand(phoneText: phoneText, pcUp: pcUp)) {
      case VoiceRoute.offline:
        if (phoneText == null || phoneText.trim().isEmpty) {
          _run(flow.onFailed(modelsReady
              ? "Your PC isn't reachable and I didn't catch that. Try again."
              : "Your PC isn't reachable. Get the wake word model on the Voice screen so the phone can understand commands by itself."));
          return;
        }
        return _local((await local.handle(phoneText, pcReachable: false))!, phoneText);
      case VoiceRoute.checkThenPhone:
        // The PC's whisper hears names and words better; the phone then does it.
        var heard = phoneText!;
        try {
          final h = await hub.voiceHear(wav!);
          if (h.trim().isNotEmpty) heard = h;
        } catch (_) {}
        final lr = await local.handle(heard, pcReachable: hub.live);
        if (lr != null) return _local(lr, heard);
        return _pc(voiceRequest(text: heard), heard: heard);
      case VoiceRoute.pc:
        return _pc(voiceRequest(wav: wav), heard: phoneText);
    }
  }

  /// Shows and speaks the phone's own answer.
  void _local(LocalReply lr, String heard) {
    final r = VoiceReply(heard: heard, status: lr.status, reply: lr.reply, via: 'phone', actions: lr.actions, confirmId: lr.confirmId);
    if (heard.isNotEmpty) log.insert(0, '“$heard” → ${lr.reply} (phone)');
    if (log.length > 20) log.removeLast();
    voiceNote = 'Done on this phone';
    _run(flow.onReply(r));
  }

  /// A turn on the PC: streamed when the PC can, else one reply. [heard]: what the phone heard itself,
  /// used when the PC drops out.
  Future<void> _pc(Map<String, dynamic> body, {String? heard}) async {
    try {
      if (_noStream) {
        final r = await hub.voice(body);
        _logReply(r);
        voiceNote = r.voiceLabel;
        _run(flow.onReply(r));
      } else {
        await _streamed(body);
      }
    } catch (e) {
      if (e is LiveError && e.status == 404 && !_noStream) {
        _noStream = true;
        return _pc(body, heard: heard);
      }
      final t = heard;
      if (t != null && t.trim().isNotEmpty && (isTransportError(e) || (e is LiveError && e.message.contains('Not connected')))) {
        return _local((await local.handle(t, pcReachable: false))!, t);
      }
      _run(flow.onFailed(unreachableMessage(e)));
    }
  }

  void _logReply(VoiceReply r) {
    if (r.heard.isNotEmpty) log.insert(0, '“${r.heard}” → ${r.reply}');
    if (log.length > 20) log.removeLast();
  }

  /// /v1/voice/stream: the reply shows and its phone steps run at once; the voice plays as it arrives.
  Future<void> _streamed(Map<String, dynamic> body) async {
    StreamPlayer? player;
    var gotTurn = false;
    try {
      await for (final ev in hub.voiceStream(body)) {
        final e = parseVoiceEvent(ev.event, ev.data);
        if (e.kind == 'turn') {
          gotTurn = true;
          final r = VoiceReply.parse(e.data);
          _logReply(r);
          if (phoneShouldRetry(r.status, r.heard)) {
            final lr = await local.handle(r.heard, pcReachable: true);
            if (lr != null) return _local(lr, r.heard);
          }
          player = _stream = StreamPlayer(phone);
          voiceNote = '';
          _run(flow.onReply(r));
        } else if (e.kind == 'audio' && e.audio != null) {
          player?.add(e.mime, e.audio!);
        } else if (e.kind == 'end') {
          final v = e.data['voice'], ms = e.data['firstAudioMs'];
          voiceNote = v == null ? 'No voice' : '${v == 'main' ? 'Main' : 'Fast'} voice, started in ${((ms as num? ?? 0) / 1000).toStringAsFixed(1)} s';
          notifyListeners();
        }
      }
    } catch (e) {
      // After the reply arrived, a dropped stream only cuts the voice short.
      if (!gotTurn) rethrow;
    } finally {
      unawaited(player?.finish());
    }
  }

  Future<void> _saveNote(String text) async {
    final n = Note(id: const Uuid().v4(), body: text);
    final api = NotesApi();
    try {
      await api.save(n).timeout(const Duration(seconds: 6));
    } catch (_) {
      // No sync server now: kept on the phone and sent when Notes next opens.
      await api.saveDraft(n, 0);
    }
  }

  static Future<String?> _phoneAi(String question) async {
    if (!await PhoneAi.installed()) return null;
    var out = '';
    await for (final s in PhoneAi.reply(const [], question)) {
      out = s;
    }
    return out;
  }

  Future<void> _play(VoiceReply r) async {
    for (final a in r.phoneActions) {
      await runPhoneAction(a);
    }
    final streamed = _stream;
    _stream = null;
    final audio = r.audio;
    if (r.via == 'phone') {
      await _sayLocal(r.reply);
    } else if (streamed != null) {
      await streamed.done.timeout(const Duration(seconds: 90), onTimeout: () => streamed.stop());
    } else if (audio != null && audio.isNotEmpty) {
      try {
        final done = _player.onPlayerComplete.first;
        await _player.play(BytesSource(audio, mimeType: r.audioMime ?? 'audio/wav'));
        await done.timeout(const Duration(seconds: 60));
      } catch (_) {}
    }
    _run(flow.onSpoken());
  }

  Future<void> _sayLocal(String text) async {
    try {
      await _tts.awaitSpeakCompletion(true);
      await _tts.speak(text);
    } catch (_) {}
  }

  Future<void> _beep() async {
    try {
      await _player.play(BytesSource(beepWav(), mimeType: 'audio/wav'));
    } catch (_) {}
  }

  @override
  void dispose() {
    unawaited(_closeMic());
    _player.dispose();
    _rec.dispose();
    _vad?.free();
    _asr?.free();
    super.dispose();
  }
}

/// A short soft tone that says "I'm listening".
Uint8List beepWav() {
  const rate = 16000, ms = 120;
  final n = rate * ms ~/ 1000;
  final s = Float32List(n);
  for (var i = 0; i < n; i++) {
    final env = math.min(1.0, math.min(i, n - i) / 160);
    s[i] = 0.25 * env * math.sin(2 * math.pi * 880 * i / rate);
  }
  return wavBytes(s, rate);
}

/// Steps the PC handed to the phone. Only simple, safe ones: a timer in the Clock app, or the dialer
/// with a number filled in (you still press Call).
Future<void> runPhoneAction(PhoneAction a) async {
  if (!Platform.isAndroid) return;
  try {
    switch (a.kind) {
      case 'timer':
        if (a.seconds <= 0) return;
        await AndroidIntent(action: 'android.intent.action.SET_TIMER', arguments: {
          'android.intent.extra.alarm.LENGTH': a.seconds,
          if (a.label.isNotEmpty) 'android.intent.extra.alarm.MESSAGE': a.label,
          'android.intent.extra.alarm.SKIP_UI': true,
        }).launch();
      case 'dial':
        final n = (a.data['number'] ?? '').toString().replaceAll(RegExp(r'[^0-9+*#]'), '');
        if (n.isNotEmpty) await launchUrl(Uri(scheme: 'tel', path: n));
    }
  } catch (_) {}
}
