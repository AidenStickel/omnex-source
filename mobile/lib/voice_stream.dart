// Phone voice 9.5: streamed spoken replies. The PC's /v1/voice/stream (src-tauri/src/phone_voice_stream.rs)
// sends `turn` (what was heard and done), then `audio` pieces, then `end`. The phone plays the audio as it
// arrives: a WAV header or raw 16-bit PCM is turned into samples here, a short buffer (150 ms) smooths
// the network, and a PcmSink (Android AudioTrack, phone_bridge.dart) plays them. Pure apart from the
// sink (tested in voice_stream_test.dart).
import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

class PcmFormat {
  final int rate, channels, bits;
  const PcmFormat(this.rate, [this.channels = 1, this.bits = 16]);
  int get frameBytes => channels * bits ~/ 8;
  int bytesFor(int ms) => rate * frameBytes * ms ~/ 1000;
  @override
  bool operator ==(Object other) => other is PcmFormat && other.rate == rate && other.channels == channels && other.bits == bits;
  @override
  int get hashCode => Object.hash(rate, channels, bits);
  @override
  String toString() => 'PcmFormat($rate Hz, $channels ch, $bits bit)';
}

/// Raw PCM from its mime ("audio/L16;rate=24000;channels=1", "audio/pcm"), or null for WAV.
PcmFormat? rawFormat(String mime) {
  final m = mime.toLowerCase();
  if (!m.contains('l16') && !m.contains('pcm')) return null;
  int param(String k, int d) => int.tryParse(RegExp('$k=(\\d+)').firstMatch(m)?.group(1) ?? '') ?? d;
  return PcmFormat(param('rate', 24000), param('channels', 1));
}

/// Turns streamed audio bytes into whole PCM frames. Handles a WAV header split across pieces,
/// extra WAV chunks (LIST), streamed sizes (0 or 0xFFFFFFFF) and odd piece lengths.
class PcmStreamParser {
  PcmFormat? format;
  final _head = BytesBuilder();
  Uint8List _carry = Uint8List(0);
  int? _left; // bytes of PCM still expected (null: until the end)
  bool _inData = false;
  bool unsupported = false;

  PcmStreamParser(String mime) {
    final raw = rawFormat(mime);
    if (raw != null) {
      format = raw;
      _inData = true;
    }
  }

  /// PCM bytes (whole frames) from [piece]; empty until the header is complete.
  Uint8List add(Uint8List piece) {
    if (unsupported) return Uint8List(0);
    Uint8List data;
    if (_inData) {
      data = piece;
    } else {
      _head.add(piece);
      final b = _head.toBytes();
      final at = _parseHeader(b);
      if (at == null) return Uint8List(0);
      _head.clear();
      _inData = true;
      data = Uint8List.sublistView(b, at);
    }
    if (_left != null) {
      if (_left! <= 0) return Uint8List(0);
      if (data.length > _left!) data = Uint8List.sublistView(data, 0, _left!);
      _left = _left! - data.length;
    }
    final all = _carry.isEmpty ? data : (BytesBuilder()..add(_carry)..add(data)).toBytes();
    final fb = format!.frameBytes;
    final whole = all.length - all.length % fb;
    _carry = Uint8List.fromList(all.sublist(whole));
    return Uint8List.sublistView(all, 0, whole);
  }

  /// Where the PCM starts, or null while more header is needed.
  int? _parseHeader(Uint8List b) {
    if (b.length < 12) return null;
    String tag(int o) => String.fromCharCodes(b.sublist(o, o + 4));
    if (tag(0) != 'RIFF' || tag(8) != 'WAVE') {
      unsupported = true;
      return null;
    }
    final bd = ByteData.sublistView(b);
    var o = 12;
    while (o + 8 <= b.length) {
      final id = tag(o);
      final size = bd.getUint32(o + 4, Endian.little);
      if (id == 'fmt ') {
        if (o + 24 > b.length) return null;
        final fmt = bd.getUint16(o + 8, Endian.little);
        final bits = bd.getUint16(o + 22, Endian.little);
        if ((fmt != 1 && fmt != 0xFFFE) || bits != 16) {
          unsupported = true;
          return null;
        }
        format = PcmFormat(bd.getUint32(o + 12, Endian.little), bd.getUint16(o + 10, Endian.little), bits);
      } else if (id == 'data') {
        if (format == null) {
          unsupported = true;
          return null;
        }
        _left = (size == 0 || size == 0xFFFFFFFF) ? null : size;
        return o + 8;
      }
      o += 8 + size + (size & 1);
    }
    return null;
  }
}

