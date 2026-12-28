#!/usr/bin/env node
// Omnex smart glove simulator: sends real glove packets (docs/gloves/PROTOCOL.md) over UDP so you can test
// pairing, calibration, live finger bars, gestures and haptics before you build any hardware. No packages needed.
//
//   node scripts/glove-sim.mjs                      right glove, open / pinch / fist cycle, 100 Hz, to this PC
//   node scripts/glove-sim.mjs --hand both          a left and a right glove
//   node scripts/glove-sim.mjs --mode pinch         hold one shape: open | pinch | fist | point | wave | cycle
//   node scripts/glove-sim.mjs --touch              also send fingertip touch pads (certain pinches)
//   node scripts/glove-sim.mjs --host 192.168.1.20  another PC (needs Gloves over Wi-Fi there)
//   node scripts/glove-sim.mjs --rate 60 --seconds 30 --id my-test-glove
//
// Its gloves are named glove-sim-L / glove-sim-R: pair them in Settings → Gloves (unpaired gloves are only
// listed). Buzz commands from Omnex are printed as they arrive. Stop with Ctrl+C.
import dgram from "node:dgram";

const args = process.argv.slice(2);
const opt = (name, d) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : d;
};
const has = (name) => args.includes(`--${name}`);
if (has("help") || has("h")) {
  console.log(
    [
      "Usage: node scripts/glove-sim.mjs [--hand L|R|both] [--mode cycle|open|pinch|fist|point|wave]",
      "                                [--host 127.0.0.1] [--port 9876] [--rate 100] [--seconds 0]",
      "                                [--id glove-sim] [--touch] [--no-hello] [--quiet]",
    ].join("\n"),
  );
  process.exit(0);
}

const host = opt("host", "127.0.0.1");
const port = Number(opt("port", "9876"));
const rate = Math.max(1, Math.min(200, Number(opt("rate", "100"))));
const seconds = Number(opt("seconds", "0"));
const mode = opt("mode", "cycle");
const base = opt("id", "glove-sim");
const handOpt = opt("hand", "R").toUpperCase();
const hands = handOpt === "BOTH" ? ["L", "R"] : [handOpt === "L" ? "L" : "R"];
const touchPads = has("touch");
const quiet = has("quiet");

const SHAPES = {
  open: [0.05, 0.04, 0.05, 0.06, 0.05],
  pinch: [0.55, 0.6, 0.12, 0.1, 0.1],
  fist: [0.8, 0.92, 0.94, 0.93, 0.9],
  point: [0.7, 0.05, 0.9, 0.92, 0.9],
};
const lerp = (a, b, k) => a.map((v, i) => v + (b[i] - v) * Math.max(0, Math.min(1, k)));

/** The fingers (thumb → pinky) and touch pads at `ms`, the same cycle as Omnex's built-in simulated glove. */
export function fingersAt(ms, which = mode, phase = 0) {
  const wob = Math.sin(ms / 350) * 0.03;
  const out = (f, touch = 0) => ({ fingers: f.map((v) => Math.max(0, Math.min(1, v + wob))), touch });
  if (which === "wave") return out(SHAPES.open.map((v, i) => v + 0.08 * Math.sin(ms / 250 + i * 0.6)));
  if (which !== "cycle") return out(SHAPES[which] ?? SHAPES.open, which === "pinch" ? 1 : 0);
  const t = (ms + phase) % 6000;
  if (t < 1500) return out(SHAPES.open);
  if (t < 1700) return out(lerp(SHAPES.open, SHAPES.pinch, (t - 1500) / 200));
  if (t < 2400) return out(SHAPES.pinch, 1);
  if (t < 2600) return out(lerp(SHAPES.pinch, SHAPES.open, (t - 2400) / 200));
  if (t < 3000) return out(SHAPES.open);
  if (t < 3250) return out(lerp(SHAPES.open, SHAPES.fist, (t - 3000) / 250));
  if (t < 4400) return out(SHAPES.fist);
  if (t < 4650) return out(lerp(SHAPES.fist, SHAPES.open, (t - 4400) / 250));
  return out(SHAPES.open);
}

const sock = dgram.createSocket("udp4");
const start = Date.now();
let seq = 0;
let battery = 100;
let welcomed = false;
const r3 = (v) => Math.round(v * 1000) / 1000;

function packet(hand) {
  const ms = Date.now() - start;
  const { fingers, touch } = fingersAt(ms, mode, hand === "L" ? 3000 : 0);
  const a = ms / 2000;
  const w = Math.cos(a / 2);
  const z = Math.sin(a / 2) * 0.3;
  const n = Math.hypot(w, z);
  const p = { v: 1, id: `${base}-${hand}`, hand, seq, t: ms, fingers: fingers.map(r3), quat: [r3(w / n), 0, 0, r3(z / n)], accel: [0, 9.81, 0], battery: Math.round(battery), rssi: -50 };
  if (touchPads) p.touch = touch;
  return JSON.stringify(p);
}

function hello(hand) {
  return JSON.stringify({ v: 1, type: "hello", id: `${base}-${hand}`, hand, name: `Simulator ${hand === "L" ? "left" : "right"}`, fw: "sim-1.0.0", battery: Math.round(battery) });
}

sock.on("message", (msg) => {
  let c;
  try {
    c = JSON.parse(String(msg));
  } catch {
    return;
  }
  if (c.cmd === "welcome") {
    if (!welcomed && !quiet) console.log("Omnex says welcome (this glove is paired).");
    welcomed = true;
    return;
  }
  if (c.cmd === "buzz") console.log(`BUZZ ${"#".repeat(Math.max(1, Math.round((c.ms ?? 0) / 20)))} ${c.ms} ms at ${Math.round((c.strength ?? 0) * 100)}%`);
  else if (c.cmd === "pattern") console.log(`BUZZ pattern "${c.name}"`);
});

sock.bind(0, () => {
  sock.setBroadcast(true);
  console.log(`Sending ${hands.map((h) => `${base}-${h}`).join(" and ")} to ${host}:${port} at ${rate} Hz (${mode}). Pair it in Settings → Gloves. Ctrl+C stops.`);
  const sendHello = () => hands.forEach((h) => sock.send(hello(h), port, host));
  if (!has("no-hello")) {
    sendHello();
    setInterval(sendHello, 2000);
  }
  const timer = setInterval(() => {
    seq = (seq + 1) >>> 0;
    battery = Math.max(5, battery - 0.0005);
    for (const h of hands) sock.send(packet(h), port, host);
    if (!quiet && seq % (rate * 3) === 0) {
      const { fingers } = fingersAt(Date.now() - start);
      console.log(`  ${seq} packets · fingers ${fingers.map((v) => v.toFixed(2)).join(" ")}`);
    }
  }, 1000 / rate);
  if (seconds > 0)
    setTimeout(() => {
      clearInterval(timer);
      sock.close();
      console.log(`Done after ${seconds} s.`);
      process.exit(0);
    }, seconds * 1000);
});
