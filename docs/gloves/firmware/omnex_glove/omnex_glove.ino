/*
  Omnex smart glove: reference firmware (Arduino-ESP32, classic ESP32-WROOM-32 boards such as an ESP32 DevKit
  or a LOLIN32 Lite). Protocol: docs/gloves/PROTOCOL.md. Wiring: docs/gloves/BUILD.md. Guide: the Omnex Smart
  Glove Guide PDF.

  What it does
  - First boot (or BOOT button held 3 s at power-up): opens the Wi-Fi network "Omnex-Glove-XXXX" (password
    omnexglove). Join it with a phone and open http://192.168.4.1 to enter your Wi-Fi, the hand (L or R), a name
    and, optionally, the Omnex PC's address. Saved, then it restarts.
  - Reads 5 finger sensors on ADC1 (flex sensors with a ~47k divider, or 10k potentiometer spools), smooths them,
    and sends them to Omnex 100 times a second over UDP port 9876 as small JSON packets.
  - Optional IMU on I2C (MPU-6050 found automatically; BNO085 with USE_BNO085 and the Adafruit BNO08x library).
  - Optional fingertip touch pads (certain pinches): TOUCH_PADS 1.
  - Plays buzz commands from Omnex on a vibration motor (PWM through a transistor with a flyback diode).
  - Reports battery percent (LiPo through a 100k/100k divider).

  Status LED (GPIO 2): fast blink = setup network open · slow blink = joining Wi-Fi · short blip every 2 s =
  on Wi-Fi, waiting for Omnex to pair · solid = streaming to Omnex · 3 quick flashes every 10 s = battery low.

  Board support: Arduino IDE → Boards Manager → "esp32 by Espressif Systems" (2.x or 3.x). Board: "ESP32 Dev
  Module" (or your board). No extra libraries unless USE_BNO085 is set.
*/

#include <WiFi.h>
#include <WiFiUdp.h>
#include <WebServer.h>
#include <Preferences.h>
#include <Wire.h>

// ---------------- Settings you may change ----------------
#define FW_VERSION "1.0.0"
#define SEND_HZ 100             // packets a second (50–120)
#define SENSOR_FLEX 1           // 1 = flex sensors on top of a divider (curl lowers the voltage); 0 = potentiometer spools
#define TOUCH_PADS 0            // 1 = fingertip pads on GPIO 26/27/14/13, thumb pad to GND
#define USE_BNO085 0            // 1 = BNO085 IMU (install "Adafruit BNO08x"); 0 = MPU-6050 if found, else none
#define SMOOTH 0.35f            // 0..1, higher = faster and noisier

// ---------------- Pins (ADC1 only: ADC2 stops working while Wi-Fi is on) ----------------
const int FINGER_PINS[5] = {36, 39, 34, 35, 32};  // thumb (VP), index (VN), middle, ring, pinky
const int BATTERY_PIN = 33;                       // LiPo + through 100k / 100k to GND, middle here
const int MOTOR_PIN = 23;                         // to the transistor's base / gate through 1k
const int LED_PIN = 2;                            // on-board LED on most boards
const int BUTTON_PIN = 0;                         // the BOOT button
const int I2C_SDA = 21, I2C_SCL = 22;             // IMU
const int TOUCH_PINS[4] = {26, 27, 14, 13};       // index, middle, ring, pinky pads (INPUT_PULLUP)

const uint16_t OMNEX_PORT = 9876;
const char *AP_PASSWORD = "omnexglove";

#if USE_BNO085
#include <Adafruit_BNO08x.h>
Adafruit_BNO08x bno(-1);
sh2_SensorValue_t bnoValue;
#endif

Preferences prefs;
WebServer web(80);
WiFiUDP udp;

String wifiSsid, wifiPass, gloveName, pcAddr;
char hand = 'R';
char gloveId[24];
bool setupMode = false;

