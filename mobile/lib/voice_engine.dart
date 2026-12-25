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
import 'dart:io';
import 'dart:math' as math;

import 'package:android_intent_plus/android_intent.dart';
import 'package:audioplayers/audioplayers.dart';
import 'package:crypto/crypto.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_foreground_task/flutter_foreground_task.dart';
import 'package:flutter_tts/flutter_tts.dart';
import 'package:path_provider/path_provider.dart';
import 'package:record/record.dart';
import 'package:sherpa_onnx/sherpa_onnx.dart' as sherpa;
import 'package:url_launcher/url_launcher.dart';

import 'hub.dart';
import 'voice_api.dart';
import 'voice_flow.dart';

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

  VoiceEngine(this.hub);

  static const _window = 512; // 32 ms at 16 kHz (Silero's window)

  bool get handsFree => flow.handsFree;

  Future<void> init() async {
    modelsReady = await voiceModelsReady();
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
    s.acceptWaveform(samples: samples, sampleRate: 16000);
    s.acceptWaveform(samples: Float32List(8000), sampleRate: 16000); // tail padding
    s.inputFinished();
    while (asr.isReady(s)) {
      asr.decode(s);
    }
    final text = asr.getResult(s).text;
    s.free();
    return text;
  }

  Future<bool> _openMic() async {
    if (_mic != null) return true;
    if (!await _rec.hasPermission()) {
      error = 'Omnex needs the microphone. Allow it in Android settings.';
      notifyListeners();
      return false;
    }
    voiceModelDirSync ??= (await voiceModelDir()).path;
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

  /// A tapped Confirm or Cancel.
  void answer(bool yes) => _run(flow.answer(yes));

  /// A typed command (no microphone).
  Future<void> send(String text) async {
    flow.phase = VoicePhase.sending;
    flow.heard = text;
    notifyListeners();
    await _turn(voiceRequest(text: text));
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
        await _turn(voiceRequest(wav: wav));
      case SendConfirm(:final id, :final yes):
        await _turn(voiceRequest(confirmId: id, yes: yes));
      case PlayReply(:final reply):
        await _play(reply);
      case SayLocal(:final text):
        await _sayLocal(text);
      case HearAnswer(:final samples):
        _run(flow.onAnswerText(_transcribe(samples)));
    }
    notifyListeners();
  }

  Future<void> _turn(Map<String, dynamic> body) async {
    if (_busy) return;
    _busy = true;
    notifyListeners();
    try {
      final r = await hub.voice(body);
      if (r.heard.isNotEmpty) log.insert(0, '“${r.heard}” → ${r.reply}');
      if (log.length > 20) log.removeLast();
      _run(flow.onReply(r));
    } catch (e) {
      _run(flow.onFailed(unreachableMessage(e)));
    } finally {
      _busy = false;
      notifyListeners();
    }
  }

  Future<void> _play(VoiceReply r) async {
    for (final a in r.phoneActions) {
      await runPhoneAction(a);
    }
    final audio = r.audio;
    if (audio != null && audio.isNotEmpty) {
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
