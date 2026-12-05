// 5.6: the phone's feature tutorial. Shown once on a new install (skippable),
// and from the ? button anytime. One feature per page.
import 'package:material_ui/material_ui.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'theme.dart';
import 'ui.dart';

class TutorialStep {
  final IconData icon;
  final String title, body;
  final bool advanced;
  const TutorialStep(this.icon, this.title, this.body, {this.advanced = false});
}

const tutorialSteps = <TutorialStep>[
  TutorialStep(Icons.waving_hand_outlined, 'Welcome to Omnex Mobile',
      'Your phone is a remote for the AIs on your computer: chat with any model, follow tasks, see your usage and control your PC. This tour shows every feature. Skip it anytime; the ? button brings it back.'),
  TutorialStep(Icons.home_outlined, 'Home',
      'Is your PC online, is automation running, how many tasks are waiting or need you, and which AIs are out of usage and when they come back. Quick buttons start a chat or queue a task.'),
  TutorialStep(Icons.chat_bubble_outline, 'Chat',
      'Chat with any model your PC can reach: free local models, your Claude and ChatGPT subscriptions, and API keys. Tap the model name under the message box to switch.'),
  TutorialStep(Icons.public, 'Web research',
      'Tap the globe before sending: your PC searches the web, reads the top pages, and the answer cites numbered sources.'),
  TutorialStep(Icons.mic_none, 'Voice and photos',
      'Hold the mic, speak and let go: your words go to the AI. The picture button sends photos from the camera or gallery with your message.'),
  TutorialStep(Icons.phone_android, 'Phone AI',
      'Download the phone AI in Settings and pick it in the model list: it answers with no PC and no internet, and those chats stay on this phone.'),
  TutorialStep(Icons.shield_outlined, 'Privacy stays on',
      "Your PC runs every chat through Omnex's privacy firewall and budget. If a message has something sensitive, the phone asks before sending."),
  TutorialStep(Icons.sticky_note_2_outlined, 'Notes',
      'Notes, checklists and pictures that sync to every device you sign in on. Pin the important ones, or start a chat about a note.'),
  TutorialStep(Icons.ios_share, 'Share to Omnex',
      'Share text, a link or a picture from any app to Omnex: save it as a note or ask the AI about it.'),
  TutorialStep(Icons.task_alt_outlined, 'Tasks',
      'Every task on your PC: approve, pause, resume, cancel or retry it. Queue a new prompt and your PC runs it, even after a usage limit resets.'),
  TutorialStep(Icons.travel_explore, 'Browser tasks',
      'From Home, ask Claude or ChatGPT to do something in the browser on your PC, watch its steps, and answer when it needs you. Needs the live link.'),
  TutorialStep(Icons.code, 'Code', 'Start and follow coding sessions on your PC, answer their questions, review changes and open pull requests. Needs the live link.',
      advanced: true),
  TutorialStep(Icons.insights_outlined, 'Stats', 'Spending, requests, tokens, your monthly forecast and budget, savings from local AI, and when you use AI most.',
      advanced: true),
  TutorialStep(Icons.computer_outlined, 'PC control', 'Turn automation and dry run on or off, start or stop local AI servers, see your hardware, and an emergency stop.',
      advanced: true),
  TutorialStep(Icons.bolt, 'Live or sync',
      'The chip at the top shows how the phone reaches your PC: Live (fast, streaming, over Tailscale or home Wi-Fi) or Sync (through your sync server, a few seconds slower).'),
  TutorialStep(Icons.notifications_none, 'Notifications',
      'The bell shows your PC\'s latest alerts. Omnex also shows them as phone notifications: tasks finished, usage out or back, spending and updates. No extra app needed.'),
  TutorialStep(Icons.settings_outlined, 'Settings',
      'Update the app from inside it, see every device and update them all, change the connection, the theme and Advanced mode (adds the Code, Stats and PC tabs).'),
  TutorialStep(Icons.check_circle_outline, "You're all set", 'Tap the ? button at the top anytime to take this tour again.'),
];

