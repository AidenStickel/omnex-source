// Companion Part 1d overlay page: draws what Rust passes in window.ov({ look } | { blocks } | { ring }), first from ?s=.
// { ring: { mode: "finger" | "head", look: "" | "pinch" | "drag" | "scroll" | "click" } } is the hands-free mouse;
// { lock: true | false } is snap to buttons (camera/mouse.rs): the ring turns green while it holds a control.
(function () {
  var look = "";
  var locked = false;
  function paintRing() {
    var r = document.getElementById("ring");
    r.className = "on " + look + (locked ? " locked" : "");
  }
  var COLORS = ["#ffa53c", "#4fa3ff", "#5fd88a", "#ff8fd0", "#ffe066", "#b98cff"];
  window.ov = function (s) {
    if (!s) return;
    var dot = document.getElementById("dot");
    var tower = document.getElementById("tower");
    if (s.look) dot.className = s.look === "pixel" ? "pixel" : "laser";
    if (s.ring) {
      look = s.ring.look || "";
      paintRing();
      document.getElementById("ring").querySelector("i").textContent = s.ring.mode === "head" ? "Head mouse" : "Finger mouse";
    }
    if (typeof s.lock === "boolean") {
      locked = s.lock;
      if (document.getElementById("ring").className.indexOf("on") === 0) paintRing();
    }
    if (typeof s.blocks === "number") {
      tower.innerHTML = "";
      for (var i = 0; i < s.blocks; i++) {
        var b = document.createElement("i");
        b.style.background = COLORS[i % COLORS.length];
        b.style.marginLeft = i % 2 ? "4px" : "0";
        tower.appendChild(b);
      }
    }
  };
  try {
    var q = new URLSearchParams(location.search).get("s");
    if (q) window.ov(JSON.parse(q));
  } catch (e) {
    // no state yet
  }
})();