IPAddress omnexIp;      // where data goes (from the saved address or Omnex's welcome)
bool welcomed = false;  // Omnex answered our hello: we are paired
uint32_t lastWelcome = 0;

float fingers[5] = {0, 0, 0, 0, 0};
float quat[4] = {1, 0, 0, 0};
float accel[3] = {0, 0, 0};
bool hasImu = false, hasMpu = false;
uint8_t batteryPct = 255;
float batteryV = 0;
uint32_t seq = 0;

// ---------------- Motor ----------------
const int PWM_FREQ = 20000, PWM_BITS = 8;
void motorBegin() {
#if defined(ESP_ARDUINO_VERSION_MAJOR) && ESP_ARDUINO_VERSION_MAJOR >= 3
  ledcAttach(MOTOR_PIN, PWM_FREQ, PWM_BITS);
#else
  ledcSetup(0, PWM_FREQ, PWM_BITS);
  ledcAttachPin(MOTOR_PIN, 0);
#endif
}
void motorWrite(float strength) {
  int duty = (int)(constrain(strength, 0.0f, 1.0f) * 255);
#if defined(ESP_ARDUINO_VERSION_MAJOR) && ESP_ARDUINO_VERSION_MAJOR >= 3
  ledcWrite(MOTOR_PIN, duty);
#else
  ledcWrite(0, duty);
#endif
}

// A pattern is up to 6 steps of {on ms, off ms, strength}; played without blocking the 100 Hz loop.
struct Step { uint16_t on, off; float strength; };
Step pattern[6];
int patternLen = 0, patternAt = -1;
bool patternOn = false;
uint32_t patternUntil = 0;

void playSteps(const Step *steps, int n) {
  patternLen = min(n, 6);
  for (int i = 0; i < patternLen; i++) pattern[i] = steps[i];
  patternAt = 0;
  patternOn = true;
  patternUntil = millis() + pattern[0].on;
  motorWrite(pattern[0].strength);
}
void buzz(int ms, float strength) {
  Step s = {(uint16_t)constrain(ms, 1, 2000), 0, strength};
  playSteps(&s, 1);
}
void playPattern(const String &name) {
  if (name == "click") { Step s[] = {{25, 0, 0.7f}}; playSteps(s, 1); }
  else if (name == "grab") { Step s[] = {{60, 0, 0.9f}}; playSteps(s, 1); }
  else if (name == "drop") { Step s[] = {{30, 50, 0.6f}, {30, 0, 0.6f}}; playSteps(s, 2); }
  else if (name == "ok") { Step s[] = {{60, 60, 0.8f}, {60, 0, 0.8f}}; playSteps(s, 2); }
  else if (name == "error") { Step s[] = {{80, 60, 1.0f}, {80, 60, 1.0f}, {80, 0, 1.0f}}; playSteps(s, 3); }
  else if (name == "pair") { Step s[] = {{300, 0, 0.8f}}; playSteps(s, 1); }
}
void motorLoop() {
  if (patternAt < 0 || millis() < patternUntil) return;
  if (patternOn) {
    motorWrite(0);
    patternOn = false;
    patternUntil = millis() + pattern[patternAt].off;
    if (pattern[patternAt].off == 0) patternUntil = millis();
  } else if (++patternAt < patternLen) {
    patternOn = true;
    patternUntil = millis() + pattern[patternAt].on;
    motorWrite(pattern[patternAt].strength);
  } else {
    patternAt = -1;
  }
}

// ---------------- LED ----------------
void ledLoop() {
  uint32_t t = millis();
  bool on;
  if (setupMode) on = (t / 100) % 2;
  else if (WiFi.status() != WL_CONNECTED) on = (t / 500) % 2;
  else if (batteryPct != 255 && batteryPct < 10 && (t % 10000) < 600) on = (t / 100) % 2;
  else if (!welcomed) on = (t % 2000) < 80;
  else on = true;
  digitalWrite(LED_PIN, on ? HIGH : LOW);
}

