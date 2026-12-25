// Phone voice update: the hands-free state machine, with no audio plugins (tested in voice_test.dart).
// The engine (voice_engine.dart) feeds it microphone frames, the phone speech model's text and the
// PC's replies; it answers with effects for the engine to carry out (beep, send, play, say).
//
//   waiting ──wake phrase──▶ command ──end of speech──▶ sending ──reply──▶ speaking
//      ▲                        ▲                                              │
//      │                        └──────────── follow-up (8 s) ◀────────────────┤
//      └──────────── nothing heard / done ◀───── confirm (yes/no, 10 s) ◀───────┘
import 'dart:math' as math;
import 'dart:typed_data';

import 'voice_api.dart';
import 'voice_wake.dart';

enum VoicePhase { off, waiting, command, sending, speaking, confirm }

/// When a spoken command is over: about half a second of silence after speech, at most ~6 seconds.
class Endpointer {
  final int frameMs, silenceMs, capMs, noSpeechMs;
  int _t = 0, _last = 0;
  bool heard = false;
  Endpointer({this.frameMs = 32, this.silenceMs = 500, this.capMs = 6000, this.noSpeechMs = 4000});

  /// 'more', 'done' (speech then silence, or the cap) or 'none' (no speech in time).
  String feed(bool speech) {
    _t += frameMs;
    if (speech) {
      heard = true;
      _last = _t;
    }
    if (heard && _t - _last >= silenceMs) return 'done';
    if (_t >= capMs) return heard ? 'done' : 'none';
    if (!heard && _t >= noSpeechMs) return 'none';
    return 'more';
  }
}

/// Something for the engine to do.
sealed class Effect {
  const Effect();
}

class Beep extends Effect {
  const Beep();
}

/// Send a recording (16 kHz mono WAV) to the PC.
class SendAudio extends Effect {
  final Uint8List wav;
  const SendAudio(this.wav);
}

class SendConfirm extends Effect {
  final String id;
  final bool yes;
  const SendConfirm(this.id, this.yes);
}

/// Play the PC's spoken reply (or show it when there is no audio).
class PlayReply extends Effect {
  final VoiceReply reply;
  const PlayReply(this.reply);
}

/// A short message in the phone's own voice (only when the PC can't be reached).
class SayLocal extends Effect {
  final String text;
  const SayLocal(this.text);
}

/// Transcribe the confirm answer on the phone.
class HearAnswer extends Effect {
  final Float32List samples;
  const HearAnswer(this.samples);
}

class VoiceFlow {
  final int sampleRate;
  final int frameMs;
  final int followUpMs;
  final int confirmMs;
  /// Hands-free: go back to waiting for the wake phrase after each turn (else stop).
  bool handsFree = false;
  String wakePhrase = 'Hey Omnex';
  /// Phone voice 9.5: the owner's trained wake check (wake_profile.dart); the general one when null.
  WakeMatch Function(String heard)? matcher;

  VoicePhase phase = VoicePhase.off;
  String status = '';
  String heard = '';
  VoiceReply? last;
  String? pendingConfirm;
  Endpointer? _ep;
  final List<Float32List> _buf = [];
  final List<Float32List> _preroll = [];
  int _confirmAsks = 0;

  VoiceFlow({this.sampleRate = 16000, this.frameMs = 32, this.followUpMs = 8000, this.confirmMs = 10000});

  bool get listening => phase == VoicePhase.waiting || phase == VoicePhase.command || phase == VoicePhase.confirm;

  List<Effect> startHandsFree() {
    handsFree = true;
    _toWaiting();
    return const [];
  }

  List<Effect> stop() {
    handsFree = false;
    phase = VoicePhase.off;
    status = '';
    _ep = null;
    _buf.clear();
    return const [];
  }

  /// The button: listen for one command now (no wake phrase).
  List<Effect> pushToTalk() {
    _startCommand(noSpeechMs: 5000);
    return const [Beep()];
  }

  void _toWaiting() {
    pendingConfirm = null;
    _ep = null;
    _buf.clear();
    if (handsFree) {
      phase = VoicePhase.waiting;
      status = 'Listening for “$wakePhrase”';
    } else {
      phase = VoicePhase.off;
      status = '';
    }
  }

  void _startCommand({int noSpeechMs = 4000, VoicePhase p = VoicePhase.command}) {
    phase = p;
    status = p == VoicePhase.confirm ? 'Say “confirm” or “cancel”' : 'Listening… speak now';
    _ep = Endpointer(frameMs: frameMs, noSpeechMs: noSpeechMs, capMs: p == VoicePhase.confirm ? 4000 : 6000);
    _buf
      ..clear()
      ..addAll(_preroll);
  }

  /// The phone's speech model heard [text] while waiting (a burst of speech in [segment]).
  List<Effect> onWakeText(String text, Float32List segment) {
    if (phase != VoicePhase.waiting) return const [];
    final m = matcher?.call(text) ?? matchWake(text, phrase: wakePhrase);
    if (!m.matched) return const [];
    heard = text;
    // "Hey Omnex, open notes" in one breath: the command is already in this recording.
    if (m.rest.split(' ').where((w) => w.isNotEmpty).length >= 2) {
      phase = VoicePhase.sending;
      status = 'Sending…';
      return [SendAudio(wavBytes(segment, sampleRate))];
    }
    _startCommand();
    return const [Beep()];
  }

