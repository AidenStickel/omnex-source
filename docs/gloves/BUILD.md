# Building an Omnex smart glove

Purpose: show how to wire and assemble one DIY glove that works with Omnex.

EX: Each glove is an ESP32 board, five finger sensors, an optional IMU, a vibration motor driven by a transistor, and a LiPo battery with a TP4056 charger. Both gloves use the same pins and firmware; only the hand setting differs. The full illustrated guide with shopping lists is `docs/Omnex_Smart_Glove_Guide.pdf`.

Firmware: `docs/gloves/firmware/omnex_glove/omnex_glove.ino`. Protocol: `docs/gloves/PROTOCOL.md`.

First time, no soldering: `docs/Omnex_Beginner_Glove_Guide.pdf` (sources in `docs/gloves-guide/beginner/`) builds one test glove from an ESP32 DevKit, five B10K dials on badge reels, push-on jumper wires and a mini breadboard.

## 1. Pinout (both gloves)

| Function | ESP32 pin | Notes |
|---|---|---|
| Thumb sensor | GPIO 36 (VP) | ADC1. Input only. |
| Index sensor | GPIO 39 (VN) | ADC1. Input only. |
| Middle sensor | GPIO 34 | ADC1. Input only. |
| Ring sensor | GPIO 35 | ADC1. Input only. |
| Pinky sensor | GPIO 32 | ADC1. |
| Battery sense | GPIO 33 | ADC1, through a 100 kΩ / 100 kΩ divider. |
| Vibration motor | GPIO 23 | PWM, through 1 kΩ to the transistor base. |
| Status LED | GPIO 2 | On-board LED on most boards. |
| IMU SDA / SCL | GPIO 21 / GPIO 22 | 3.3 V I²C. MPU-6050 at 0x68 or BNO085 at 0x4A. |
| Touch pads (optional) | GPIO 26, 27, 14, 13 | Index, middle, ring, pinky pads. Thumb pad to GND. |
| Setup reset | GPIO 0 (BOOT) | Press and release EN, then within about half a second hold BOOT for 4 s to reopen the setup network. Do not hold BOOT while the board starts: the chip then waits for an upload instead. |

Use only ADC1 pins (32–39) for sensors. ADC2 stops working while Wi-Fi runs [1].

## 2. Finger sensors

### 2a. Flex sensors (simplest)

Each flex sensor forms a voltage divider with a fixed resistor. A 2.2-inch flex sensor reads about 25 kΩ flat and rises when bent. A 47 kΩ fixed resistor suits it. Match the fixed resistor to the middle of your sensor's range.

```
 3V3 ──[ flex sensor ]──┬── GPIO (36/39/34/35/32)
                        │
                     [ 47 kΩ ]
                        │
 GND ───────────────────┘
```

Bending raises the flex resistance and lowers the pin voltage. The firmware flips it (`SENSOR_FLEX 1`) so curl rises.

### 2b. Potentiometer spools (most accurate, LucidGloves style)

A 10 kΩ linear potentiometer turns as a string on a spring-loaded spool is pulled by the finger [2].

```
 3V3 ── pot end A
 GND ── pot end B
 GPIO ── pot wiper (middle pin)
```

Set `SENSOR_FLEX 0` for spools. Omnex calibration handles either direction.

## 3. Vibration motor

A coin motor draws 60–100 mA. A GPIO pin gives at most about 20–40 mA. A transistor switches the motor. A diode absorbs the motor's voltage spike when it turns off.

```
 BAT+ (switched) ──┬──────────────┐
                   │              │
              [ motor ]      ┌────┴────┐
                   │         │ 1N4148  │  (diode: stripe/cathode to BAT+)
                   ├─────────┘   or    │
                   │           1N5819  │
                   │
                 C │
 GPIO 23 ─[1 kΩ]─ B  2N2222 (NPN) or AO3400 (N-MOSFET: gate via 100 Ω, 100 kΩ gate to GND)
                 E │
                   │
 GND ──────────────┘
```

- The diode sits across the motor, cathode to the positive side.
- Power the motor from the switched battery line, not the 3.3 V regulator.

## 4. Power

