// Hands on screen overlay: draws what Rust passes in window.hs({ h, w, c, n }).
// h: hands [{ p: [x0, y0, ... x20, y20] (0..1 of this window), s: state, g: fist progress 0..1, f: 1 just grabbed }]
// w: windows to outline [{ x, y, w, h (0..1), k: "hover" | "grab" | "fist" | "lost" (held, hand out of view) |
//    "flick" (a flick just fired: a bright flash with its label t) }];
// p: where a held window goes if let go now (an edge drop) [{ x, y, w, h, t: label }];
// c: { m: text, x, y } or null;
// n: seconds before it turns off with no hands (0 = hands in view); m: the speed meter { t, x, y } or null.
// Between camera checks the joints and outlines are filled in at the screen's own rate (requestAnimationFrame): each
// refresh covers a share of what is left, and at least as much as the hand moves in that time, never past the
// newest place (so nothing overshoots when a hand stops). It only redraws while something moves or changes; while
// checks keep coming it stays on the screen's beat to know how long a refresh is.
(function () {
  var CYAN = "#2fe6ff";
  var BONES = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12], [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [0, 17]];
  // Ready, pinched and holding, said under each hand (the fist has its own ring).
  var SAYS = { idle: "Ready", pinch: "Pinched", none: "Pinched", grab: "Holding", resize: "Holding", tab: "Holding" };
  var LOST = "Hand lost, still holding";
  var TIPS = { 4: 1, 8: 1, 12: 1, 16: 1, 20: 1 };
  var cv = document.getElementById("c");
  var cx = cv.getContext("2d");
  var cardEl = document.getElementById("card");
  var leftEl = document.getElementById("left");
  var meterEl = document.getElementById("meter");
  var W = 0, H = 0, dpr = 1;
  var target = { h: [], w: [], p: [] };
  var cur = {};
  // Filling in: the share of what is left covered each refresh, and the time between checks (ms, followed). Chosen
  // on tests/ui/handsDraw.test.mjs.
  var SHARE = 0.42;
  var every = 33;
  var gaps = [];
  var lastAt = -1;
  // The screen's refresh time (ms), measured between refreshes; `beat` is the last one; `fresh`: something new.
  var frameMs = 16.7;
  var beat = -1;
  var fresh = false;
  var busy = false;
  var raf = 0;
  var dirty = null;

  function size() {
    dpr = window.devicePixelRatio || 1;
    W = window.innerWidth;
    H = window.innerHeight;
    cv.width = Math.round(W * dpr);
    cv.height = Math.round(H * dpr);
    cx.setTransform(dpr, 0, 0, dpr, 0, 0);
    dirty = null;
    fresh = true;
    kick();
  }
  window.addEventListener("resize", size);

  function kick() {
    if (!raf) raf = requestAnimationFrame(draw);
  }

  // Where something drawn is now, between `from` and `to`.
  function place(a) {
    // Called once per refresh.
    var more = false;
    for (var j = 0; j < a.to.length; j++) {
      var rem = a.to[j] - a.at[j];
      // Checks far apart: cover less each refresh, so it glides through the wait instead of hopping.
      var step = Math.max(Math.abs(rem) * (every > 90 ? (SHARE * 66) / every : SHARE), a.v[j] * frameMs);
      a.at[j] = step >= Math.abs(rem) ? a.to[j] : a.at[j] + (rem < 0 ? -step : step);
      if (Math.abs(a.to[j] - a.at[j]) > 0.00005) more = true;
    }
    return more;
  }

  function aim(key, to) {
    var a = cur[key];
    if (!a || a.to.length !== to.length) a = cur[key] = { at: to.slice(), to: to, v: to.map(function () { return 0; }) };
    else {
      // How fast each number is going, per ms, from the last check to this one.
      a.v = to.map(function (x, j) { return Math.abs(x - a.to[j]) / every; });
      a.to = to;
    }
  }

  window.hs = function (s) {
    if (!s) return;
    var now = performance.now();
    var gap = now - lastAt;
    // The middle of the last three gaps: one long pause (nothing changed) says nothing about the check rate, three
    // checks in a row that far apart do.
    if (lastAt >= 0 && gap > 8 && gap < 450) {
      gaps.push(gap);
      if (gaps.length > 3) gaps.shift();
      var mid = gaps.slice().sort(function (a, b) { return a - b; })[gaps.length >> 1];
      if (gaps.length === 3) every += (mid - every) * (mid > 90 ? 0.6 : 0.25);
    }
    lastAt = now;
    target = { h: s.h || [], w: s.w || [], p: s.p || [] };
    var keep = {};
    target.h.forEach(function (hd, k) {
      if (!hd.p || hd.p.length < 42) return;
      var key = "h" + (hd.i != null ? hd.i : k);
      aim(key, hd.p);
      keep[key] = 1;
    });
    target.w.forEach(function (r, k) {
      var key = "w" + (r.i != null ? r.i : k);
      aim(key, [r.x, r.y, r.w, r.h]);
      keep[key] = 1;
    });
    for (var ck in cur) if (!keep[ck]) delete cur[ck];
    if (s.m && s.m.t) {
      meterEl.textContent = s.m.t;
      meterEl.style.left = Math.max(0, s.m.x * W) + 12 + "px";
      meterEl.style.top = Math.max(0, s.m.y * H) - 34 + "px";
      meterEl.style.display = "block";
    } else meterEl.style.display = "none";
    if (s.c && s.c.m) {
      cardEl.textContent = s.c.m;
      cardEl.style.left = Math.min(Math.max(s.c.x * W, 220), W - 220) + "px";
      cardEl.style.top = Math.min(Math.max(s.c.y * H, 60), H - 60) + "px";
      cardEl.style.display = "block";
    } else cardEl.style.display = "none";
    if (s.n > 0) {
      leftEl.textContent = "Hands off in " + s.n + " s (no hands in view)";
      leftEl.style.display = "block";
    } else leftEl.style.display = "none";
    fresh = true;
    kick();
  };

  function grow(b, x, y, pad) {
    if (!b) return { x0: x - pad, y0: y - pad, x1: x + pad, y1: y + pad };
    b.x0 = Math.min(b.x0, x - pad); b.y0 = Math.min(b.y0, y - pad);
    b.x1 = Math.max(b.x1, x + pad); b.y1 = Math.max(b.y1, y + pad);
    return b;
  }

  // A short word with a dark edge, readable on any window.
  function label(text, x, y) {
    cx.save();
    cx.font = "600 13px system-ui, sans-serif";
    cx.textAlign = "center";
    cx.textBaseline = "middle";
    cx.lineWidth = 3;
    cx.strokeStyle = "rgba(4, 18, 26, 0.88)";
    cx.shadowBlur = 0;
    cx.setLineDash([]);
    cx.strokeText(text, x, y);
    cx.fillStyle = "#dffaff";
    cx.fillText(text, x, y);
    cx.restore();
  }

  // The edge drop's preview: the area it will fill, softly filled, dashed, with its name in the middle.
  function preview(r, box) {
    var x = r.x * W, y = r.y * H, w = r.w * W, h = r.h * H;
    cx.save();
    cx.fillStyle = "rgba(47, 230, 255, 0.10)";
    cx.fillRect(x + 6, y + 6, Math.max(0, w - 12), Math.max(0, h - 12));
    cx.strokeStyle = "rgba(160, 248, 255, 0.9)";
    cx.lineWidth = 3;
    cx.setLineDash([14, 8]);
    cx.shadowColor = CYAN;
    cx.shadowBlur = 12;
    cx.strokeRect(x + 6, y + 6, Math.max(0, w - 12), Math.max(0, h - 12));
    cx.restore();
    if (r.t) {
      cx.save();
      cx.font = "600 20px system-ui, sans-serif";
      cx.textAlign = "center";
      cx.textBaseline = "middle";
      cx.lineWidth = 4;
      cx.strokeStyle = "rgba(4, 18, 26, 0.9)";
      cx.strokeText(r.t, x + w / 2, y + h / 2);
      cx.fillStyle = "#dffaff";
      cx.fillText(r.t, x + w / 2, y + h / 2);
      cx.restore();
    }
    box = grow(box, x, y, 20);
    return grow(box, x + w, y + h, 20);
  }

  function draw() {
    raf = 0;
    var now = performance.now();
    if (beat >= 0 && now - beat > 2 && now - beat < 45) frameMs = now - beat;
    beat = now;
    // Nothing new and nothing on the way: wait for the next refresh while checks keep coming.
    var listening = now - lastAt < Math.max(100, every * 1.5);
    if (!fresh && !busy) {
      if (listening) kick();
      else beat = -1;
      return;
    }
    fresh = false;
    // Only the part drawn last time is cleared (the window covers every monitor).
    if (dirty) cx.clearRect(dirty.x0, dirty.y0, dirty.x1 - dirty.x0, dirty.y1 - dirty.y0);
    var box = null;
    var moving = false;
    for (var pi = 0; pi < target.p.length; pi++) box = preview(target.p[pi], box);
    for (var i = 0; i < target.w.length; i++) {
      var r = target.w[i];
      var a = cur["w" + (r.i != null ? r.i : i)];
      if (place(a)) moving = true;
      var x = a.at[0] * W, y = a.at[1] * H, w = a.at[2] * W, h = a.at[3] * H;
      cx.save();
      cx.strokeStyle = r.k === "fist" ? "rgba(255, 170, 70, 0.95)" : r.k === "grab" ? "rgba(160, 248, 255, 0.95)" : r.k === "flick" ? "rgba(235, 255, 255, 1)" : r.k === "lost" ? "rgba(160, 248, 255, 0.6)" : "rgba(47, 230, 255, 0.7)";
      cx.lineWidth = r.k === "hover" ? 2 : r.k === "flick" ? 5 : 3;
      if (r.k === "hover") cx.setLineDash([10, 6]);
      if (r.k === "lost") cx.setLineDash([4, 8]);
      cx.shadowColor = CYAN;
      cx.shadowBlur = r.k === "hover" ? 0 : r.k === "flick" ? 30 : 14;
      cx.strokeRect(x + 1.5, y + 1.5, Math.max(0, w - 3), Math.max(0, h - 3));
      cx.restore();
      box = grow(box, x, y, 20);
      box = grow(box, x + w, y + h, 20);
      if (r.k === "flick" && r.t) {
        label(r.t, x + w / 2, y + h / 2);
        box = grow(box, x + w / 2 - 100, y + h / 2, 14);
        box = grow(box, x + w / 2 + 100, y + h / 2, 14);
      }
      if (r.k === "lost") {
        label(LOST, x + w / 2, y + 20);
        box = grow(box, x + w / 2 - 100, y + 20, 14);
        box = grow(box, x + w / 2 + 100, y + 20, 14);
      }
    }
    for (var k = 0; k < target.h.length; k++) {
      var hd = target.h[k];
      var p = hd.p;
      if (!p || p.length < 42) continue;
      var an = cur["h" + (hd.i != null ? hd.i : k)];
      if (place(an)) moving = true;
      var c = an.at;
      var pts = [];
      for (var q = 0; q < 21; q++) pts.push([c[q * 2] * W, c[q * 2 + 1] * H]);
      var grab = hd.s === "grab" || hd.s === "resize" || hd.s === "tab";
      cx.save();
      // The see-through palm.
      cx.fillStyle = "rgba(47, 230, 255, 0.08)";
      cx.beginPath();
      [0, 5, 9, 13, 17].forEach(function (n, m) { if (m) cx.lineTo(pts[n][0], pts[n][1]); else cx.moveTo(pts[n][0], pts[n][1]); });
      cx.closePath();
      cx.fill();
      // Bones with a soft glow.
      cx.strokeStyle = grab ? "rgba(190, 250, 255, 0.95)" : "rgba(47, 230, 255, 0.8)";
      cx.lineWidth = grab ? 4 : 3;
      cx.lineCap = "round";
      cx.shadowColor = CYAN;
      cx.shadowBlur = hd.f ? 28 : 12;
      cx.beginPath();
      for (var b = 0; b < BONES.length; b++) {
        var a0 = pts[BONES[b][0]], a1 = pts[BONES[b][1]];
        cx.moveTo(a0[0], a0[1]);
        cx.lineTo(a1[0], a1[1]);
      }
      cx.stroke();
      // Joints.
      cx.shadowBlur = 8;
      cx.fillStyle = "rgba(220, 252, 255, 0.95)";
      for (var t = 0; t < 21; t++) {
        cx.beginPath();
        cx.arc(pts[t][0], pts[t][1], TIPS[t] ? 4.5 : 3, 0, Math.PI * 2);
        cx.fill();
        box = grow(box, pts[t][0], pts[t][1], 40);
      }
      // The pinch point (ready: a thin ring, pinched: filled, holding: filled and ringed), then the fist's ring.
      if (SAYS[hd.s]) {
        var mx = (pts[4][0] + pts[8][0]) / 2, my = (pts[4][1] + pts[8][1]) / 2;
        cx.beginPath();
        cx.arc(mx, my, grab ? 9 : 7, 0, Math.PI * 2);
        cx.fillStyle = grab ? "rgba(190, 250, 255, 0.9)" : "rgba(47, 230, 255, 0.6)";
        cx.strokeStyle = "rgba(47, 230, 255, 0.8)";
        cx.lineWidth = 2;
        if (hd.s === "idle") cx.stroke();
        else cx.fill();
        if (grab) {
          cx.beginPath();
          cx.arc(mx, my, 15, 0, Math.PI * 2);
          cx.stroke();
        }
        label(SAYS[hd.s], pts[0][0], pts[0][1] + 24);
        box = grow(box, pts[0][0] - 45, pts[0][1] + 24, 14);
        box = grow(box, pts[0][0] + 45, pts[0][1] + 24, 14);
      }
      if (hd.s === "fist" && hd.g > 0) {
        var pc = [0, 5, 9, 13, 17].reduce(function (s2, n) { return [s2[0] + pts[n][0] / 5, s2[1] + pts[n][1] / 5]; }, [0, 0]);
        cx.beginPath();
        cx.arc(pc[0], pc[1], 34, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * hd.g);
        cx.strokeStyle = "rgba(255, 170, 70, 0.95)";
        cx.lineWidth = 5;
        cx.shadowColor = "#ffaa46";
        cx.stroke();
      }
      cx.restore();
    }
    dirty = box ? { x0: Math.max(0, box.x0), y0: Math.max(0, box.y0), x1: Math.min(W, box.x1), y1: Math.min(H, box.y1) } : null;
    busy = moving;
    if (moving || listening) kick();
    else beat = -1;
  }

  size();
})();
