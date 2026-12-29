// Hands on: the gesture hints panel and the "recognized" flashes (src/lib/camera/handsplus/hints.ts), drawn on the
// hands overlay. It wraps window.hs (hand-screen-overlay.js) and reads the frame's x part:
// x: { h: hint lines or null, f: { t: label, x, y (0..1; x < 0: under the hints panel) } or null, a: { x, y } the
// main monitor's top right (0..1) }.
(function () {
  var panel = document.getElementById("hints");
  var flash = document.getElementById("flash");
  var lastH = "";
  var lastF = "";
  var prev = window.hs;
  window.hs = function (s) {
    if (prev) prev(s);
    var x = (s && s.x) || null;
    var W = window.innerWidth, H = window.innerHeight;
    var h = x && x.h && x.h.length ? x.h : null;
    var key = h ? h.join("\n") + "|" + (x.a ? x.a.x + "," + x.a.y : "") : "";
    if (key !== lastH) {
      lastH = key;
      if (h) {
        panel.textContent = "";
        h.forEach(function (line) {
          var d = document.createElement("div");
          d.textContent = line;
          panel.appendChild(d);
        });
        var ax = x.a ? x.a.x * W : W;
        var ay = x.a ? x.a.y * H : 0;
        panel.style.right = Math.max(0, W - ax) + 16 + "px";
        panel.style.top = Math.max(0, ay) + 16 + "px";
        panel.style.display = "block";
      } else panel.style.display = "none";
    }
    var f = x && x.f ? x.f : null;
    var fk = f ? f.t + "|" + f.x + "," + f.y : "";
    if (fk !== lastF) {
      lastF = fk;
      if (f) {
        flash.textContent = f.t;
        if (f.x >= 0) {
          flash.style.left = Math.min(Math.max(f.x * W, 80), W - 80) + "px";
          flash.style.top = Math.min(Math.max(f.y * H - 60, 30), H - 30) + "px";
          flash.style.right = "auto";
        } else {
          var bx = x.a ? x.a.x * W : W;
          var by = x.a ? x.a.y * H : 0;
          flash.style.left = bx - 140 + "px";
          flash.style.top = by + (h ? 30 + h.length * 20 : 0) + 30 + "px";
        }
        flash.classList.remove("on");
        void flash.offsetWidth;
        flash.classList.add("on");
        flash.style.display = "block";
      } else flash.style.display = "none";
    }
  };
})();