```
 USB 5V ──► [ TP4056 with protection ]
                B+  B-  ◄── LiPo 3.7 V, 500–1000 mAh (JST)
               OUT+ OUT-
                │    │
          [ slide switch ]
                │    │
                ├────┼──► motor supply (section 3)
                │    │
     [ AP2112K-3.3 LDO, 10 µF in and out ]
                │    │
               3V3  GND  ──► ESP32 3V3 and GND pins
                │
 BAT+ (OUT+) ──[100 kΩ]──┬──[100 kΩ]── GND
                         └── GPIO 33 (battery sense)
```

- Use a TP4056 module with the DW01 protection chip (marked "with protection", six pads).
- Feed the ESP32 through a low-dropout 3.3 V regulator. Do not feed a LiPo into the board's 5 V pin when it has an AMS1117 regulator. The AMS1117 needs about 4.4 V in.
- Easier option: an ESP32 board with a LiPo connector and charger built in (LOLIN32 Lite style). Then skip the TP4056 and the regulator.
- Do not charge and run Wi-Fi at full rate inside a closed glove. Charging warms the cell.

## 5. Optional IMU

```
 ESP32 3V3 ── VIN / VCC      MPU-6050 (0x68) or BNO085 (0x4A)
 ESP32 GND ── GND
 GPIO 21   ── SDA
 GPIO 22   ── SCL
```

- MPU-6050: found automatically. No library needed. Yaw drifts slowly.
- BNO085: set `USE_BNO085 1` and install the "Adafruit BNO08x" library. It gives a stable orientation.

## 6. Optional touch pads

Sew conductive thread or stick copper tape on each fingertip and on the thumb tip. Wire the thumb pad to GND. Wire each fingertip pad to its GPIO (26 index, 27 middle, 14 ring, 13 pinky). Set `TOUCH_PADS 1`. A touch reads LOW. Omnex treats it as a certain pinch.

## 7. Full wiring, one glove

```
                    ┌─────────────────────────────── ESP32 board ───────────────────────────────┐
 Thumb  sensor ─────┤ GPIO36 (VP)                                               GPIO23 ├──[1k]── Q1 base ── motor (section 3)
 Index  sensor ─────┤ GPIO39 (VN)                                               GPIO21 ├── IMU SDA
 Middle sensor ─────┤ GPIO34                                                    GPIO22 ├── IMU SCL
 Ring   sensor ─────┤ GPIO35                                                    GPIO2  ├── status LED
 Pinky  sensor ─────┤ GPIO32                                     GPIO26/27/14/13 (pads) ├── fingertip pads
 Battery divider ───┤ GPIO33                                                      3V3  ├── sensors' top, IMU VCC
                    │ GND ─────────────────── common ground ─────────────────────  GND ├── dividers, IMU, Q1 emitter
                    └────────────────────────────────────────────────────────────────────┘
 Each flex sensor:  3V3 ── flex ── pin ── 47 kΩ ── GND        Each spool pot:  3V3 ── pot ── GND, wiper ── pin
```

The left and right gloves are mirror images on the hand. Their wiring is identical. Set the hand on the setup page.

## 8. Assembly tips

- Mount the board and battery on the back of the hand, in a 3D-printed case or a padded pouch.
- Route each sensor wire along the back of its finger. Leave a slack loop at every knuckle.
- Glue the wires down at the wrist and at the board (strain relief). Cover every joint with heat-shrink.
- Flex sensors: fix only the fingertip end. Let the base slide in a sleeve, so bending doesn't stretch it.
- Keep the motor away from the IMU. Put it on the palm side or the wrist strap.

## 9. First test

1. Flash the firmware (Arduino IDE, board "ESP32 Dev Module"). Open the serial monitor at 115200 baud.
2. Join the "Omnex-Glove-XXXX" network (password `omnexglove`). Open http://192.168.4.1. Enter Wi-Fi, hand and name.
3. In Omnex: **Settings → Gloves**, turn on **Gloves over Wi-Fi**, press **Pair** on the glove, then **Calibrate**.
4. Press **Test buzz**. The motor should run for 0.2 s.

## References

[1] Espressif Systems, "ESP32 Series Datasheet," v4.x, Sec. "Analog-to-Digital Converter," 2023.

[2] LucidVR, "Prototype 4 Parts List," LucidGloves wiki, GitHub. [Online]. Available: https://github.com/LucidVR/lucidgloves/wiki/Prototype-4-Parts-List

[3] Texas Instruments, "Snubber Circuits: Theory, Design and Application," Application Report SLUP100, 1993.
