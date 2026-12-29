# Omnex glove protocol, version 1

Purpose: define how a DIY smart glove talks to Omnex.

EX: A glove sends small JSON packets over UDP to port 9876, 50 to 120 times a second. Omnex lists any glove that says hello, but only a paired glove can drive the PC. Omnex sends buzz commands back to the address the glove sends from.

The reference implementation is `src-tauri/src/gloves/` (Rust listener), `src/lib/gloves/` (fusion), `docs/gloves/firmware/omnex_glove/omnex_glove.ino` (ESP32 firmware) and `scripts/glove-sim.mjs` (simulator).

## 1. Transport

- UDP over Wi-Fi, port **9876**, one JSON object per datagram, UTF-8, at most **512 bytes**.
- Omnex binds `127.0.0.1:9876` by default. This serves the simulators and never triggers a firewall prompt.
- With **Settings → Gloves → Gloves over Wi-Fi** on, Omnex binds `0.0.0.0:9876`. Windows may then ask once to allow Omnex through the firewall. Allow **Private networks** only.
- Packets from one address beyond 400 a second are dropped for the rest of that second.
- Omnex keeps at most 16 seen gloves. The oldest unpaired glove makes room.

## 2. Glove to Omnex

### 2.1 Hello (discovery)

```json
{"v":1,"type":"hello","id":"glove-a1b2c3","hand":"R","name":"Right glove","fw":"1.0.0","battery":87}
```

- The glove broadcasts a hello to `255.255.255.255:9876` every 2 s until paired, then every 5 s.
- It also sends the hello to the saved Omnex PC address, when one is set.
- Omnex lists the glove under **Gloves** as "Found, not paired".
- Omnex answers a hello only from a **paired** glove, with a welcome (section 3.1).

### 2.2 Data frame

```json
{"v":1,"id":"glove-a1b2c3","hand":"R","seq":1042,"t":10420,
 "fingers":[0.05,0.62,0.10,0.08,0.07],
 "splay":[0.2,0.1,0.1,0.1],"quat":[0.99,0.01,0.02,0.10],"accel":[0.1,9.8,0.3],
 "battery":87,"buttons":0,"touch":1,"rssi":-55}
```

| Field | Required | Type and range | Meaning |
|---|---|---|---|
| `v` | yes | 1 | Protocol version. |
| `id` | yes | 1–32 chars of `A–Z a–z 0–9 _ - . :` | Stable glove id. The firmware uses `glove-` plus 6 hex digits of the chip id. |
| `hand` | yes | `"L"` or `"R"` | The wearer's own hand. |
| `seq` | no | integer 0 … 2³²−1 | Counter. Older packets are dropped. A jump back of 1000 or more means the glove restarted. |
| `t` | no | integer ms ≥ 0 | The glove's own clock. |
| `fingers` | yes | 5 numbers, −0.05 … 1.05 | Thumb, index, middle, ring, pinky. 0 = straight, 1 = curled. Values within 0.05 outside 0..1 are clamped. Omnex calibration maps any raw range. |
| `splay` | no | 4 numbers, 0 … 1 | Spread between neighbor fingers. |
| `quat` | no | 4 numbers w, x, y, z | Orientation. Normalized by Omnex. A length outside 0.5 … 1.5 is rejected. |
| `accel` | no | 3 numbers, ±200 | Acceleration in m/s². |
| `battery` | no | integer 0 … 100 | Battery percent. |
| `buttons` | no | integer 0 … 255 | Bit mask of physical buttons. |
| `touch` | no | integer 0 … 15 | Fingertip pads touching the thumb pad: bit 0 index, 1 middle, 2 ring, 3 pinky. A set bit is a certain pinch. |
| `rssi` | no | integer −127 … 0 | Wi-Fi signal in dBm. |

Unknown fields are ignored. A packet that breaks any rule above is dropped whole and counted as rejected.

## 3. Omnex to glove