// ---------------- Setup page ----------------
String htmlEscape(const String &s) {
  String o;
  for (char c : s) {
    if (c == '<') o += "&lt;"; else if (c == '>') o += "&gt;"; else if (c == '"') o += "&quot;"; else if (c == '&') o += "&amp;"; else o += c;
  }
  return o;
}
void handleRoot() {
  String p = F("<!DOCTYPE html><html><head><meta name='viewport' content='width=device-width'><title>Omnex glove</title>"
               "<style>body{font-family:sans-serif;max-width:420px;margin:20px auto;padding:0 12px}input,select{width:100%;padding:8px;margin:4px 0 12px}button{padding:10px 16px}</style></head><body>"
               "<h2>Omnex glove setup</h2><form method='POST' action='/save'>");
  p += "<label>Wi-Fi name</label><input name='ssid' value='" + htmlEscape(wifiSsid) + "' required>";
  p += F("<label>Wi-Fi password</label><input name='pass' type='password'>");
  p += "<label>Hand</label><select name='hand'><option value='L'" + String(hand == 'L' ? " selected" : "") + ">Left</option><option value='R'" + String(hand == 'R' ? " selected" : "") + ">Right</option></select>";
  p += "<label>Glove name</label><input name='name' maxlength='24' value='" + htmlEscape(gloveName) + "'>";
  p += "<label>Omnex PC address (optional, for example 192.168.1.20)</label><input name='pc' value='" + htmlEscape(pcAddr) + "'>";
  p += "<p>Glove id: <b>" + String(gloveId) + "</b></p><button type='submit'>Save and restart</button></form></body></html>";
  web.send(200, "text/html", p);
}
void handleSave() {
  prefs.putString("ssid", web.arg("ssid").substring(0, 32));
  if (web.arg("pass").length()) prefs.putString("pass", web.arg("pass").substring(0, 64));
  prefs.putString("hand", web.arg("hand") == "L" ? "L" : "R");
  prefs.putString("name", web.arg("name").substring(0, 24));
  prefs.putString("pc", web.arg("pc").substring(0, 40));
  web.send(200, "text/html", String(F("<html><body style='font-family:sans-serif'><h2>Saved.</h2><p>The glove restarts and joins your Wi-Fi. Pair it in Omnex: Settings, Gloves.</p></body></html>")));
  delay(800);
  ESP.restart();
}
void startSetupMode() {
  setupMode = true;
  char apName[24];
  uint64_t mac = ESP.getEfuseMac();
  snprintf(apName, sizeof(apName), "Omnex-Glove-%04X", (uint16_t)(mac >> 32));
  WiFi.mode(WIFI_AP);
  WiFi.softAP(apName, AP_PASSWORD);
  web.on("/", handleRoot);
  web.on("/save", HTTP_POST, handleSave);
  web.begin();
  Serial.printf("Setup: join %s (password %s), open http://192.168.4.1\n", apName, AP_PASSWORD);
}

// ---------------- Sensors ----------------
void readFingers() {
  for (int i = 0; i < 5; i++) {
    int sum = 0;
    for (int k = 0; k < 4; k++) sum += analogRead(FINGER_PINS[i]);
    float v = sum / (4.0f * 4095.0f);
#if SENSOR_FLEX
    v = 1.0f - v;  // with the flex sensor on top of the divider, bending lowers the voltage
#endif
    fingers[i] += SMOOTH * (v - fingers[i]);
  }
}

uint8_t touchBits() {
#if TOUCH_PADS
  uint8_t b = 0;
  for (int i = 0; i < 4; i++) if (digitalRead(TOUCH_PINS[i]) == LOW) b |= (1 << i);
  return b;
#else
  return 0;
#endif
}