/// Plays PCM as it arrives (Android: an AudioTrack in streaming mode).
abstract class PcmSink {
  Future<void> start(PcmFormat f);
  Future<void> write(Uint8List pcm);
  /// Plays what's left and completes when the sound has finished.
  Future<void> finish();
  /// Stops at once (the reply was interrupted).
  Future<void> stop();
}

/// Buffers the first [prebufferMs] of a reply, then streams the rest straight to the sink.
/// A new reply's format (sample rate) starts a fresh sink session.
class StreamPlayer {
  final PcmSink sink;
  final int prebufferMs;
  PcmStreamParser? _parser;
  PcmFormat? _playing;
  final _pending = BytesBuilder();
  var _started = false;
  var _ended = false;
  var bytesPlayed = 0;
  final _done = Completer<void>();
  Future<void> _chain = Future.value();

  StreamPlayer(this.sink, {this.prebufferMs = 150});

  /// Completes when the whole reply has played (or right away when there was no audio).
  Future<void> get done => _done.future;
  bool get started => _started;

  /// One `audio` piece.
  void add(String mime, Uint8List bytes) {
    if (_ended) return;
    final p = _parser ??= PcmStreamParser(mime);
    final pcm = p.add(bytes);
    if (pcm.isEmpty || p.format == null) return;
    final f = p.format!;
    if (!_started) {
      _pending.add(pcm);
      if (_pending.length >= f.bytesFor(prebufferMs)) _begin(f);
    } else {
      _write(pcm);
    }
  }

  void _begin(PcmFormat f) {
    _started = true;
    _playing = f;
    final first = _pending.takeBytes();
    _chain = _chain.then((_) => sink.start(f)).then((_) => sink.write(first));
    bytesPlayed += first.length;
  }

  void _write(Uint8List pcm) {
    bytesPlayed += pcm.length;
    final copy = Uint8List.fromList(pcm);
    _chain = _chain.then((_) => sink.write(copy));
  }

  /// The `end` event (or the stream closed): play what's buffered and finish.
  Future<void> finish() {
    if (_ended) return done;
    _ended = true;
    final f = _parser?.format;
    if (!_started && _pending.length > 0 && f != null) _begin(f);
    final played = _playing != null;
    _chain = _chain.then((_) => played ? sink.finish() : null).catchError((_) {}).whenComplete(() {
      if (!_done.isCompleted) _done.complete();
    });
    return done;
  }

  /// Cut the reply off now.
  Future<void> stop() async {
    _ended = true;
    if (_playing != null) await sink.stop().catchError((_) {});
    if (!_done.isCompleted) _done.complete();
  }
}

/// One event from /v1/voice/stream: ('turn', map) / ('audio', mime, bytes) / ('end', map).
({String kind, Map<String, dynamic> data, String mime, Uint8List? audio}) parseVoiceEvent(String event, String data) {
  Map<String, dynamic> m = const {};
  try {
    final v = jsonDecode(data);
    if (v is Map<String, dynamic>) m = v;
  } catch (_) {}
  if (event == 'audio') {
    Uint8List? bytes;
    try {
      bytes = base64Decode((m['b64'] ?? '') as String);
    } catch (_) {}
    return (kind: 'audio', data: const {}, mime: (m['mime'] ?? 'audio/wav') as String, audio: bytes);
  }
  return (kind: event, data: m, mime: '', audio: null);
}
