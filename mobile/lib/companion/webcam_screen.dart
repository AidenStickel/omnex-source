// The phone as the PC's camera (row 9 of the camera / companion spec). While this screen is open and the PC asks for
// it (its Camera page → Camera source → Phone camera), the front camera's pictures go to the PC as JPEGs over the
// private live link (POST /v1/camera/frame; only to this phone's own paired PC, certificate pinned). The PC's
// tracking, gestures, games and calibration then use them. Nothing is sent while the PC isn't asking, and leaving
// this screen stops it.
import 'dart:async';

import 'package:camera/camera.dart';
import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../live_link.dart';
import '../theme.dart';
import '../ui.dart';
import 'frames.dart';
import 'hand_camera.dart';

const _jpeg = MethodChannel('omnex/jpeg');

/// The line under the preview (pure).
String webcamLine({required bool live, required bool want, required double fps, String error = ''}) {
  if (!live) return 'Needs the live link to your PC (Tailscale or the same Wi-Fi).';
  if (error.isNotEmpty) return error;
  if (!want) return "Ready. On your PC: Camera page → Camera source → Phone camera, then turn the camera on.";
  return 'Your PC is using this camera · ${fps.round()} pictures a second';
}

class WebcamScreen extends StatefulWidget {
  const WebcamScreen({super.key});
  @override
  State<WebcamScreen> createState() => _WebcamScreenState();
}

class _WebcamScreenState extends State<WebcamScreen> {
  final _cam = HandCamera();
  final _clock = Stopwatch()..start();
  FramePacer _pacer = FramePacer(12);
  Timer? _ask;
  bool _want = false, _ready = false;
  String _error = '', _status = 'Opening the camera…';
  int _quality = 70;
  double _fps = 0;
  int _lastAnswer = 0;
  static const _device = 'Phone';

  @override
  void initState() {
    super.initState();
    _start();
  }

  Future<void> _start() async {
    try {
      await _cam.start(landmarks: false, preset: ResolutionPreset.medium, onImage: _onImage);
      unawaited(_jpeg.invokeMethod('keepScreenOn', {'on': true}).catchError((_) => null));
      if (mounted) setState(() => _ready = true);
    } catch (e) {
      if (mounted) setState(() => _status = "The camera didn't start: ${friendlyError(e)}");
      return;
    }
    await _checkAsk();
    _ask = Timer.periodic(const Duration(seconds: 2), (_) => _checkAsk());
  }

  Future<void> _checkAsk() async {
    final hub = HubScope.of(context);
    if (!hub.live) {
      if (mounted) setState(() => _want = false);
      return;
    }
    try {
      final a = await hub.cameraAsk();
      final fps = (a['fps'] as num?)?.toInt() ?? 12;
      if (fps != _pacer.fps) _pacer = FramePacer(fps);
      _quality = (a['quality'] as num?)?.toInt() ?? 70;
      if (mounted) {
        setState(() {
          _want = a['want'] == true;
          _error = '';
        });
      }
    } catch (e) {
      if (mounted) setState(() => _error = e is LiveError && e.status == 404 ? 'Update Omnex on your PC to use the phone as its camera.' : friendlyError(e));
    }
  }

  void _onImage(CameraImage img) {
    final now = _clock.elapsedMilliseconds;
    if (!_want || !mounted) return;
    if (!_pacer.ready(now)) {
      _pacer.skip();
      return;
    }
    _pacer.sending(now);
    unawaited(_send(Uint8List.fromList(img.planes.first.bytes), img.width, img.height, now));
  }

  Future<void> _send(Uint8List nv21, int w, int h, int at) async {
    var ok = false;
    try {
      final jpeg = await _jpeg.invokeMethod<Uint8List>('nv21', {'bytes': nv21, 'width': w, 'height': h, 'rotation': _cam.sensor % 360, 'quality': _quality});
      if (jpeg == null || !mounted) return;
      final r = await HubScope.of(context).cameraFrame(jpeg, _device);
      ok = true;
      final now = _clock.elapsedMilliseconds;
      final dt = (now - _lastAnswer).clamp(1, 5000);
      _fps = _fps == 0 ? 1000 / dt : _fps * 0.8 + (1000 / dt) * 0.2;
      _lastAnswer = now;
      if (r['want'] != true && mounted) setState(() => _want = false);
      if (mounted && now - at < 5000) setState(() {});
    } catch (e) {
      if (mounted) setState(() => _error = friendlyError(e));
    } finally {
      _pacer.done(ok: ok);
    }
  }

  @override
  void dispose() {
    _ask?.cancel();
    unawaited(_jpeg.invokeMethod('keepScreenOn', {'on': false}).catchError((_) => null));
    _cam.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final p = PaletteScope.of(context);
    final hub = HubScope.of(context);
    final c = _cam.controller;
    return Scaffold(
      appBar: AppBar(title: const Text("PC's camera")),
      body: ListView(padding: const EdgeInsets.all(16), children: [
        AspectRatio(
          aspectRatio: 3 / 4,
          child: ClipRRect(
            borderRadius: BorderRadius.circular(12),
            child: c != null && c.value.isInitialized
                ? Transform(alignment: Alignment.center, transform: Matrix4.diagonal3Values(-1, 1, 1), child: CameraPreview(c))
                : ColoredBox(color: p.panel, child: Center(child: Text(_status, textAlign: TextAlign.center))),
          ),
        ),
        const SizedBox(height: 10),
        Row(children: [
          Icon(_want ? Icons.fiber_manual_record : Icons.pause_circle_outline, color: _want ? p.bad : p.muted, size: 18),
          const SizedBox(width: 6),
          Expanded(child: Text(_ready ? webcamLine(live: hub.live, want: _want, fps: _fps, error: _error) : _status)),
        ]),
        const SizedBox(height: 8),
        const Muted('Pictures go only to your own PC over your private link, and only while this screen is open and the PC asks. Lean the phone against something, screen toward you.'),
        const SizedBox(height: 12),
        OutlinedButton.icon(onPressed: () => Navigator.of(context).pop(), icon: const Icon(Icons.stop), label: const Text('Stop')),
      ]),
    );
  }
}