void readBattery() {
  uint32_t mv = 0;
  for (int k = 0; k < 8; k++) mv += analogReadMilliVolts(BATTERY_PIN);
  batteryV = (mv / 8.0f) * 2.0f / 1000.0f;  // the 100k / 100k divider halves it
  if (batteryV < 2.5f) { batteryPct = 255; return; }  // nothing connected to the sense pin
  // A rough LiPo curve: 3.3 V empty … 4.2 V full.
  const float v[] = {3.30f, 3.60f, 3.70f, 3.80f, 3.90f, 4.00f, 4.20f};
  const float p[] = {0, 10, 25, 45, 65, 80, 100};
  float pct = 100;
  for (int i = 1; i < 7; i++) if (batteryV <= v[i]) { pct = p[i - 1] + (p[i] - p[i - 1]) * (batteryV - v[i - 1]) / (v[i] - v[i - 1]); break; }
  batteryPct = (uint8_t)constrain(pct, 0.0f, 100.0f);
}

// MPU-6050 without a library: accelerometer + gyroscope, a complementary filter for roll and pitch, gyro for yaw.
const uint8_t MPU = 0x68;
float roll = 0, pitch = 0, yaw = 0;
uint32_t imuLast = 0;
bool mpuBegin() {
  Wire.beginTransmission(MPU);
  if (Wire.endTransmission() != 0) return false;
  Wire.beginTransmission(MPU); Wire.write(0x6B); Wire.write(0); Wire.endTransmission();     // wake up
  Wire.beginTransmission(MPU); Wire.write(0x1B); Wire.write(0x08); Wire.endTransmission();  // gyro ±500 °/s
  Wire.beginTransmission(MPU); Wire.write(0x1C); Wire.write(0x08); Wire.endTransmission();  // accel ±4 g
  imuLast = micros();
  return true;
}
void mpuRead() {
  Wire.beginTransmission(MPU); Wire.write(0x3B); Wire.endTransmission(false);
  if (Wire.requestFrom(MPU, (uint8_t)14) != 14) return;
  int16_t r[7];
  for (int i = 0; i < 7; i++) {
    int hi = Wire.read();  // two statements: the high byte must be read first
    int lo = Wire.read();
    r[i] = (int16_t)((hi << 8) | lo);
  }
  const float g = 9.80665f / 8192.0f, dps = 1.0f / 65.5f, d2r = 0.0174533f;
  accel[0] = r[0] * g; accel[1] = r[1] * g; accel[2] = r[2] * g;
  uint32_t now = micros();
  float dt = (now - imuLast) / 1e6f;
  imuLast = now;
  float ar = atan2f(accel[1], accel[2]), ap = atan2f(-accel[0], sqrtf(accel[1] * accel[1] + accel[2] * accel[2]));
  roll = 0.98f * (roll + r[4] * dps * d2r * dt) + 0.02f * ar;
  pitch = 0.98f * (pitch + r[5] * dps * d2r * dt) + 0.02f * ap;
  yaw += r[6] * dps * d2r * dt;  // drifts slowly without a magnetometer
  float cr = cosf(roll / 2), sr = sinf(roll / 2), cp = cosf(pitch / 2), sp = sinf(pitch / 2), cy = cosf(yaw / 2), sy = sinf(yaw / 2);
  quat[0] = cr * cp * cy + sr * sp * sy;
  quat[1] = sr * cp * cy - cr * sp * sy;
  quat[2] = cr * sp * cy + sr * cp * sy;
  quat[3] = cr * cp * sy - sr * sp * cy;
}

