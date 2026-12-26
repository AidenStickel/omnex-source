// The phone's front camera for CRT Bot's camera games and for being the PC's camera. Hands come from Google's
// MediaPipe hand landmarker running on the phone (package mediapipe_vision, the same model family the PC uses); the
// model (about 8 MB) downloads once on first use, checked against its pinned SHA-256, then works offline. Nothing
// leaves the phone for the games; pictures go to the PC only from the "Be the PC's camera" screen.
import 'dart:async';

import 'package:camera/camera.dart';
import 'package:mediapipe_vision/mediapipe_vision.dart';

import 'frames.dart';
import 'signs.dart';

class HandCamera {
  CameraController? controller;
  HandLandmarker? _task;
  StreamSubscription<HandLandmarkerResult>? _sub;
  final _hands = StreamController<List<List<P>>>.broadcast();
  final _clock = Stopwatch()..start();
  int _stamp = -1;
  bool _busy = false;

  /// Hands seen in each processed picture (0..1 of the upright picture, y down).
  Stream<List<List<P>>> get hands => _hands.stream;

  int get sensor => controller?.description.sensorOrientation ?? 0;
  bool get front => controller?.description.lensDirection == CameraLensDirection.front;

  /// Opens the front camera. [landmarks] starts the hand model; [onImage] gets every camera picture (NV21).
  Future<void> start({bool landmarks = true, void Function(CameraImage image)? onImage, ResolutionPreset preset = ResolutionPreset.low}) async {
    final cams = await availableCameras();
    if (cams.isEmpty) throw StateError("This phone has no camera Omnex can use.");
    final cam = cams.firstWhere((c) => c.lensDirection == CameraLensDirection.front, orElse: () => cams.first);
    final c = CameraController(cam, preset, enableAudio: false, imageFormatGroup: ImageFormatGroup.nv21);
    controller = c;
    await c.initialize();
    if (landmarks) {
      ModelStore.allowDownloads = true;
      final task = await HandLandmarker.create(HandLandmarkerOptions(model: VisionModels.handLandmarker, numHands: 2, runningMode: RunningMode.liveStream));
      _task = task;
      _sub = task.results.listen((r) {
        _hands.add([
          for (final h in r.handLandmarks) [for (final p in h) P(p.x, p.y)],
        ]);
      }, onError: (_) {});
    }
    await c.startImageStream((img) {
      onImage?.call(img);
      final t = _task;
      if (t == null || _busy) return;
      final now = _clock.elapsedMilliseconds;
      _stamp = now > _stamp ? now : _stamp + 1;
      final bytes = img.planes.first.bytes, w = img.width, h = img.height;
      try {
        // Converted only if the model takes this picture (a busy model drops it).
        t.detectAsync(VisionImage.deferred(() => VisionImage.fromPixels(pixels: nv21ToRgb(bytes, w, h), width: w, height: h, format: VisionPixelFormat.rgb)),
            timestampMilliseconds: _stamp, rotationDegrees: sensor % 360);
      } catch (_) {
        _busy = true; // the task failed: stop feeding it
      }
    });
  }

  Future<void> stop() async {
    final c = controller;
    controller = null;
    try {
      if (c != null && c.value.isStreamingImages) await c.stopImageStream();
    } catch (_) {}
    await c?.dispose();
    final t = _task;
    _task = null;
    await t?.dispose();
    await _sub?.cancel();
    _sub = null;
  }

  Future<void> dispose() async {
    await stop();
    await _hands.close();
  }
}
