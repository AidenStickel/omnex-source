// Phone voice update: a "Hey Omnex" turn from the phone runs the desktop's pipeline (built-in first,
// then AI), with the same refusals and confirm rules, and timers go to the phone. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { CONFIRM_TTL_MS, PhoneVoice, phoneCtx } from "../../src/lib/voice/phone.ts";

function setup({ ai = null, now = () => 1000 } = {}) {
  const ran = [];
  const pv = new PhoneVoice({
    wakePhrase: "Hey Omnex",
    macros: [],
    ai,
    now,
    newId: () => "c1",
    run: async (st, confirmed, side) => {
      ran.push({ action: st.action, args: st.args, confirmed });
      if (st.action === "timer") return { say: phoneCtx({ page: "home", settings: {}, setSetting: async () => {} }, [], confirmed, side).timers.start(300, "5 minute timer") };
      if (st.action === "open_page") return { say: "Opened Notes." };
      if (st.action === "power") return { say: "Locked." };
      return { say: "Done." };
    },
  });
  return { pv, ran };
}

test("a built-in command runs at once, without the wake phrase in the text", async () => {
  const { pv, ran } = setup();
  const t = await pv.turn({ text: "Hey Omnex, open notes" });
  assert.equal(t.status, "done");
  assert.equal(t.reply, "Opened Notes.");
  assert.equal(t.via, "built-in");
  assert.deepEqual(ran.map((r) => r.action), ["open_page"]);
  assert.equal(ran[0].confirmed, false);
});

test("risky steps wait for the phone's confirm, once", async () => {
  const { pv, ran } = setup();
  const t = await pv.turn({ text: "lock my pc" });
  assert.equal(t.status, "confirm");
  assert.equal(t.confirmId, "c1");
  assert.match(t.reply, /Say confirm or cancel/);
  assert.equal(ran.length, 0, "nothing runs before the confirm");
  const ok = await pv.turn({ text: "", confirmId: "c1", yes: true });
  assert.equal(ok.status, "done");
  assert.deepEqual(ran, [{ action: "power", args: { op: "lock" }, confirmed: true }]);
  const again = await pv.turn({ text: "", confirmId: "c1", yes: true });
  assert.equal(again.status, "error", "a confirm works once");
  assert.equal(ran.length, 1);
});

test("cancel and expired confirms run nothing", async () => {
  let clock = 1000;
  const { pv, ran } = setup({ now: () => clock });
  await pv.turn({ text: "lock my pc" });
  assert.match((await pv.turn({ text: "", confirmId: "c1", yes: false })).reply, /Nothing was done/);
  await pv.turn({ text: "lock my pc" });
  clock += CONFIRM_TTL_MS + 1;
  assert.equal((await pv.turn({ text: "", confirmId: "c1", yes: true })).status, "error");
  assert.equal(ran.length, 0);
});

test("timers go to the phone's Clock", async () => {
  const { pv } = setup();
  const t = await pv.turn({ text: "set a timer for 5 minutes" });
  assert.deepEqual(t.phoneActions, [{ kind: "timer", seconds: 300, label: "5 minute timer" }]);
  assert.match(t.reply, /on your phone/);
});

test("screen-only steps and refusals stay on the PC", async () => {
  const { pv, ran } = setup();
  assert.match((await pv.turn({ text: "click save" })).reply, /PC's screen/);
  assert.equal(ran.length, 0);
});

test("the AI understands what the built-in commands don't; without it, a clear message", async () => {
  const { pv, ran } = setup({ ai: async () => JSON.stringify({ actions: [{ action: "open_page", args: { page: "notes" } }], say: "Opening notes." }) });
  const t = await pv.turn({ text: "could you bring up my jottings" });
  assert.equal(t.via, "AI");
  assert.deepEqual(ran.map((r) => r.action), ["open_page"]);
  const { pv: off } = setup();
  const n = await off.turn({ text: "could you bring up my jottings" });
  assert.equal(n.status, "nothing");
  assert.match(n.reply, /Local AI/);
  const { pv: broken } = setup({ ai: async () => { throw new Error("LM Studio isn't running"); } });
  assert.match((await broken.turn({ text: "zzz qqq" })).reply, /LM Studio/);
});

test("only the wake phrase asks for a command", async () => {
  const { pv } = setup();
  assert.equal((await pv.turn({ text: "Hey Omnex" })).status, "nothing");
});

test("the phone context reads text aloud on the phone, not the PC", async () => {
  const side = { actions: [], spoken: [] };
  const ctx = phoneCtx({ page: "home", settings: {}, setSetting: async () => {} }, [], false, side);
  await ctx.speak("Your notes say hello.");
  assert.deepEqual(side.spoken, ["Your notes say hello."]);
  assert.match(await ctx.voice("faster"), /on the PC/);
});