void imuBegin() {
  Wire.begin(I2C_SDA, I2C_SCL);
  Wire.setClock(400000);
#if USE_BNO085
  if (bno.begin_I2C()) {
    bno.enableReport(SH2_GAME_ROTATION_VECTOR, 10000);
    bno.enableReport(SH2_ACCELEROMETER, 10000);
    hasImu = true;
    return;
  }
#endif
  hasMpu = mpuBegin();
  hasImu = hasMpu;
}
void imuRead() {
#if USE_BNO085
  if (!hasMpu && hasImu) {
    while (bno.getSensorEvent(&bnoValue)) {
      if (bnoValue.sensorId == SH2_GAME_ROTATION_VECTOR) {
        quat[0] = bnoValue.un.gameRotationVector.real; quat[1] = bnoValue.un.gameRotationVector.i;
        quat[2] = bnoValue.un.gameRotationVector.j; quat[3] = bnoValue.un.gameRotationVector.k;
      } else if (bnoValue.sensorId == SH2_ACCELEROMETER) {
        accel[0] = bnoValue.un.accelerometer.x; accel[1] = bnoValue.un.accelerometer.y; accel[2] = bnoValue.un.accelerometer.z;
      }
    }
    return;
  }
#endif
  if (hasMpu) mpuRead();
}

// ---------------- Network ----------------
void sendTo(const IPAddress &ip, const char *msg) {
  udp.beginPacket(ip, OMNEX_PORT);
  udp.write((const uint8_t *)msg, strlen(msg));
  udp.endPacket();
}
void sendHello() {
  char msg[160];
  int n = snprintf(msg, sizeof(msg), "{\"v\":1,\"type\":\"hello\",\"id\":\"%s\",\"hand\":\"%c\",\"name\":\"%s\",\"fw\":\"%s\"", gloveId, hand, gloveName.c_str(), FW_VERSION);
  if (batteryPct != 255) n += snprintf(msg + n, sizeof(msg) - n, ",\"battery\":%u", batteryPct);
  snprintf(msg + n, sizeof(msg) - n, "}");
  if ((uint32_t)omnexIp != 0) sendTo(omnexIp, msg);
  sendTo(IPAddress(255, 255, 255, 255), msg);  // found by Omnex when Gloves over Wi-Fi is on
}
void sendData() {
  char msg[300];
  int n = snprintf(msg, sizeof(msg), "{\"v\":1,\"id\":\"%s\",\"hand\":\"%c\",\"seq\":%lu,\"t\":%lu,\"fingers\":[%.3f,%.3f,%.3f,%.3f,%.3f]",
                   gloveId, hand, (unsigned long)seq, (unsigned long)millis(), fingers[0], fingers[1], fingers[2], fingers[3], fingers[4]);
  if (hasImu) n += snprintf(msg + n, sizeof(msg) - n, ",\"quat\":[%.4f,%.4f,%.4f,%.4f],\"accel\":[%.2f,%.2f,%.2f]", quat[0], quat[1], quat[2], quat[3], accel[0], accel[1], accel[2]);
  if (batteryPct != 255) n += snprintf(msg + n, sizeof(msg) - n, ",\"battery\":%u", batteryPct);
  n += snprintf(msg + n, sizeof(msg) - n, ",\"touch\":%u,\"buttons\":0,\"rssi\":%d}", touchBits(), (int)constrain((int)WiFi.RSSI(), -127, 0));
  sendTo(omnexIp, msg);
}

// Commands from Omnex: {"v":1,"cmd":"welcome"|"buzz"|"pattern", ...}. Only from the Omnex PC once known.
String jsonField(const String &s, const char *key) {
  String k = String("\"") + key + "\":";
  int i = s.indexOf(k);
  if (i < 0) return "";
  i += k.length();
  if (s[i] == '"') { int e = s.indexOf('"', i + 1); return e < 0 ? "" : s.substring(i + 1, e); }
  int e = i;
  while (e < (int)s.length() && (isDigit(s[e]) || s[e] == '.' || s[e] == '-')) e++;
  return s.substring(i, e);
}
void readCommands() {
  int size = udp.parsePacket();
  if (size <= 0) return;
  char buf[200];
  int n = udp.read(buf, sizeof(buf) - 1);
  if (n <= 0) return;
  buf[n] = 0;
  IPAddress from = udp.remoteIP();
  String s(buf);
  if (jsonField(s, "v") != "1") return;
  String cmd = jsonField(s, "cmd");
  if (cmd == "welcome") {
    if (pcAddr.length() && (uint32_t)from != (uint32_t)omnexIp) return;  // a fixed PC address only trusts that PC
    omnexIp = from;
    if (!welcomed) Serial.printf("Paired with Omnex at %s\n", from.toString().c_str());
    welcomed = true;
    lastWelcome = millis();
    return;
  }
  if (!welcomed || (uint32_t)from != (uint32_t)omnexIp) return;
  if (cmd == "buzz") buzz(jsonField(s, "ms").toInt(), jsonField(s, "strength").toFloat());
  else if (cmd == "pattern") playPattern(jsonField(s, "name"));
}