class Tutorial {
  static const _key = 'tutorial.done';

  /// True when this phone should show the tutorial on its own (new installs only).
  static Future<bool> due() async {
    final p = await SharedPreferences.getInstance();
    // A phone that used Omnex before (it has a device id) isn't forced.
    return !(p.getBool(_key) ?? p.containsKey('device.id'));
  }

  static Future<void> markDone() async => (await SharedPreferences.getInstance()).setBool(_key, true);

  static Future<void> open(BuildContext context, {required bool advanced}) =>
      Navigator.of(context).push(MaterialPageRoute(fullscreenDialog: true, builder: (_) => TutorialScreen(advanced: advanced)));
}

class TutorialScreen extends StatefulWidget {
  final bool advanced;
  const TutorialScreen({super.key, required this.advanced});
  @override
  State<TutorialScreen> createState() => _TutorialScreenState();
}

class _TutorialScreenState extends State<TutorialScreen> {
  final _pages = PageController();
  int _i = 0;

  List<TutorialStep> get _steps => tutorialSteps.where((s) => widget.advanced || !s.advanced).toList();

  Future<void> _close() async {
    await Tutorial.markDone();
    if (mounted) Navigator.of(context).pop();
  }

  @override
  Widget build(BuildContext context) {
    final p = PaletteScope.of(context);
    final steps = _steps;
    final last = _i == steps.length - 1;
    return Scaffold(
      body: SafeArea(
        child: Column(children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 8, 8, 0),
            child: Row(children: [
              Text('Step ${_i + 1} of ${steps.length}', style: TextStyle(color: p.muted)),
              const Spacer(),
              TextButton(onPressed: _close, child: const Text('Skip tutorial')),
            ]),
          ),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16),
            child: LinearProgressIndicator(value: (_i + 1) / steps.length, color: p.accent, borderRadius: BorderRadius.circular(4)),
          ),
          Expanded(
            child: PageView.builder(
              controller: _pages,
              itemCount: steps.length,
              onPageChanged: (i) => setState(() => _i = i),
              itemBuilder: (_, i) => Padding(
                padding: const EdgeInsets.all(28),
                child: Column(mainAxisAlignment: MainAxisAlignment.center, children: [
                  Container(
                    width: 96,
                    height: 96,
                    decoration: BoxDecoration(color: p.accent.withValues(alpha: 0.16), shape: BoxShape.circle),
                    child: Icon(steps[i].icon, size: 46, color: p.accent),
                  ),
                  const SizedBox(height: 28),
                  Text(steps[i].title, textAlign: TextAlign.center, style: const TextStyle(fontSize: 24, fontWeight: FontWeight.w800)),
                  const SizedBox(height: 14),
                  Text(steps[i].body, textAlign: TextAlign.center, style: TextStyle(fontSize: 16, height: 1.45, color: p.muted)),
                ]),
              ),
            ),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
            child: Row(children: [
              if (_i > 0) OutlinedButton(onPressed: () => _pages.previousPage(duration: const Duration(milliseconds: 250), curve: Curves.easeOut), child: const Text('Back')),
              const Spacer(),
              FilledButton(
                onPressed: last ? _close : () => _pages.nextPage(duration: const Duration(milliseconds: 250), curve: Curves.easeOut),
                child: Padding(padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10), child: Text(last ? 'Finish' : 'Next')),
              ),
            ]),
          ),
        ]),
      ),
    );
  }
}

/// The ? button for app bars.
class TutorialButton extends StatelessWidget {
  const TutorialButton({super.key});
  @override
  Widget build(BuildContext context) =>
      IconButton(tooltip: 'Feature tutorial', icon: const Icon(Icons.help_outline), onPressed: () => Tutorial.open(context, advanced: HubScope.of(context).advanced));
}
