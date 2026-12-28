// Hands on screen overlay: draws what Rust passes in window.hs({ h, w, c, n }).
// h: hands [{ p: [x0, y0, ... x20, y20] (0..1 of this window), s: state, g: fist progress 0..1, f: 1 just grabbed }]
// w: windows to outline [{ x, y, w, h (0..1), k: "hover" | "grab" | "fist" }]; c: { m: text, x, y } or null;
// n: seconds before it turns off with no hands (0 = hands in view). Between camera frames the joints glide toward
// their new places (requestAnimationFrame), and it only redraws while something is shown.
(function () {
  var CYAN = "#2fe6ff";
  var BONES = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12], [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [0, 17]];
  var TIPS = { 4: 1, 8: 1, 12: 1, 16: 1, 20: 1 };
  var cv = document.getElementById("c");
  var cx = cv.getContext("2d");
  var cardEl = document.getElementById("card");
  var leftEl = document.getElementById("left");
  var W = 0, H = 0, dpr = 1;
  var target = { h: [], w: [] };
  var cur = {};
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
    kick();
  }
  window.addEventListener("resize", size);

  function kick() {
    if (!raf) raf = requestAnimationFrame(draw);
  }

  window.hs = function (s) {
    if (!s) return;
    target = { h: s.h || [], w: s.w || [] };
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
    kick();
  };

  function grow(b, x, y, pad) {
    if (!b) return { x0: x - pad, y0: y - pad, x1: x + pad, y1: y + pad };
    b.x0 = Math.min(b.x0, x - pad); b.y0 = Math.min(b.y0, y - pad);
    b.x1 = Math.max(b.x1, x + pad); b.y1 = Math.max(b.y1, y + pad);
    return b;
  }

  function draw() {
    raf = 0;
    // Only the part drawn last time is cleared (the window covers every monitor).
    if (dirty) cx.clearRect(dirty.x0, dirty.y0, dirty.x1 - dirty.x0, dirty.y1 - dirty.y0);
    var box = null;
    var moving = false;
    var keep = {};
    for (var i = 0; i < target.w.length; i++) {
      var r = target.w[i];
      var x = r.x * W, y = r.y * H, w = r.w * W, h = r.h * H;
      cx.save();
      cx.strokeStyle = r.k === "fist" ? "rgba(255, 170, 70, 0.95)" : r.k === "grab" ? "rgba(160, 248, 255, 0.95)" : "rgba(47, 230, 255, 0.7)";
      cx.lineWidth = r.k === "hover" ? 2 : 3;
      if (r.k === "hover") cx.setLineDash([10, 6]);
      cx.shadowColor = CYAN;
      cx.shadowBlur = r.k === "hover" ? 0 : 14;
      cx.strokeRect(x + 1.5, y + 1.5, Math.max(0, w - 3), Math.max(0, h - 3));
      cx.restore();
      box = grow(box, x, y, 20);
      box = grow(box, x + w, y + h, 20);
    }
    for (var k = 0; k < target.h.length; k++) {
      var hd = target.h[k];
      var p = hd.p;
      if (!p || p.length < 42) continue;
      var key = "h" + (hd.i != null ? hd.i : k);
      var c = cur[key];
      if (!c || c.length !== 42) c = cur[key] = p.slice();
      for (var j = 0; j < 42; j++) {
        var d = p[j] - c[j];
        if (Math.abs(d) > 0.00005) moving = true;
        c[j] += d * 0.45;
      }
      keep[key] = 1;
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
      // The pinch point, and the fist's progress ring.
      if (hd.s === "pinch" || grab) {
        var mx = (pts[4][0] + pts[8][0]) / 2, my = (pts[4][1] + pts[8][1]) / 2;
        cx.beginPath();
        cx.arc(mx, my, grab ? 9 : 7, 0, Math.PI * 2);
        cx.fillStyle = grab ? "rgba(190, 250, 255, 0.9)" : "rgba(47, 230, 255, 0.6)";
        cx.fill();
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
    for (var ck in cur) if (!keep[ck]) delete cur[ck];
    dirty = box ? { x0: Math.max(0, box.x0), y0: Math.max(0, box.y0), x1: Math.min(W, box.x1), y1: Math.min(H, box.y1) } : null;
    if (moving) kick();
  }

  size();
})();