// ---------------- Main ----------------
void setup() {
  Serial.begin(115200);
  pinMode(LED_PIN, OUTPUT);
  pinMode(BUTTON_PIN, INPUT_PULLUP);
#if TOUCH_PADS
  for (int i = 0; i < 4; i++) pinMode(TOUCH_PINS[i], INPUT_PULLUP);
#endif
  analogReadResolution(12);
  analogSetAttenuation(ADC_11db);  // the full 0–3.3 V range
  motorBegin();
  motorWrite(0);

  uint64_t mac = ESP.getEfuseMac();
  snprintf(gloveId, sizeof(gloveId), "glove-%06llx", (unsigned long long)((mac >> 24) & 0xFFFFFF));

  prefs.begin("omnexglove", false);
  // BOOT held for 3 s at power-up: forget the Wi-Fi and open the setup network again.
  uint32_t t0 = millis();
  while (digitalRead(BUTTON_PIN) == LOW && millis() - t0 < 3000) delay(10);
  if (millis() - t0 >= 3000) { prefs.clear(); Serial.println("Settings cleared."); }

  wifiSsid = prefs.getString("ssid", "");
  wifiPass = prefs.getString("pass", "");
  hand = prefs.getString("hand", "R") == "L" ? 'L' : 'R';
  gloveName = prefs.getString("name", hand == 'L' ? "Left glove" : "Right glove");
  pcAddr = prefs.getString("pc", "");
  if (pcAddr.length()) omnexIp.fromString(pcAddr);

  for (int i = 0; i < 5; i++) fingers[i] = 0;
  imuBegin();
  readBattery();
  Serial.printf("Omnex glove %s (%c), IMU: %s\n", gloveId, hand, hasImu ? "yes" : "no");

  if (wifiSsid.isEmpty()) return startSetupMode();
  WiFi.mode(WIFI_STA);
  WiFi.setSleep(false);  // lower latency; costs some battery
  WiFi.begin(wifiSsid.c_str(), wifiPass.c_str());
  udp.begin(OMNEX_PORT);
}

void loop() {
  ledLoop();
  motorLoop();
  if (setupMode) { web.handleClient(); return; }

  static uint32_t nextSend = 0, nextHello = 0, nextBattery = 0, lostSince = 0;
  uint32_t now = millis();
  if (WiFi.status() != WL_CONNECTED) {
    welcomed = false;
    if (!lostSince) lostSince = now;
    if (now - lostSince > 20000) { WiFi.disconnect(); WiFi.begin(wifiSsid.c_str(), wifiPass.c_str()); lostSince = now; }
    delay(5);
    return;
  }
  lostSince = 0;
  readCommands();
  if ((int32_t)(now - nextBattery) >= 0) { readBattery(); nextBattery = now + 5000; }
  // Hello every 2 s until paired, then every 5 s (Omnex welcomes each one, which keeps the pairing fresh).
  if ((int32_t)(now - nextHello) >= 0) { sendHello(); nextHello = now + (welcomed ? 5000 : 2000); }
  if (welcomed && now - lastWelcome > 15000) welcomed = pcAddr.length() > 0;  // Omnex went quiet
  if ((int32_t)(now - nextSend) >= 0) {
    nextSend = now + 1000 / SEND_HZ;
    readFingers();
    imuRead();
    if (welcomed || pcAddr.length()) { seq++; sendData(); }
  }
}
