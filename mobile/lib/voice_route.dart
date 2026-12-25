// Phone voice 9.5: where a spoken command goes (tested in local_voice_test.dart).
// - PC unreachable: the phone does what it can (local_voice.dart).
// - The phone's own speech model heard a phone command ("call Mom", "set an alarm"): the PC only
//   transcribes it (accurate names and words), then the phone does it. Anything else goes to the PC.
// - The PC didn't understand something that is a phone command: the phone tries it.
import 'phone_intents.dart';

enum VoiceRoute { pc, checkThenPhone, offline }

bool _phoneish(String text) {
  final i = parsePhoneCommand(text);
  return phoneNative(i) || i is OpenAppIntent;
}

VoiceRoute routeCommand({String? phoneText, required bool pcUp}) {
  if (!pcUp) return VoiceRoute.offline;
  if (phoneText != null && phoneText.trim().isNotEmpty && _phoneish(phoneText)) return VoiceRoute.checkThenPhone;
  return VoiceRoute.pc;
}

/// The PC answered "nothing" (didn't understand) to what is a phone command: let the phone try.
bool phoneShouldRetry(String status, String heard) => status == 'nothing' && heard.trim().isNotEmpty && _phoneish(heard);

/// Text after a warm-up clip: the phone's streaming speech model drops the first half second of speech
/// in a fresh stream, so each recording is decoded after a short spoken primer whose words are removed here.
String primedSuffix(String full, String prefix) {
  final f = full.trim(), p = prefix.trim();
  return p.isNotEmpty && f.startsWith(p) ? f.substring(p.length).trim() : f;
}