  /// One microphone frame. [speech]: the voice-activity detector's verdict for it.
  List<Effect> onFrame(Float32List frame, bool speech) {
    if (phase == VoicePhase.waiting || phase == VoicePhase.off) {
      // A little audio from before the wake phrase ended, so the command's first sound isn't cut.
      _preroll.add(frame);
      while (_preroll.length * frameMs > 300) {
        _preroll.removeAt(0);
      }
      return const [];
    }
    final ep = _ep;
    if (ep == null || (phase != VoicePhase.command && phase != VoicePhase.confirm)) return const [];
    _buf.add(frame);
    final r = ep.feed(speech);
    if (r == 'more') return const [];
    final samples = _joined();
    _buf.clear();
    _ep = null;
    if (r == 'none') {
      if (phase == VoicePhase.confirm) return _confirmTimeout();
      _toWaiting();
      return const [];
    }
    if (phase == VoicePhase.confirm) return [HearAnswer(samples)];
    phase = VoicePhase.sending;
    status = 'Sending…';
    return [SendAudio(wavBytes(samples, sampleRate))];
  }

  Float32List _joined() {
    final n = _buf.fold<int>(0, (a, f) => a + f.length);
    final out = Float32List(n);
    var o = 0;
    for (final f in _buf) {
      out.setAll(o, f);
      o += f.length;
    }
    return out;
  }

  /// The PC answered.
  List<Effect> onReply(VoiceReply r) {
    last = r;
    heard = r.heard.isNotEmpty ? r.heard : heard;
    pendingConfirm = r.status == 'confirm' ? r.confirmId : null;
    _confirmAsks = 0;
    phase = VoicePhase.speaking;
    status = r.reply;
    return [PlayReply(r)];
  }

  /// The reply finished playing: a confirm question, a short follow-up window, or back to waiting.
  List<Effect> onSpoken() {
    if (phase != VoicePhase.speaking) return const [];
    if (pendingConfirm != null) {
      _startCommand(noSpeechMs: confirmMs, p: VoicePhase.confirm);
      return const [];
    }
    final r = last;
    if (r != null && (r.status == 'done' || r.status == 'ask' || r.status == 'nothing')) {
      _startCommand(noSpeechMs: followUpMs);
      status = 'Listening for a follow-up…';
      return const [];
    }
    _toWaiting();
    return const [];
  }

  /// The phone transcribed the spoken confirm answer.
  List<Effect> onAnswerText(String text) {
    final id = pendingConfirm;
    if (id == null) return const [];
    final yes = confirmReply(text);
    if (yes == null) {
      if (++_confirmAsks >= 2) return _confirmTimeout();
      _startCommand(noSpeechMs: confirmMs, p: VoicePhase.confirm);
      return const [SayLocal('Say confirm or cancel.')];
    }
    return answer(yes == 'yes');
  }

  /// A tapped Confirm or Cancel (or a clear spoken answer).
  List<Effect> answer(bool yes) {
    final id = pendingConfirm;
    if (id == null) return const [];
    pendingConfirm = null;
    _ep = null;
    phase = VoicePhase.sending;
    status = yes ? 'Confirming…' : 'Cancelling…';
    return [SendConfirm(id, yes)];
  }

  List<Effect> _confirmTimeout() {
    final id = pendingConfirm;
    pendingConfirm = null;
    phase = VoicePhase.sending;
    status = 'No answer, so nothing was done.';
    // Tell the PC so it forgets the waiting step.
    return id == null ? const [] : [SendConfirm(id, false)];
  }

  /// The PC couldn't be reached or refused: say so in the phone's own voice, then wait again.
  List<Effect> onFailed(String message) {
    last = VoiceReply.error(message);
    _toWaiting();
    status = message;
    return [SayLocal(message)];
  }
}

/// 16-bit PCM WAV from float samples (-1..1).
Uint8List wavBytes(Float32List samples, int rate) {
  final data = samples.length * 2;
  final b = ByteData(44 + data);
  void str(int o, String s) {
    for (var i = 0; i < s.length; i++) {
      b.setUint8(o + i, s.codeUnitAt(i));
    }
  }

  str(0, 'RIFF');
  b.setUint32(4, 36 + data, Endian.little);
  str(8, 'WAVE');
  str(12, 'fmt ');
  b.setUint32(16, 16, Endian.little);
  b.setUint16(20, 1, Endian.little);
  b.setUint16(22, 1, Endian.little);
  b.setUint32(24, rate, Endian.little);
  b.setUint32(28, rate * 2, Endian.little);
  b.setUint16(32, 2, Endian.little);
  b.setUint16(34, 16, Endian.little);
  str(36, 'data');
  b.setUint32(40, data, Endian.little);
  for (var i = 0; i < samples.length; i++) {
    final v = (samples[i].clamp(-1.0, 1.0) * 32767).round();
    b.setInt16(44 + i * 2, v, Endian.little);
  }
  return b.buffer.asUint8List();
}

/// 16-bit little-endian PCM bytes (the microphone stream) → float samples.
Float32List pcm16ToFloat(Uint8List bytes) {
  final n = bytes.length ~/ 2;
  final bd = ByteData.sublistView(bytes);
  final out = Float32List(n);
  for (var i = 0; i < n; i++) {
    out[i] = bd.getInt16(i * 2, Endian.little) / 32768.0;
  }
  return out;
}

/// Speech or not from loudness alone, for push-to-talk before the voice models are downloaded.
/// The noise floor follows the room slowly; speech must be clearly above it.
class EnergyVad {
  double floor;
  final double minLevel;
  EnergyVad({this.floor = 0.004, this.minLevel = 0.012});

  bool isSpeech(Float32List frame) {
    if (frame.isEmpty) return false;
    var sum = 0.0;
    for (final s in frame) {
      sum += s * s;
    }
    final rms = sum / frame.length;
    final level = math.sqrt(rms);
    final speech = level > minLevel && level > floor * 3;
    if (!speech) floor = floor * 0.95 + level * 0.05;
    return speech;
  }
}
