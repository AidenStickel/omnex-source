// Phone voice 9.5: streamed replies (voice_stream.dart): WAV and raw PCM pieces in any split, the short
// buffer before playback starts, and finishing or stopping a reply.
import 'dart:convert';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:omnex_mobile/voice_flow.dart' show wavBytes;
import 'package:omnex_mobile/voice_stream.dart';

class FakeSink implements PcmSink {
  final log = <String>[];
  final written = BytesBuilder();
  PcmFormat? format;
  @override
  Future<void> start(PcmFormat f) async {
    format = f;
    log.add('start ${f.rate}');
  }

  @override
  Future<void> write(Uint8List pcm) async {
    written.add(pcm);
    log.add('write ${pcm.length}');
  }

  @override
  Future<void> finish() async => log.add('finish');
  @override
  Future<void> stop() async => log.add('stop');
}

/// A WAV (16 kHz mono) of [n] samples.
Uint8List wav(int n) => wavBytes(Float32List.fromList(List.generate(n, (i) => (i % 100) / 200)), 16000);

/// [bytes] cut into pieces of [size].
List<Uint8List> pieces(Uint8List bytes, int size) => [for (var i = 0; i < bytes.length; i += size) Uint8List.sublistView(bytes, i, i + size > bytes.length ? bytes.length : i + size)];

void main() {
  group('parsing streamed audio', () {
    test('a WAV split anywhere (even inside the header) gives back exactly its samples', () {
      final w = wav(1001);
      for (final size in [1, 7, 43, 44, 45, 1000]) {
        final p = PcmStreamParser('audio/wav');
        final out = BytesBuilder();
        for (final c in pieces(w, size)) {
          out.add(p.add(c));
        }
        expect(p.format, const PcmFormat(16000));
        expect(out.toBytes(), w.sublist(44), reason: 'piece size $size');
      }
    });
    test('raw PCM from its mime, with odd piece lengths kept whole', () {
      final p = PcmStreamParser('audio/L16;rate=24000;channels=1');
      expect(p.format, const PcmFormat(24000));
      expect(p.add(Uint8List.fromList([1, 2, 3])).length, 2);
      expect(p.add(Uint8List.fromList([4])), [3, 4]);
      expect(rawFormat('audio/pcm'), const PcmFormat(24000));
      expect(rawFormat('audio/wav'), isNull);
    });
    test('extra WAV chunks are skipped and a streamed size reads to the end', () {
      final w = wav(10);
      final list = [...'LIST'.codeUnits, 4, 0, 0, 0, ...'INFO'.codeUnits];
      final b = BytesBuilder()
        ..add(w.sublist(0, 36))
        ..add(list)
        ..add([...'data'.codeUnits, 0xFF, 0xFF, 0xFF, 0xFF])
        ..add(w.sublist(44));
      final p = PcmStreamParser('audio/wav');
      expect(p.add(b.toBytes()), w.sublist(44));
    });
    test('something that is not 16-bit WAV is refused, not played as noise', () {
      final p = PcmStreamParser('audio/mpeg');
      expect(p.add(Uint8List.fromList(List.filled(100, 7))), isEmpty);
      expect(p.unsupported, isTrue);
    });
  });

  group('playing as it arrives', () {
    test('playback starts after 150 ms are buffered, then each piece goes straight through', () async {
      final sink = FakeSink();
      final pl = StreamPlayer(sink);
      final w = wav(16000); // 1 s
      final ps = pieces(w, 1600); // 50 ms pieces (after the header)
      pl.add('audio/wav', ps[0]);
      pl.add('audio/wav', ps[1]);
      await Future<void>.delayed(Duration.zero);
      expect(pl.started, isFalse, reason: 'under 150 ms so far');
      pl.add('audio/wav', ps[2]);
      pl.add('audio/wav', ps[3]);
      await Future<void>.delayed(Duration.zero);
      expect(pl.started, isTrue);
      expect(sink.log.first, 'start 16000');
      for (final c in ps.skip(4)) {
        pl.add('audio/wav', c);
      }
      await pl.finish();
      expect(sink.log.last, 'finish');
      expect(sink.written.toBytes(), w.sublist(44), reason: 'every sample, in order');
    });
    test('a reply shorter than the buffer still plays at the end', () async {
      final sink = FakeSink();
      final pl = StreamPlayer(sink);
      pl.add('audio/wav', wav(800)); // 50 ms
      expect(pl.started, isFalse);
      await pl.finish();
      expect(sink.log, ['start 16000', 'write 1600', 'finish']);
    });
    test('no audio at all: done at once, the sink untouched', () async {
      final sink = FakeSink();
      final pl = StreamPlayer(sink);
      await pl.finish().timeout(const Duration(seconds: 1));
      expect(sink.log, isEmpty);
    });
    test('stop cuts the reply off and ignores later pieces', () async {
      final sink = FakeSink();
      final pl = StreamPlayer(sink);
      pl.add('audio/L16;rate=24000', Uint8List(24000 * 2 ~/ 2)); // 0.5 s
      await Future<void>.delayed(Duration.zero);
      await pl.stop();
      pl.add('audio/L16;rate=24000', Uint8List(4800));
      expect(sink.log.last, 'stop');
      await pl.done.timeout(const Duration(seconds: 1));
      expect(sink.written.length, 24000);
    });
  });

  test('voice events from the PC', () {
    final a = parseVoiceEvent('audio', jsonEncode({'mime': 'audio/L16;rate=24000', 'b64': base64Encode([1, 2, 3, 4])}));
    expect(a.kind, 'audio');
    expect(a.mime, 'audio/L16;rate=24000');
    expect(a.audio, [1, 2, 3, 4]);
    final t = parseVoiceEvent('turn', '{"heard":"open notes","status":"done"}');
    expect(t.data['heard'], 'open notes');
    expect(parseVoiceEvent('end', 'not json').data, isEmpty);
  });
}
