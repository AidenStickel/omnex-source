// Phone camera games: hand fixtures for the Dart port of the sign rules (mobile/lib/companion/signs.dart). Builds
// synthetic hands with the PC's own hand model (src/lib/camera/track/synthHand.ts) at several angles and records what
// the PC's one-picture rules (signs.ts signOf / fingerCount, gestures.ts) say, so mobile/test/companion_signs_test.dart
// checks the port gives the same answers. Usage: node scripts/phone-sign-fixtures.mjs
import { writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const { synthHand, seeded } = await import("../src/lib/camera/track/synthHand.ts");
const { signOf, fingerCount, rpsOf } = await import("../src/lib/camera/signs.ts");

const SHAPES = {
  fist: { curl: [1, 1, 1, 1], thumb: "tucked" },
  palm: { curl: [0, 0, 0, 0], thumb: "out" },
  peace: { curl: [0, 0, 1, 1], thumb: "tucked" },
  point: { curl: [0, 1, 1, 1], thumb: "tucked" },
  rockOn: { curl: [0, 1, 1, 0], thumb: "tucked" },
  three: { curl: [0, 0, 0, 1], thumb: "tucked" },
  ok: { curl: [0.55, 0, 0, 0], thumb: "touch" },
  thumbsUp: { curl: [1, 1, 1, 1], thumb: "out", roll: -Math.PI / 2 },
  four: { curl: [0, 0, 0, 0], thumb: "tucked" },
};
const rnd = seeded(42);
const out = [];
for (const [name, base] of Object.entries(SHAPES)) {
  for (const roll of [0, 0.25, -0.25]) {
    for (const left of [false, true]) {
      const spec = { ...base, roll: (base.roll ?? 0) + roll, left, noise: 0.01, rnd, cx: 0.4 + rnd() * 0.2, cy: 0.45 + rnd() * 0.1 };
      const h = synthHand(spec).image;
      const sign = signOf(h);
      out.push({ shape: name, roll, left, sign, count: fingerCount(h), rps: rpsOf(sign), pts: h.map((p) => [+p.x.toFixed(5), +p.y.toFixed(5)]) });
    }
  }
}
writeFileSync(join(ROOT, "mobile/test/fixtures/hand_signs.json"), JSON.stringify(out));
const tally = {};
for (const o of out) tally[`${o.shape}→${o.sign}`] = (tally[`${o.shape}→${o.sign}`] ?? 0) + 1;
console.log(out.length, "hands", tally);