Omnex sends commands to the source address and port of the glove's last packet. The firmware accepts commands only from the address that welcomed it.

### 3.1 Welcome

```json
{"v":1,"cmd":"welcome","port":9876}
```

The glove now sends its data frames to the address this came from.

### 3.2 Buzz

```json
{"v":1,"cmd":"buzz","ms":120,"strength":0.80}
```

`ms` is kept within 1 … 2000. `strength` is kept within 0 … 1 (PWM duty).

### 3.3 Pattern

```json
{"v":1,"cmd":"pattern","name":"grab"}
```

| Name | Played as | Sent when |
|---|---|---|
| `click` | 25 ms at 70 % | A finger-mouse click; hands on screen click. |
| `grab` | 60 ms at 90 % | A drag starts; a window is grabbed. |
| `drop` | 2 × 30 ms at 60 % | A drag ends; a window is dropped. |
| `ok` | 2 × 60 ms at 80 % | Calibration saved. |
| `error` | 3 × 80 ms at 100 % | Something failed. |
| `pair` | 300 ms at 80 % | The glove was just paired. |

## 4. Pairing

1. The owner presses **Pair** on a found glove. Omnex stores its id in `device.gloves.paired` (this PC only).
2. Omnex sends a welcome and the `pair` pattern. The glove buzzes once.
3. Frames from unpaired gloves never reach the window. Unpaired gloves get no welcome and no buzz.
4. Simulated gloves (ids starting `sim-`) count only while **Simulate a glove** is on, and only from 127.0.0.1.

Threat model: pairing stops a neighbor's glove or a stray device from driving the PC by accident. It is not cryptographic. Anyone on the same network can copy a glove id. Keep **Gloves over Wi-Fi** off on untrusted networks.

## 5. Inside Omnex

- Rust emits `omnex://glove` with `{frames:[…]}` for paired gloves, at most 60 times a second.
- Rust emits `omnex://glove-list` with the Found list when it changes and once a second while gloves talk.
- With no glove sending, the listener thread blocks in `recv_from` and wakes twice a second. The window runs no timers.
- The window applies calibration (`device.gloves.calib.<id>`) and hysteresis, then exposes `handState(hand)` and `buzz(hand, kind)` from `src/lib/gloves/hands.ts`.

## 6. BLE (optional, later)

BLE is documented for a future firmware. Omnex does not implement it yet.

| Item | UUID | Properties | Content |
|---|---|---|---|
| Service | `7a1e0001-5d4b-4c3e-9a2f-6f6d6e657831` | — | Omnex glove |
| Frame | `7a1e0002-5d4b-4c3e-9a2f-6f6d6e657831` | Notify | 19-byte binary frame below, at 50–100 Hz |
| Command | `7a1e0003-5d4b-4c3e-9a2f-6f6d6e657831` | Write without response | The JSON commands of section 3 |
| Info | `7a1e0004-5d4b-4c3e-9a2f-6f6d6e657831` | Read | The hello JSON of section 2.1 |

Binary frame (little-endian, fits the default 20-byte payload):

| Bytes | Type | Field |
|---|---|---|
| 0 | u8 | version = 1 |
| 1 | u8 | flags: bit 0 = right hand, bit 1 = quaternion present |
| 2–3 | u16 | seq |
| 4–8 | 5 × u8 | fingers × 255, thumb → pinky |
| 9 | u8 | touch (low 4 bits) and buttons (high 4 bits) |
| 10 | u8 | battery percent (255 = unknown) |
| 11–18 | 4 × i16 | quaternion w, x, y, z × 32767 |

## References

[1] J. Postel, "User Datagram Protocol," IETF, RFC 768, Aug. 1980.

[2] T. Bray, Ed., "The JavaScript Object Notation (JSON) Data Interchange Format," IETF, RFC 8259, Dec. 2017.

[3] Bluetooth SIG, "Core Specification 5.4, Vol. 3, Part G: Generic Attribute Profile (GATT)," 2023.
