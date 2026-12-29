// N204 (MOB-13): the sign-in session lives in secure storage (flutter_secure_storage: an AES key
// wrapped by the Android Keystore), not in plain app preferences. A session saved by an older
// version is moved over once and removed from the preferences. If secure storage fails on a
// phone, the session stays where it was, so nobody is signed out by the move.
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

/// A small key-value store, so the session logic can be tested without a phone.
abstract class KeyValueStore {
  Future<String?> read(String key);
  Future<void> write(String key, String value);
  Future<void> delete(String key);
}

/// The Keystore-backed store.
class SecureKeyStore implements KeyValueStore {
  static const _s = FlutterSecureStorage(aOptions: AndroidOptions());
  @override
  Future<String?> read(String key) => _s.read(key: key);
  @override
  Future<void> write(String key, String value) => _s.write(key: key, value: value);
  @override
  Future<void> delete(String key) => _s.delete(key: key);
}

/// Where older versions kept the session (supabase_flutter's default).
class PrefsKeyStore implements KeyValueStore {
  @override
  Future<String?> read(String key) async => (await SharedPreferences.getInstance()).getString(key);
  @override
  Future<void> write(String key, String value) async => (await SharedPreferences.getInstance()).setString(key, value);
  @override
  Future<void> delete(String key) async => (await SharedPreferences.getInstance()).remove(key);
}

/// supabase_flutter's own key for a server, so a session saved before N204 is found.
String sessionKey(String url) => 'sb-${Uri.parse(url).host.split('.').first}-auth-token';

class SecureSessionStorage extends LocalStorage {
  final String key;
  final KeyValueStore secure, legacy;
  /// True when secure storage failed on this phone and the session stays in the preferences.
  bool fallback = false;

  SecureSessionStorage(this.key, {KeyValueStore? secure, KeyValueStore? legacy})
      : secure = secure ?? SecureKeyStore(),
        legacy = legacy ?? PrefsKeyStore();

  KeyValueStore get _store => fallback ? legacy : secure;

  @override
  Future<void> initialize() async {
    try {
      final old = await legacy.read(key);
      if (old == null || old.isEmpty) return;
      final now = await secure.read(key);
      if (now == null || now.isEmpty) await secure.write(key, old);
      if (await secure.read(key) == null) throw StateError('secure storage did not keep the session');
      await legacy.delete(key);
    } catch (_) {
      fallback = true;
    }
  }

  @override
  Future<bool> hasAccessToken() async => (await accessToken()) != null;

  @override
  Future<String?> accessToken() async {
    try {
      final v = await _store.read(key);
      return v == null || v.isEmpty ? null : v;
    } catch (_) {
      return null;
    }
  }

  @override
  Future<void> removePersistedSession() async {
    for (final s in [secure, legacy]) {
      try {
        await s.delete(key);
      } catch (_) {}
    }
  }

  @override
  Future<void> persistSession(String persistSessionString) async {
    try {
      await _store.write(key, persistSessionString);
    } catch (_) {
      fallback = true;
      await legacy.write(key, persistSessionString);
    }
  }
}

/// Every Supabase client in the app (main screen, sign-in, background checks and push) starts here.
Future<void> initSupabase(String url, String anonKey) =>
    Supabase.initialize(url: url, publishableKey: anonKey, authOptions: FlutterAuthClientOptions(localStorage: SecureSessionStorage(sessionKey(url))));
